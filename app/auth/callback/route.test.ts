import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  createServerClientMock,
  scheduleWelcomeEmailIfNeededMock,
  recordSecurityAuditMock,
  createSupabaseSecretClientMock,
  registerGitHubRoleSessionMock,
} = vi.hoisted(() => ({
  createServerClientMock: vi.fn(),
  scheduleWelcomeEmailIfNeededMock: vi.fn(),
  recordSecurityAuditMock: vi.fn(),
  createSupabaseSecretClientMock: vi.fn(),
  registerGitHubRoleSessionMock: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

vi.mock("@/lib/auth/route-helpers", () => ({
  scheduleWelcomeEmailIfNeeded: scheduleWelcomeEmailIfNeededMock,
}));

vi.mock("@/lib/security/audit", () => ({
  recordSecurityAudit: recordSecurityAuditMock,
}));

vi.mock("@/lib/auth/github-role-session", () => ({ registerGitHubRoleSession: registerGitHubRoleSessionMock }));

vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: createSupabaseSecretClientMock,
}));

import { GET } from "./route";
import { signGitHubSigninVerifier, GITHUB_SIGNIN_COOKIE } from "@/lib/auth/github-signin-state";

describe("GET /auth/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordSecurityAuditMock.mockResolvedValue(undefined);
    createSupabaseSecretClientMock.mockReturnValue(null);
    registerGitHubRoleSessionMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("redirects with resolveFailurePath('error') for Google link, GitHub link, and standard OAuth when Supabase config is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "<your-local-supabase-publishable-key>");

    const googleRes = await GET(
      new NextRequest("http://localhost:3000/auth/callback?code=sample-code&intent=google-link"),
    );
    expect(googleRes.status).toBe(307);
    expect(googleRes.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/privacy?google_link=error",
    );

    const githubRes = await GET(
      new NextRequest("http://localhost:3000/auth/callback?code=sample-code&intent=github-link"),
    );
    expect(githubRes.status).toBe(307);
    expect(githubRes.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/profile?github_link=error",
    );

    const normalRes = await GET(
      new NextRequest("http://localhost:3000/auth/callback?code=sample-code&next=%2Fdashboard%3Ftab%3Doverview"),
    );
    expect(normalRes.status).toBe(307);
    expect(normalRes.headers.get("location")).toBe(
      "http://localhost:3000/login?returnTo=%2Fdashboard%3Ftab%3Doverview&oauth_error=error",
    );
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("preserves OAuth cancellation redirects across intents", async () => {
    const googleCancelled = await GET(
      new NextRequest("http://localhost:3000/auth/callback?error=access_denied&intent=google-link"),
    );
    expect(googleCancelled.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/privacy?google_link=cancelled",
    );

    const githubCancelled = await GET(
      new NextRequest("http://localhost:3000/auth/callback?error=access_denied&intent=github-link"),
    );
    expect(githubCancelled.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/profile?github_link=cancelled",
    );

    const loginCancelled = await GET(
      new NextRequest("http://localhost:3000/auth/callback?error=access_denied"),
    );
    expect(loginCancelled.headers.get("location")).toBe(
      "http://localhost:3000/login?returnTo=%2Fdashboard&oauth_error=cancelled",
    );
  });

  it("completes OAuth sign-in and sets connected params when configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "dummy-local-publishable-key");

    const rpcMock = vi.fn().mockResolvedValue({ error: null });
    createServerClientMock.mockReturnValue({
      auth: {
        exchangeCodeForSession: vi.fn().mockResolvedValue({ error: null }),
        getUserIdentities: vi.fn().mockResolvedValue({
          data: { identities: [{ provider: "google" }] },
          error: null,
        }),
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1", email: "member@example.org" } },
          error: null,
        }),
      },
      rpc: rpcMock,
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { account_status: "active" },
              error: null,
            }),
          }),
        }),
      }),
    });

    const res = await GET(
      new NextRequest("http://localhost:3000/auth/callback?code=sample-code&intent=google-link&next=%2Fdashboard%2Fprivacy"),
    );

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/privacy?google_link=connected",
    );
    expect(rpcMock).toHaveBeenCalledWith("ensure_user_profile");
    expect(rpcMock).toHaveBeenCalledWith("sync_google_account_identity");
    expect(recordSecurityAuditMock).toHaveBeenCalledTimes(1);
    expect(scheduleWelcomeEmailIfNeededMock).toHaveBeenCalledTimes(1);
  });
  it("registers only GitHub sign-in, not Google or identity-link callbacks", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
    const session = { access_token: "access", provider_token: "gho_test" };
    const client = {
      auth: {
        exchangeCodeForSession: vi.fn().mockResolvedValue({ data: { session }, error: null }),
        getUserIdentities: vi.fn().mockResolvedValue({ data: { identities: [{ provider: "github" }, { provider: "google" }] }, error: null }),
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } }, error: null }),
      },
      rpc: vi.fn().mockResolvedValue({ error: null }),
      from: vi.fn().mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { account_status: "active" }, error: null }) }) }) }),
    };
    createServerClientMock.mockReturnValue(client);
    vi.stubEnv("SUPABASE_SECRET_KEY", "local-signing-key");
    const name = "sb-localhost-auth-token-code-verifier";
    const proof = signGitHubSigninVerifier(name, "signin-verifier", "local-signing-key")!;
    const headers = { cookie: `${name}=signin-verifier; ${GITHUB_SIGNIN_COOKIE}=${proof}` };
    await GET(new NextRequest("http://localhost:3000/auth/callback?code=code&provider=github", { headers }));
    expect(registerGitHubRoleSessionMock).toHaveBeenCalledOnce();
    expect(registerGitHubRoleSessionMock).toHaveBeenCalledWith(client, session, "user-1");
    registerGitHubRoleSessionMock.mockClear();
    await GET(new NextRequest("http://localhost:3000/auth/callback?code=code&provider=google", { headers }));
    await GET(new NextRequest("http://localhost:3000/auth/callback?code=code&intent=github-link&provider=github", { headers }));
    await GET(new NextRequest("http://localhost:3000/auth/callback?code=code&provider=github"));
    await GET(new NextRequest("http://localhost:3000/auth/callback?code=code&provider=github", { headers: { cookie: `${name}=link-verifier; ${GITHUB_SIGNIN_COOKIE}=${proof}` } }));
    expect(registerGitHubRoleSessionMock).not.toHaveBeenCalled();
  });

});
