import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import {
  GALLERY_VISIBILITIES,
  MAX_BULK_UPLOAD_FILES,
  MAX_GALLERY_PHOTO_BYTES,
  PHOTO_CONSENT_STATUSES,
  type GalleryVisibility,
  type PhotoConsentStatus,
  detectGalleryImageMimeType,
  mimeTypeToExtension,
} from "@/lib/events/feedback-gallery-schema";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isConsentStatus(value: string): value is PhotoConsentStatus {
  return (PHOTO_CONSENT_STATUSES as readonly string[]).includes(value);
}

function isVisibility(value: string): value is GalleryVisibility {
  return (GALLERY_VISIBILITIES as readonly string[]).includes(value);
}

function defaultAltFromFilename(filename: string, index: number): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (base.length >= 3) {
    return base.slice(0, 280);
  }
  return `Event gallery photo ${index + 1}`;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: eventId } = await context.params;
  if (!UUID_REGEX.test(eventId)) {
    return NextResponse.json({ error: "Invalid event ID." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Gallery upload requires Supabase configuration." },
      { status: 503 },
    );
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email_confirmed_at) {
    return NextResponse.json(
      { error: "Verified sign-in is required." },
      { status: 401 },
    );
  }

  const [{ data: canManage, error: permError }, mfaResult] = await Promise.all([
    supabase.rpc("has_permission", { permission_key: "events.manage" }),
    supabase.auth.mfa?.getAuthenticatorAssuranceLevel
      ? supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      : Promise.resolve({ data: { currentLevel: null }, error: null }),
  ]);

  if (permError || canManage !== true) {
    return NextResponse.json(
      { error: "Event management permission is required." },
      { status: 403 },
    );
  }

  if (mfaResult.data?.currentLevel !== "aal2") {
    return NextResponse.json(
      { error: "Multi-factor authentication (AAL2) is required to upload gallery photos." },
      { status: 403 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data upload payload." },
      { status: 400 },
    );
  }

  const albumId = String(formData.get("albumId") ?? "").trim();
  const consentStatusRaw = String(formData.get("consentStatus") ?? "pending").trim();
  const visibilityRaw = String(formData.get("visibility") ?? "public").trim();
  const photographerCredit = String(formData.get("photographerCredit") ?? "").trim().slice(0, 120);
  const consentNotes = String(formData.get("consentNotes") ?? "").trim().slice(0, 500);
  const defaultCaption = String(formData.get("caption") ?? "").trim().slice(0, 500);

  if (!UUID_REGEX.test(albumId)) {
    return NextResponse.json({ error: "Select a valid gallery album." }, { status: 400 });
  }

  if (!isConsentStatus(consentStatusRaw)) {
    return NextResponse.json({ error: "Invalid photo consent status." }, { status: 400 });
  }

  if (!isVisibility(visibilityRaw)) {
    return NextResponse.json({ error: "Invalid photo visibility." }, { status: 400 });
  }

  const files = formData
    .getAll("files")
    .filter((entry): entry is File => entry instanceof File && entry.size > 0);

  if (files.length === 0) {
    return NextResponse.json(
      { error: "Attach at least one image file to upload." },
      { status: 400 },
    );
  }

  if (files.length > MAX_BULK_UPLOAD_FILES) {
    return NextResponse.json(
      { error: `Upload at most ${MAX_BULK_UPLOAD_FILES} images per batch.` },
      { status: 400 },
    );
  }

  const { data: album, error: albumError } = await supabase
    .from("event_gallery_albums")
    .select("id")
    .eq("id", albumId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (albumError || !album) {
    return NextResponse.json(
      { error: "Gallery album not found for this event." },
      { status: 404 },
    );
  }

  const secretClient = createSupabaseSecretClient();
  if (!secretClient) {
    return NextResponse.json(
      { error: "Gallery storage is not configured." },
      { status: 503 },
    );
  }

  const { data: latestPhoto } = await supabase
    .from("event_gallery_photos")
    .select("display_order")
    .eq("album_id", albumId)
    .order("display_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  let nextOrder =
    typeof latestPhoto?.display_order === "number"
      ? latestPhoto.display_order + 1
      : 0;

  const uploaded: Array<{ id: string; filename: string; mimeType: string }> = [];
  const errors: Array<{ filename: string; error: string }> = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (file.size > MAX_GALLERY_PHOTO_BYTES) {
      errors.push({
        filename: file.name,
        error: "File exceeds the 10 MB maximum size limit.",
      });
      continue;
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const detectedMime = detectGalleryImageMimeType(bytes);

    if (!detectedMime) {
      errors.push({
        filename: file.name,
        error: "Unsupported or unrecognized image format (use JPEG, PNG, WebP, or AVIF).",
      });
      continue;
    }

    const extension = mimeTypeToExtension(detectedMime);
    const storagePath = `events/${eventId}/${albumId}/${randomUUID()}.${extension}`;

    const { error: uploadError } = await secretClient.storage
      .from("event-gallery-media")
      .upload(storagePath, bytes, {
        contentType: detectedMime,
        upsert: false,
      });

    if (uploadError) {
      errors.push({
        filename: file.name,
        error: "Failed to store uploaded photo in private bucket.",
      });
      continue;
    }

    const altText = defaultAltFromFilename(file.name, index);
    const { data: photoId, error: rpcError } = await supabase.rpc(
      "create_event_gallery_photo",
      {
        p_event_id: eventId,
        p_album_id: albumId,
        p_storage_path: storagePath,
        p_mime_type: detectedMime,
        p_byte_size: file.size,
        p_caption: defaultCaption,
        p_alt_text: altText,
        p_photographer_credit: photographerCredit,
        p_consent_status: consentStatusRaw,
        p_consent_notes: consentNotes,
        p_visibility: visibilityRaw,
        p_display_order: nextOrder,
      },
    );

    if (rpcError || typeof photoId !== "string") {
      // Clean up orphaned storage object if metadata insert fails
      await secretClient.storage
        .from("event-gallery-media")
        .remove([storagePath]);
      errors.push({
        filename: file.name,
        error: rpcError?.message ?? "Failed to save photo metadata.",
      });
      continue;
    }

    nextOrder += 1;
    uploaded.push({
      id: photoId,
      filename: file.name,
      mimeType: detectedMime,
    });
  }

  const status = uploaded.length > 0 ? 201 : 400;
  return NextResponse.json(
    {
      uploadedCount: uploaded.length,
      uploaded,
      errors,
    },
    { status },
  );
}
