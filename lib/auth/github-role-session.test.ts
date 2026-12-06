import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SupabaseClient } from "@supabase/supabase-js";

const { secretClient } = vi.hoisted(() => ({ secretClient: vi.fn() }));
vi.mock("@/lib/supabase/secret", () => ({ createSupabaseSecretClient: secretClient }));
import { registerGitHubRoleSession } from "./github-role-session";

const user = "10000000-0000-0000-0000-000000000001";
const sessionId = "20000000-0000-0000-0000-000000000001";
const session = { provider_token: "gho_" + "AbCd01234", access_token: "dummy" } as Session;

describe("registerGitHubRoleSession", () => {
  const rpc = vi.fn();
  const claims = vi.fn();
  const fetcher = vi.fn();
  const supabase = { auth: { getClaims: claims } } as unknown as SupabaseClient;

  beforeEach(() => {
    vi.clearAllMocks();
    claims.mockResolvedValue({ data: { claims: { sub: user, session_id: sessionId } }, error: null });
    rpc.mockResolvedValue({ error: null });
    secretClient.mockReturnValue({ rpc });
    fetcher.mockResolvedValue({ ok: true, json: async () => ({ id: 172893304 }) });
    vi.stubGlobal("fetch", fetcher);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("verifies GitHub and registers the verified ID against the signed session", async () => {
    await registerGitHubRoleSession(supabase, session, user);
    expect(claims).toHaveBeenCalledWith("dummy");
    expect(fetcher).toHaveBeenCalledWith("https://api.github.com/user", expect.objectContaining({ redirect: "error", cache: "no-store", headers: expect.objectContaining({ Authorization: `Bearer ${session.provider_token}` }) }));
    expect(rpc).toHaveBeenCalledWith("register_github_role_session", { p_user_id: user, p_session_id: sessionId, p_github_account_id: 172893304 });
  });

  it("does not send another provider's token to GitHub", async () => {
    await registerGitHubRoleSession(supabase, { ...session, provider_token: "ya29.google-token" }, user);
    expect(fetcher).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("fails closed when claims do not match the authenticated user", async () => {
    claims.mockResolvedValue({ data: { claims: { sub: "another-user", session_id: sessionId } }, error: null });
    await expect(registerGitHubRoleSession(supabase, session, user)).rejects.toThrow("session claims");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not register failed GitHub verification or an invalid account ID", async () => {
    fetcher.mockResolvedValueOnce({ ok: false });
    await expect(registerGitHubRoleSession(supabase, session, user)).rejects.toThrow("GitHub could not verify");
    fetcher.mockResolvedValueOnce({ ok: true, json: async () => ({ id: "172893304" }) });
    await expect(registerGitHubRoleSession(supabase, session, user)).rejects.toThrow("invalid account ID");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("fails closed if privileged registration is unavailable", async () => {
    secretClient.mockReturnValue(null);
    await expect(registerGitHubRoleSession(supabase, session, user)).rejects.toThrow("not configured");
    expect(rpc).not.toHaveBeenCalled();
  });
});
