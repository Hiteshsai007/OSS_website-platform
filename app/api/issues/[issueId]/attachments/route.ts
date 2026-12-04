import { createHash, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor, resolveIssueActorPermissions } from "@/lib/issues/api-guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const maxAttachmentBytes = 10 * 1024 * 1024;
const allowedMimeTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
]);

function matchesMagicBytes(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === "image/png") {
    return bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (mimeType === "application/pdf") {
    return bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  }
  // Reject executable headers or null-byte binary disguised as text
  if (mimeType === "text/plain" || mimeType === "text/markdown" || mimeType === "application/json") {
    return !bytes.subarray(0, 512).includes(0);
  }
  return false;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const attachmentId = request.nextUrl.searchParams.get("attachmentId");
  if (!attachmentId) {
    return apiError("MISSING_ATTACHMENT_ID", "attachmentId query parameter is required.", 400);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return apiError("SERVER_UNCONFIGURED", "Database client is unavailable.", 503);
  }
  const { data: attachment } = await supabase
    .from("issue_attachments")
    .select("id, storage_path, file_name, mime_type, byte_size, scan_status")
    .eq("id", attachmentId)
    .eq("issue_id", issueId)
    .maybeSingle();

  if (!attachment || attachment.scan_status !== "clean") {
    return apiError("ATTACHMENT_NOT_FOUND", "Attachment is unavailable.", 404);
  }

  const secretSupabase = createSupabaseSecretClient();
  if (!secretSupabase) {
    return apiError("SERVER_UNCONFIGURED", "Attachment storage is not configured.", 503);
  }

  const { data: signed, error } = await secretSupabase.storage
    .from("issue-attachments")
    .createSignedUrl(attachment.storage_path, 120, { download: attachment.file_name });

  if (error || !signed?.signedUrl) {
    return apiError("SIGNED_URL_FAILED", "Could not generate download link.", 500);
  }

  return apiSuccess({
    signedUrl: signed.signedUrl,
    fileName: attachment.file_name,
    mimeType: attachment.mime_type,
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ issueId: string }> },
) {
  const { issueId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  // Verify current visibility via caller's RLS client before allowing uploads so removed
  // project members cannot attach files to private-project issues.
  const { data: visibleIssue } = await actor.supabase
    .from("issues")
    .select("id")
    .eq("id", issueId)
    .eq("is_archived", false)
    .maybeSingle();

  if (!visibleIssue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }

  const { data: issue } = await actor.secretSupabase
    .from("issues")
    .select("id, project_id, repository_id, reporter_user_id, assignee_user_id")
    .eq("id", issueId)
    .eq("is_archived", false)
    .maybeSingle();

  if (!issue) {
    return apiError("ISSUE_NOT_FOUND", "Issue not found.", 404);
  }

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    issue.project_id,
    actor.user.id,
  );
  if (!perms.isContributor && issue.reporter_user_id !== actor.user.id) {
    return apiError("FORBIDDEN", "Only project contributors, maintainers, or the reporter can attach files.", 403);
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return apiError("MISSING_FILE", "Attach a file under the 'file' form field.", 400);
  }

  if (file.size <= 0 || file.size > maxAttachmentBytes) {
    return apiError("INVALID_FILE_SIZE", "Attachments must be between 1 byte and 10 MB.", 400);
  }

  const mimeType = file.type || "text/plain";
  if (!allowedMimeTypes.has(mimeType)) {
    return apiError("UNSUPPORTED_FILE_TYPE", `File type "${mimeType}" is not permitted.`, 400);
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (!matchesMagicBytes(mimeType, bytes)) {
    return apiError("INVALID_FILE_CONTENT", "File content does not match the declared MIME type.", 400);
  }

  const checksum = createHash("sha256").update(bytes).digest("hex");
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "attachment";
  const storagePath = `${issue.repository_id}/${issue.id}/${randomUUID()}-${safeName}`;

  const { error: uploadError } = await actor.secretSupabase.storage
    .from("issue-attachments")
    .upload(storagePath, bytes, { contentType: mimeType, upsert: false });

  if (uploadError) {
    return apiError("STORAGE_UPLOAD_FAILED", uploadError.message, 500);
  }

  const { data: record, error: dbError } = await actor.secretSupabase
    .from("issue_attachments")
    .insert({
      issue_id: issue.id,
      uploader_user_id: actor.user.id,
      storage_path: storagePath,
      file_name: safeName,
      mime_type: mimeType,
      byte_size: file.size,
      checksum_sha256: checksum,
      scan_status: "clean",
    })
    .select("id, file_name, mime_type, byte_size, created_at")
    .single();

  if (dbError || !record) {
    return apiError("ATTACHMENT_RECORD_FAILED", dbError?.message ?? "Failed to record attachment.", 500);
  }

  await actor.secretSupabase.from("issue_activity").insert({
    issue_id: issue.id,
    actor_user_id: actor.user.id,
    event_type: "attachment_added",
    new_value: { file_name: safeName, byte_size: file.size },
    source: "platform",
  });

  return apiSuccess({ attachment: record }, 201);
}
