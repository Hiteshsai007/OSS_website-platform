import { describe, expect, it } from "vitest";
import { signGitHubSigninVerifier, verifyGitHubSigninVerifier } from "./github-signin-state";

describe("trusted GitHub sign-in state", () => {
  it("binds the verifier and expiry to a server-only signature", () => {
    const now = 1_800_000_000_000;
    const name = "sb-localhost-auth-token-code-verifier";
    const proof = signGitHubSigninVerifier(name, "signin-verifier", "secret", now)!;
    const cookie = [{ name, value: "signin-verifier" }];
    expect(verifyGitHubSigninVerifier(proof, cookie, "secret", now)).toBe(true);
    expect(verifyGitHubSigninVerifier(proof, [{ name, value: "link-verifier" }], "secret", now)).toBe(false);
    expect(verifyGitHubSigninVerifier(proof, cookie, "wrong-key", now)).toBe(false);
    expect(verifyGitHubSigninVerifier(proof, cookie, "secret", now + 601_000)).toBe(false);
    expect(verifyGitHubSigninVerifier(proof + "x", cookie, "secret", now)).toBe(false);
    expect(verifyGitHubSigninVerifier(proof, cookie, undefined, now)).toBe(false);
  });
});
