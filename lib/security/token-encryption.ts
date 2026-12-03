import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const tokenPrefix = "v1";

function resolveEncryptionKey(explicitSecret?: string): Buffer {
  const secret = (explicitSecret ?? process.env.GITHUB_TOKEN_ENCRYPTION_KEY ?? "").trim();
  if (secret.length < 16) {
    throw new Error("GITHUB_TOKEN_ENCRYPTION_KEY is not configured or is too short.");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function isTokenEncryptionConfigured(explicitSecret?: string): boolean {
  const secret = (explicitSecret ?? process.env.GITHUB_TOKEN_ENCRYPTION_KEY ?? "").trim();
  return secret.length >= 16;
}

export function encryptCredentialValue(plaintext: string, explicitSecret?: string): string {
  const value = plaintext.trim();
  if (!value) {
    throw new Error("Cannot encrypt an empty credential value.");
  }
  const key = resolveEncryptionKey(explicitSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${tokenPrefix}:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptCredentialValue(ciphertext: string, explicitSecret?: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 4 || parts[0] !== tokenPrefix) {
    throw new Error("Unsupported encrypted credential envelope.");
  }
  const [, ivRaw, tagRaw, payloadRaw] = parts;
  if (!ivRaw || !tagRaw || !payloadRaw) {
    throw new Error("Malformed encrypted credential payload.");
  }

  const key = resolveEncryptionKey(explicitSecret);
  const iv = Buffer.from(ivRaw, "base64url");
  const authTag = Buffer.from(tagRaw, "base64url");
  const encrypted = Buffer.from(payloadRaw, "base64url");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

export function signOAuthState(payload: string, explicitSecret?: string): string {
  const key = resolveEncryptionKey(explicitSecret);
  const mac = createHmac("sha256", key).update(payload).digest("base64url");
  return `${Buffer.from(payload, "utf8").toString("base64url")}.${mac}`;
}

export function verifySignedOAuthState(signedState: string, explicitSecret?: string): string | null {
  const separator = signedState.indexOf(".");
  if (separator <= 0 || separator === signedState.length - 1) {
    return null;
  }
  const encodedPayload = signedState.slice(0, separator);
  const providedMac = signedState.slice(separator + 1);
  let payload: string;
  try {
    payload = Buffer.from(encodedPayload, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const key = resolveEncryptionKey(explicitSecret);
  const expectedMac = createHmac("sha256", key).update(payload).digest("base64url");
  const a = Buffer.from(providedMac, "utf8");
  const b = Buffer.from(expectedMac, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }
  return payload;
}
