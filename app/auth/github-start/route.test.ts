import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GITHUB_SIGNIN_COOKIE, verifyGitHubSigninVerifier } from "@/lib/auth/github-signin-state";
const { client } = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: client }));
import { GET } from "./route";

describe("GitHub OAuth sign-in start", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-key");
    vi.stubEnv("SUPABASE_SECRET_KEY", "local-signing-key");
    client.mockReset();
  });
  it("signs the server-generated verifier, preserves a safe return path, and redirects to OAuth", async () => {
    client.mockImplementation((_url, _key, config) => ({ auth: { signInWithOAuth: async (args: { options: { redirectTo: string } }) => {
      expect(args.options.redirectTo).toBe("https://example.test/auth/callback?next=%2Fdashboard%2Fprojects&provider=github");
      config.cookies.setAll([{ name: "sb-127-auth-token-code-verifier", value: "verifier-value", options: { path: "/" } }]);
      return { data: { url: "https://github.com/login/oauth/authorize" }, error: null };
    } } }));
    const res = await GET(new NextRequest("https://example.test/auth/github-start?next=%2Fdashboard%2Fprojects"));
    expect(res.headers.get("location")).toBe("https://github.com/login/oauth/authorize");
    const proof = res.cookies.get(GITHUB_SIGNIN_COOKIE);
    expect(proof?.httpOnly).toBe(true);
    expect(verifyGitHubSigninVerifier(proof?.value, [{ name: "sb-127-auth-token-code-verifier", value: "verifier-value" }], "local-signing-key")).toBe(true);
    expect(verifyGitHubSigninVerifier(proof?.value, [{ name: "sb-127-auth-token-code-verifier", value: "link-verifier" }], "local-signing-key")).toBe(false);
  });
  it("fails closed when OAuth cannot start", async () => {
    client.mockReturnValue({ auth: { signInWithOAuth: async () => ({ data: { url: null }, error: new Error("failed") }) } });
    const res = await GET(new NextRequest("https://example.test/auth/github-start?next=https%3A%2F%2Fevil.test"));
    expect(res.headers.get("location")).toBe("https://example.test/login?returnTo=%2Fdashboard&oauth_error=error");
    expect(res.cookies.get(GITHUB_SIGNIN_COOKIE)).toBeUndefined();
  });
});
