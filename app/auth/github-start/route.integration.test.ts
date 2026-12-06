import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GITHUB_SIGNIN_COOKIE, verifyGitHubSigninVerifier } from "@/lib/auth/github-signin-state";
import { GET } from "./route";

describe("GitHub OAuth start with the real Supabase SDK", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("produces a verifier and matching proof without a network request", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-key");
    vi.stubEnv("SUPABASE_SECRET_KEY", "local-signing-key");
    const response = await GET(new NextRequest("http://localhost:3000/auth/github-start?next=%2Fdashboard"));
    expect(response.headers.get("location")).toContain("/auth/v1/authorize");
    const cookies = response.cookies.getAll();
    expect(cookies.some((cookie) => cookie.name === "sb-127-auth-token-code-verifier")).toBe(true);
    expect(verifyGitHubSigninVerifier(response.cookies.get(GITHUB_SIGNIN_COOKIE)?.value, cookies, "local-signing-key")).toBe(true);
  });
});
