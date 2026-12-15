import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureError } from "./report";

describe("captureError", () => {
  const originalEnv = { ...process.env };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SENTRY_DSN;
    fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("logs locally without a Sentry DSN", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await captureError(new Error("db timeout"), { feature: "health" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('"message":"db timeout"'),
    );
    consoleError.mockRestore();
  });

  it("posts a scrubbed Sentry envelope when configured", async () => {
    process.env.SENTRY_DSN = "https://public@o123.ingest.example/42";
    process.env.SENTRY_ENVIRONMENT = "production";
    await captureError(new Error("failed for a@b.co"), {
      feature: "journey:signup",
      metadata: { password: "hunter2", step: 2 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://o123.ingest.example/api/42/envelope/?sentry_key=public&sentry_version=7",
    );
    const lines = (init.body as string).split("\n").map((line) => JSON.parse(line));
    expect(lines).toHaveLength(3);
    expect(lines[2].environment).toBe("production");
    expect(lines[2].logger).toBe("journey:signup");
    expect(lines[2].tags.password).toBe("[redacted]");
    expect(lines[2].exception.values[0].value).toContain("[email]");
    expect(init.body).not.toContain("a@b.co");
    expect(init.body).not.toContain("hunter2");
  });

  it("never throws when reporting fails", async () => {
    process.env.SENTRY_DSN = "https://public@o123.ingest.example/42";
    fetchMock.mockRejectedValue(new Error("network down"));
    await expect(captureError(new Error("boom"))).resolves.toBeUndefined();
  });

  it("falls back to local logging for an invalid DSN", async () => {
    process.env.SENTRY_DSN = "not-a-url";
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await captureError(new Error("boom"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("SENTRY_DSN is configured but invalid"),
    );
    consoleError.mockRestore();
  });
});
