import { createHash, timingSafeEqual } from "node:crypto";

export function isCronAuthorized(authorizationHeader: string | null, secret: string): boolean {
  if (!authorizationHeader?.startsWith("Bearer ")) {
    return false;
  }
  const supplied = authorizationHeader.slice("Bearer ".length);
  const expectedDigest = createHash("sha256").update(secret).digest();
  const suppliedDigest = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}
