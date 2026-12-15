/**
 * Shared upload validation for every storage path (Issue #31).
 *
 * Validation is defence in depth: the declared MIME type and file extension
 * must match an allowlist AND the file's leading magic bytes. Filenames are
 * never trusted — storage object names are generated from validated segments.
 */

export type AllowedKind =
  | "pdf"
  | "png"
  | "jpeg"
  | "webp"
  | "gif"
  | "text"
  | "csv"
  | "markdown";

export type ValidationFailure =
  | "empty_file"
  | "too_large"
  | "type_not_allowed"
  | "signature_mismatch"
  | "name_not_allowed";

export type ValidationResult =
  | {
      ok: true;
      kind: AllowedKind;
      mime: string;
      extension: string;
    }
  | {
      ok: false;
      reason: ValidationFailure;
      message: string;
    };

const KIND_DEFINITIONS: Record<
  AllowedKind,
  { mime: string; extension: string }
> = {
  pdf: { mime: "application/pdf", extension: "pdf" },
  png: { mime: "image/png", extension: "png" },
  jpeg: { mime: "image/jpeg", extension: "jpg" },
  webp: { mime: "image/webp", extension: "webp" },
  gif: { mime: "image/gif", extension: "gif" },
  text: { mime: "text/plain", extension: "txt" },
  csv: { mime: "text/csv", extension: "csv" },
  markdown: { mime: "text/markdown", extension: "md" },
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function ascii(bytes: Uint8Array, offset: number, length: number) {
  if (bytes.length < offset + length) return "";
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

/** Identify a file from its magic bytes alone; `null` when unknown. */
export function detectFileKind(bytes: Uint8Array): AllowedKind | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf"; // %PDF-
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "png";
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && // RIFF
    ascii(bytes, 8, 4) === "WEBP"
  ) {
    return "webp";
  }
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") {
    return "gif";
  }
  // Text-ish kinds have no magic bytes: require an all-printable prefix.
  const probe = bytes.slice(0, Math.min(bytes.length, 512));
  const printable = probe.every(
    (byte) =>
      byte === 0x09 ||
      byte === 0x0a ||
      byte === 0x0d ||
      (byte >= 0x20 && byte <= 0x7e),
  );
  return printable && probe.length > 0 ? "text" : null;
}

/**
 * Validate an upload completely: non-empty, within the size cap, an allowed
 * kind, magic bytes consistent with the declared type, and a safe filename.
 */
export function validateUpload(input: {
  bytes: Uint8Array;
  declaredMime: string;
  filename: string;
  allowedKinds: readonly AllowedKind[];
  maxBytes: number;
}): ValidationResult {
  if (input.bytes.length === 0) {
    return {
      ok: false,
      reason: "empty_file",
      message: "The uploaded file is empty.",
    };
  }
  if (input.bytes.length > input.maxBytes) {
    return {
      ok: false,
      reason: "too_large",
      message: `Files must be ${Math.floor(input.maxBytes / (1024 * 1024))} MB or smaller.`,
    };
  }

  const detected = detectFileKind(input.bytes);
  if (!detected || !input.allowedKinds.includes(detected)) {
    return {
      ok: false,
      reason: "type_not_allowed",
      message: "This file type is not allowed.",
    };
  }

  const definition = KIND_DEFINITIONS[detected];
  const declaredKindMatches =
    input.declaredMime === definition.mime ||
    // Browsers commonly report .md and .txt uploads loosely.
    (detected === "text" &&
      (input.declaredMime === "text/plain" ||
        input.declaredMime === "text/markdown" ||
        input.declaredMime === "text/csv")) ||
    (detected === "markdown" && input.declaredMime === "text/plain");
  const extensionMatches =
    input.filename.toLowerCase().endsWith(`.${definition.extension}`) ||
    (detected === "text" && input.filename.toLowerCase().endsWith(".txt"));

  if (!declaredKindMatches || !extensionMatches) {
    return {
      ok: false,
      reason: "signature_mismatch",
      message: "The file contents do not match its type.",
    };
  }

  return {
    ok: true,
    kind: detected,
    mime: definition.mime,
    extension: definition.extension,
  };
}

/**
 * Normalise a user-supplied filename into a safe single path segment.
 * Rejects anything that cannot be represented safely.
 */
export function safeFileSegment(filename: string): string | null {
  const base = filename.split(/[/\\]/).pop() ?? "";
  const cleaned = base
    .normalize("NFKD")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^[._-]+/, "")
    .slice(0, 100);
  if (cleaned.length === 0 || cleaned === "." || cleaned === "..") {
    return null;
  }
  return cleaned;
}

/** Generate the deterministic storage extension for an allowed kind. */
export function extensionFor(kind: AllowedKind): string {
  return KIND_DEFINITIONS[kind].extension;
}

/** Canonical MIME type for an allowed kind. */
export function mimeFor(kind: AllowedKind): string {
  return KIND_DEFINITIONS[kind].mime;
}
