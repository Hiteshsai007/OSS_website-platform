import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const tokenPrefix = "v1";
const hkdfSalt = Buffer.from("oss-club-github-token-envelope-v1", "utf8");
const hkdfInfo = Buffer.from("aes-256-gcm-and-state-hmac-key", "utf8");

function resolveEncryptionKey(keyMaterial?: string): Buffer {
  const configured = (keyMaterial ?? process.env.GITHUB_TOKEN_ENCRYPTION_KEY ?? "").trim();
  if (configured.length < 16) {
    throw new Error("GITHUB_TOKEN_ENCRYPTION_KEY is not configured or is too short.");
  }
  return Buffer.from(hkdfSync("sha256", Buffer.from(configured, "utf8"), hkdfSalt, hkdfInfo, 32));
}

export function isTokenEncryptionConfigured(keyMaterial?: string): boolean {
  const configured = (keyMaterial ?? process.env.GITHUB_TOKEN_ENCRYPTION_KEY ?? "").trim();
  return configured.length >= 16;
}

export function encryptCredentialValue(plaintext: string, keyMaterial?: string): string {
  const value = plaintext.trim();
  if (!value) {
    throw new Error("Cannot encrypt an empty credential value.");
  }
  const key = resolveEncryptionKey(keyMaterial);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${tokenPrefix}:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptCredentialValue(ciphertext: string, keyMaterial?: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 4 || parts[0] !== tokenPrefix) {
    throw new Error("Unsupported encrypted credential envelope.");
  }
  const [, ivRaw, tagRaw, payloadRaw] = parts;
  if (!ivRaw || !tagRaw || !payloadRaw) {
    throw new Error("Malformed encrypted credential payload.");
  }

  const key = resolveEncryptionKey(keyMaterial);
  const iv = Buffer.from(ivRaw, "base64url");
  const authTag = Buffer.from(tagRaw, "base64url");
  const encrypted = Buffer.from(payloadRaw, "base64url");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

export function signOAuthState(payload: string, keyMaterial?: string): string {
  return encryptCredentialValue(payload, keyMaterial);
}

export function verifySignedOAuthState(signedState: string, keyMaterial?: string): string | null {
  try {
    return decryptCredentialValue(signedState, keyMaterial);
  } catch {
    return null;
  }
}
