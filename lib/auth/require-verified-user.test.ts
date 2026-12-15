import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirectMock, guardMock, client } = vi.hoisted(() => ({
  redirectMock: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  guardMock: vi.fn(),
  client: { tag: "supabase-client" },
}));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/lib/auth/account-guard", () => ({ getVerifiedAccountContext: guardMock }));

import { requireVerifiedUser } from "./require-verified-user";

// Unverified-user journey (issue #15): an account whose email is not yet
// confirmed is steered to /verify-email instead of any verified-only surface,
// restricted accounts are steered to the login error page, and only a fully
// verified session reaches the app.

async function captureRedirect(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const match = /^NEXT_REDIRECT:(.*)$/.exec(message);
    if (match) return match[1];
    throw error;
  }
  throw new Error("expected a redirect");
}

describe("requireVerifiedUser — unverified and restricted journeys", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("steers unverified users to /verify-email", async () => {
    guardMock.mockResolvedValue({ ok: false, code: "EMAIL_NOT_VERIFIED" });
    await expect(captureRedirect(() => requireVerifiedUser())).resolves.toBe("/verify-email");
  });

  it("steers users needing MFA step-up to the MFA page", async () => {
    guardMock.mockResolvedValue({ ok: false, code: "MFA_REQUIRED" });
    await expect(captureRedirect(() => requireVerifiedUser())).resolves.toBe(
      "/dashboard/security/mfa",
    );
  });

  it("steers suspended and deleted accounts to the restricted login page", async () => {
    for (const code of ["ACCOUNT_SUSPENDED", "ACCOUNT_DELETED"] as const) {
      guardMock.mockResolvedValue({ ok: false, code });
      await expect(captureRedirect(() => requireVerifiedUser())).resolves.toBe(
        "/login?error=account-restricted",
      );
    }
  });

  it("steers unauthenticated visitors to login", async () => {
    guardMock.mockResolvedValue({ ok: false, code: "UNAUTHENTICATED" });
    await expect(captureRedirect(() => requireVerifiedUser())).resolves.toBe("/login");
  });

  it("returns the session client for a verified user", async () => {
    guardMock.mockResolvedValue({ ok: true, supabase: client });
    await expect(requireVerifiedUser()).resolves.toBe(client);
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("passes the MFA step-up option through to the guard", async () => {
    guardMock.mockResolvedValue({ ok: true, supabase: client });
    await requireVerifiedUser({ allowMfaStepUp: true });
    expect(guardMock).toHaveBeenCalledWith({ allowMfaStepUp: true });
  });
});
