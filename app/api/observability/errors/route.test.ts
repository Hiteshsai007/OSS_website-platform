import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { captureErrorMock } = vi.hoisted(() => ({ captureErrorMock: vi.fn() }));
vi.mock("@/lib/observability/report", () => ({ captureError: captureErrorMock }));

import { POST } from "./route";

function requestWith(body: unknown) {
  return new NextRequest("https://example.test/api/observability/errors", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/observability/errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    captureErrorMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts a report and captures a scrubbed error", async () => {
    const response = await POST(
      requestWith({
        message: "failed for a@b.co",
        name: "TypeError",
        url: "/dashboard",
        feature: "notifications",
      }),
    );
    expect(response.status).toBe(204);
    expect(captureErrorMock).toHaveBeenCalledTimes(1);
    const [error, context] = captureErrorMock.mock.calls[0];
    expect(error.message).toBe("failed for a@b.co");
    expect(error.name).toBe("TypeError");
    expect(context).toEqual({ feature: "client:notifications", metadata: { url: "/dashboard" } });
  });

  it("rejects invalid JSON", async () => {
    const response = await POST(requestWith("{nope"));
    expect(response.status).toBe(400);
    expect(captureErrorMock).not.toHaveBeenCalled();
  });

  it("rejects reports without a message", async () => {
    const response = await POST(requestWith({ name: "Error" }));
    expect(response.status).toBe(400);
    expect(captureErrorMock).not.toHaveBeenCalled();
  });

  it("rejects oversized reports", async () => {
    const response = await POST(requestWith({ message: "x".repeat(40 * 1024) }));
    expect(response.status).toBe(413);
    expect(captureErrorMock).not.toHaveBeenCalled();
  });
});
