import { describe, expect, it } from "vitest";
import {
  decryptCredentialValue,
  encryptCredentialValue,
  signOAuthState,
  verifySignedOAuthState,
} from "./token-encryption";

const testKeyMaterial = "PLACEHOLDER_TEST_ENCRYPTION_KEY_32BYTES";

describe("credential encryption & OAuth state signing", () => {
  it("encrypts and decrypts GitHub credentials with AES-256-GCM", () => {
    const sampleCredential = "PLACEHOLDER_GHU_USER_ACCESS_CREDENTIAL";
    const envelope = encryptCredentialValue(sampleCredential, testKeyMaterial);
    expect(envelope.startsWith("v1:")).toBe(true);
    expect(envelope).not.toContain(sampleCredential);
    expect(decryptCredentialValue(envelope, testKeyMaterial)).toBe(sampleCredential);
  });

  it("rejects tampered ciphertext", () => {
    const envelope = encryptCredentialValue("PLACEHOLDER_SECRET_VALUE", testKeyMaterial);
    const tampered = `${envelope.slice(0, -3)}xxx`;
    expect(() => decryptCredentialValue(tampered, testKeyMaterial)).toThrow();
  });

  it("signs and verifies OAuth state and rejects tampering", () => {
    const raw = JSON.stringify({ uid: "user-1", nonce: "abc", returnTo: "/projects/oss/repositories/core" });
    const signed = signOAuthState(raw, testKeyMaterial);
    expect(verifySignedOAuthState(signed, testKeyMaterial)).toBe(raw);
    expect(verifySignedOAuthState(`${signed}tamper`, testKeyMaterial)).toBeNull();
  });
});
