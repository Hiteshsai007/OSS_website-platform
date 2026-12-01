import { describe, expect, it } from "vitest";
import { isCronAuthorized } from "./cron-auth";

describe("isCronAuthorized", () => {
  it("accepts only the configured bearer token", () => {
    expect(isCronAuthorized("Bearer scheduled-secret", "scheduled-secret")).toBe(true);
    expect(isCronAuthorized("Bearer wrong-secret", "scheduled-secret")).toBe(false);
    expect(isCronAuthorized("scheduled-secret", "scheduled-secret")).toBe(false);
    expect(isCronAuthorized(null, "scheduled-secret")).toBe(false);
  });
});
