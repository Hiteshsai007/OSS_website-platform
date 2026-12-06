import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  server: vi.fn(),
  secret: vi.fn(),
  audit: vi.fn(),
  send: vi.fn(),
  after: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: mocks.after,
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.server }));
vi.mock("@/lib/supabase/secret", () => ({ createSupabaseSecretClient: mocks.secret }));
vi.mock("@/lib/security/rate-limit", () => ({ consumeSharedRateLimit: mocks.limit }));
vi.mock("@/lib/security/audit", () => ({ recordSecurityAudit: mocks.audit }));
vi.mock("@/lib/email/auth-notifications", () => ({ sendAuthNotification: mocks.send }));

import { performPasswordUpdate } from "./password-update-service";

const request = new NextRequest("https://club.example.test/api/auth/password");

describe("password change security email", () => {
  const updateUser = vi.fn();
  const signOut = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.server.mockResolvedValue({ auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: {
        id: "user", email: "owner@example.test",
        user_metadata: { password_email_notified_at: Number.MAX_SAFE_INTEGER },
      } }, error: null }),
      updateUser, signOut,
    } });
    mocks.limit.mockResolvedValue({ allowed: true, remaining: 4, retryAfterSeconds: 0 });
    mocks.audit.mockResolvedValue(undefined);
    mocks.send.mockResolvedValue({ sent: true });
    mocks.after.mockImplementation((callback: () => Promise<void>) => callback());
    updateUser.mockResolvedValue({ error: null });
    signOut.mockResolvedValue({ error: null });
  });

  it("attempts an email for every successful change regardless of user metadata or timing", async () => {
    await performPasswordUpdate(request, { password: "Password123" });
    await performPasswordUpdate(request, { password: "Password456" });
    expect(updateUser).toHaveBeenNthCalledWith(1, { password: "Password123" });
    expect(updateUser).toHaveBeenNthCalledWith(2, { password: "Password456" });
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ type: "password_updated", toEmail: "owner@example.test" }));
  });

  it("rejects a rate-limited account before changing its password or sending email", async () => {
    mocks.limit.mockResolvedValue({ allowed: false, remaining: 0, retryAfterSeconds: 120 });
    expect(await performPasswordUpdate(request, { password: "Password123" })).toMatchObject({ ok: false, status: 429, retryAfterSeconds: 120 });
    expect(mocks.limit).toHaveBeenCalledWith(expect.objectContaining({ identifier: "user", maxAttempts: 5, windowSeconds: 3600 }));
    expect(updateUser).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not send an email for a failed update", async () => {
    updateUser.mockResolvedValue({ error: { message: "rejected" } });
    expect(await performPasswordUpdate(request, { password: "Password123" })).toMatchObject({ ok: false });
    expect(mocks.after).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("reports an unsuccessful send without exposing the recipient", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.send.mockResolvedValue({ sent: false, reason: "private provider response" });
    expect(await performPasswordUpdate(request, { password: "Password123" })).toEqual({ ok: true });
    await vi.waitFor(() => expect(logger).toHaveBeenCalledWith("Password security email delivery failed or is unconfigured."));
    expect(JSON.stringify(logger.mock.calls)).not.toContain("owner@example.test");
    logger.mockRestore();
  });
});
