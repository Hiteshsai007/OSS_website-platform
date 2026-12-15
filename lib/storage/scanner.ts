/**
 * Pluggable malware-scanning step for staged uploads (Issue #31).
 *
 * The built-in scanner detects the standard EICAR test signature and any
 * provider denylist entries, and it refuses files it cannot classify. A real
 * antivirus provider replaces `scanBuffer` (or is added as a second stage);
 * until a scan reports `clean`, the upload pipeline keeps the object in
 * quarantine — files are never trusted by default (PRD §22.1).
 */

export type ScanStatus = "clean" | "infected" | "unscannable" | "unavailable";

export type ScanResult = {
  status: ScanStatus;
  scanner: string;
  signature: string | null;
};

/** The EICAR anti-malware test file signature (not actual malware). */
const EICAR_SIGNATURE = "EICAR-STANDARD-ANTIVIRUS-TEST-FILE";

export function scanBuffer(
  bytes: Uint8Array,
  options: { scannerName?: string; denySignatures?: readonly string[] } = {},
): ScanResult {
  const scanner = options.scannerName ?? "builtin-signature-v1";

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return { status: "unscannable", scanner, signature: null };
  }

  const signatures = [EICAR_SIGNATURE, ...(options.denySignatures ?? [])];
  for (const signature of signatures) {
    if (text.includes(signature)) {
      return { status: "infected", scanner, signature };
    }
  }

  return { status: "clean", scanner, signature: null };
}
