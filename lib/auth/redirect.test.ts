import { describe, expect, it } from "vitest";
import { getSafeReturnPath } from "./redirect";

describe("getSafeReturnPath", () => {
  const origin = "https://oss-club.example";

  it("preserves same-origin paths and query strings", () => {
    expect(getSafeReturnPath("/dashboard?tab=projects#active", origin)).toBe("/dashboard?tab=projects#active");
  });

  it.each([
    "https://attacker.example",
    "//attacker.example",
    "/\\attacker.example",
    "javascript:alert(1)",
  ])("rejects unsafe return path %s", (value) => {
    expect(getSafeReturnPath(value, origin)).toBe("/dashboard");
  });
});
