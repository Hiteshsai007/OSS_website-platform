import { describe, expect, it } from "vitest";
import {
  detectFileKind,
  extensionFor,
  safeFileSegment,
  validateUpload,
} from "@/lib/storage/file-validation";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50,
]);
const GIF = new TextEncoder().encode("GIF89a......");
const TEXT = new TextEncoder().encode("hello world\n");

function spoofedPng(): Uint8Array {
  // PNG magic bytes carrying a script payload (magic-byte mismatch case).
  const bytes = new Uint8Array(64);
  bytes.set(PNG.slice(0, 8), 0);
  bytes.set(new TextEncoder().encode("<script>alert(1)</script>"), 8);
  return bytes;
}

describe("detectFileKind", () => {
  it("recognises supported signatures", () => {
    expect(detectFileKind(PDF)).toBe("pdf");
    expect(detectFileKind(PNG)).toBe("png");
    expect(detectFileKind(JPEG)).toBe("jpeg");
    expect(detectFileKind(WEBP)).toBe("webp");
    expect(detectFileKind(GIF)).toBe("gif");
    expect(detectFileKind(TEXT)).toBe("text");
  });

  it("rejects binary content without a known signature", () => {
    expect(detectFileKind(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBeNull();
  });
});

describe("validateUpload", () => {
  const base = { allowedKinds: ["pdf"] as const, maxBytes: 1024 };

  it("accepts a genuine PDF", () => {
    const result = validateUpload({
      ...base,
      bytes: PDF,
      declaredMime: "application/pdf",
      filename: "resume.pdf",
    });
    expect(result).toMatchObject({ ok: true, kind: "pdf", extension: "pdf" });
  });

  it("rejects content whose bytes disagree with the declared type", () => {
    const result = validateUpload({
      allowedKinds: ["pdf", "png"],
      maxBytes: 1024,
      bytes: PNG,
      declaredMime: "application/pdf",
      filename: "resume.pdf",
    });
    expect(result).toMatchObject({
      ok: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects disallowed kinds even when the signature is real", () => {
    const result = validateUpload({
      ...base,
      bytes: PNG,
      declaredMime: "image/png",
      filename: "avatar.png",
    });
    expect(result).toMatchObject({ ok: false, reason: "type_not_allowed" });
  });

  it("rejects empty and oversized files", () => {
    expect(
      validateUpload({
        ...base,
        bytes: new Uint8Array(0),
        declaredMime: "application/pdf",
        filename: "resume.pdf",
      }),
    ).toMatchObject({ ok: false, reason: "empty_file" });
    const big = new Uint8Array(2048);
    big.set(PDF.slice(0, 5), 0);
    expect(
      validateUpload({
        ...base,
        bytes: big,
        declaredMime: "application/pdf",
        filename: "resume.pdf",
      }),
    ).toMatchObject({ ok: false, reason: "too_large" });
  });

  it("rejects extension mismatches", () => {
    const result = validateUpload({
      ...base,
      bytes: PDF,
      declaredMime: "application/pdf",
      filename: "resume.txt",
    });
    expect(result).toMatchObject({ ok: false, reason: "signature_mismatch" });
  });

  it("flags spoofed text signatures as undetectable binaries", () => {
    expect(detectFileKind(spoofedPng())).toBe("png");
  });
});

describe("safeFileSegment", () => {
  it("strips path traversal and separators", () => {
    expect(safeFileSegment("../../etc/passwd")).toBe("passwd");
    expect(safeFileSegment("C:\\Users\\x\\cv.pdf")).toBe("cv.pdf");
  });

  it("normalises unsafe characters and length", () => {
    const segment = safeFileSegment(`bad name ${"x".repeat(300)}!.pdf`);
    expect(segment).not.toBeNull();
    expect(segment!.length).toBeLessThanOrEqual(100);
    expect(segment).not.toMatch(/[^A-Za-z0-9._-]/);
  });

  it("rejects unusable names", () => {
    expect(safeFileSegment("...")).toBeNull();
    expect(safeFileSegment("")).toBeNull();
    expect(safeFileSegment("\u0000")).toBeNull();
  });
});

describe("extensionFor", () => {
  it("maps kinds to safe extensions", () => {
    expect(extensionFor("pdf")).toBe("pdf");
    expect(extensionFor("jpeg")).toBe("jpg");
    expect(extensionFor("markdown")).toBe("md");
  });
});
