import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import {
  extensionFor,
  safeFileSegment,
  validateUpload,
  type AllowedKind,
} from "@/lib/storage/file-validation";
import { scanBuffer, type ScanResult } from "@/lib/storage/scanner";

/**
 * Stage-validate-scan-promote pipeline for uploads (Issue #31).
 *
 * Every upload lands in the private `upload-quarantine` bucket first, is
 * validated against magic bytes, scanned, and only promoted to its
 * destination bucket after a clean scan. The destination's database trigger
 * rejects direct inserts that skip this pipeline, so no file can reach a
 * bucket — public or private — without passing its security checks
 * (PRD §22.1: files must not become accessible before required checks are
 * complete; if scanning is unavailable the file stays quarantined).
 */

export const QUARANTINE_BUCKET = "upload-quarantine";

export type ProcessUploadInput = {
  bytes: Uint8Array;
  filename: string;
  declaredMime: string;
  allowedKinds: readonly AllowedKind[];
  maxBytes: number;
  destinationBucket: string;
  /** Destination object path — generated, never user-controlled. */
  buildDestinationPath: (validated: {
    kind: AllowedKind;
    extension: string;
    safeName: string;
  }) => string;
};

export type ProcessUploadResult =
  | {
      ok: true;
      destinationPath: string;
      mime: string;
      scan: ScanResult;
    }
  | {
      ok: false;
      reason: "validation" | "scan" | "pipeline";
      message: string;
      scan?: ScanResult;
    };

export async function processUpload(
  userClient: SupabaseClient,
  input: ProcessUploadInput,
): Promise<ProcessUploadResult> {
  const validated = validateUpload({
    bytes: input.bytes,
    declaredMime: input.declaredMime,
    filename: input.filename,
    allowedKinds: input.allowedKinds,
    maxBytes: input.maxBytes,
  });
  if (!validated.ok) {
    return {
      ok: false,
      reason: "validation",
      message: validated.message,
    };
  }

  const safeName = safeFileSegment(input.filename);
  if (!safeName) {
    return {
      ok: false,
      reason: "validation",
      message: "The file name is not allowed.",
    };
  }

  const destinationPath = input.buildDestinationPath({
    kind: validated.kind,
    extension: extensionFor(validated.kind),
    safeName,
  });

  const service = createSupabaseSecretClient();
  if (!service) {
    return {
      ok: false,
      reason: "pipeline",
      message: "File processing is not configured.",
    };
  }

  const quarantinePath = `${destinationPath}.${randomUUID()}.staged`;

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return {
      ok: false,
      reason: "pipeline",
      message: "The uploader could not be verified.",
    };
  }

  const { error: uploadError } = await userClient.storage
    .from(QUARANTINE_BUCKET)
    .upload(quarantinePath, input.bytes, {
      contentType: validated.mime,
      upsert: false,
    });
  if (uploadError) {
    return {
      ok: false,
      reason: "pipeline",
      message: `Unable to stage the upload: ${uploadError.message}`,
    };
  }

  const { error: registerError } = await service.rpc(
    "register_storage_object_scan",
    {
      p_quarantine_path: quarantinePath,
      p_destination_bucket: input.destinationBucket,
      p_destination_path: destinationPath,
    },
  );
  if (registerError) {
    await discardQuarantined(userClient, quarantinePath);
    return {
      ok: false,
      reason: "pipeline",
      message: "The upload could not be registered for scanning.",
    };
  }

  // Fail closed: any scanner error or unclean verdict leaves the object in
  // quarantine and surfaces an error — it is never silently trusted.
  let scan: ScanResult;
  try {
    scan = scanBuffer(input.bytes);
  } catch {
    scan = { status: "unavailable", scanner: "builtin-signature-v1", signature: null };
  }

  const { error: scanError } = await service.rpc("record_storage_object_scan", {
    p_quarantine_path: quarantinePath,
    p_scan_status: scan.status,
    p_scanner: scan.scanner,
    p_signature: scan.signature,
  });
  if (scanError || scan.status !== "clean") {
    return {
      ok: false,
      reason: scan.status === "infected" ? "scan" : "pipeline",
      message:
        scan.status === "infected"
          ? "This file was rejected by security scanning."
          : "Security scanning is unavailable; the file remains quarantined.",
      scan,
    };
  }

  const { error: promoteError } = await service.rpc("promote_storage_object", {
    p_quarantine_path: quarantinePath,
    p_destination_bucket: input.destinationBucket,
    p_destination_path: destinationPath,
  });
  if (promoteError) {
    return {
      ok: false,
      reason: "pipeline",
      message: "The upload could not pass the security gate.",
      scan,
    };
  }

  const { error: copyError } = await service.storage
    .from(QUARANTINE_BUCKET)
    .copy(quarantinePath, destinationPath, {
      destinationBucket: input.destinationBucket,
    });
  if (copyError) {
    return {
      ok: false,
      reason: "pipeline",
      message: `Unable to finish the upload: ${copyError.message}`,
      scan,
    };
  }

  await service.rpc("complete_storage_promotion", {
    p_quarantine_path: quarantinePath,
    p_destination_bucket: input.destinationBucket,
    p_destination_path: destinationPath,
  });
  await userClient.storage.from(QUARANTINE_BUCKET).remove([quarantinePath]);

  return {
    ok: true,
    destinationPath,
    mime: validated.mime,
    scan,
  };
}

async function discardQuarantined(
  userClient: SupabaseClient,
  quarantinePath: string,
) {
  await userClient.storage.from(QUARANTINE_BUCKET).remove([quarantinePath]);
}
