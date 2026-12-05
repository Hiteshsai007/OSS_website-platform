import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string; photoId: string }> },
) {
  const { slug, photoId } = await context.params;

  if (!UUID_REGEX.test(photoId)) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Gallery service is temporarily unavailable." },
      { status: 503 },
    );
  }

  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();

  if (eventError || !event) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  // RLS strictly gates this query by consent_status, album archival, visibility, and event manager role
  const { data: photo, error: photoError } = await supabase
    .from("event_gallery_photos")
    .select("id, mime_type, status")
    .eq("id", photoId)
    .eq("event_id", event.id)
    .maybeSingle();

  if (photoError || !photo || photo.status === "removed") {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  const secretClient = createSupabaseSecretClient();
  if (!secretClient) {
    return NextResponse.json(
      { error: "Gallery storage is temporarily unavailable." },
      { status: 503 },
    );
  }

  // Resolve private storage_path via service_role only after caller RLS check has passed
  const { data: storageMeta, error: storageMetaError } = await secretClient
    .from("event_gallery_photos")
    .select("storage_path")
    .eq("id", photo.id)
    .maybeSingle();

  if (storageMetaError || !storageMeta?.storage_path) {
    return NextResponse.json({ error: "Photo file not found." }, { status: 404 });
  }

  const { data: blob, error: downloadError } = await secretClient.storage
    .from("event-gallery-media")
    .download(storageMeta.storage_path);

  if (downloadError || !blob) {
    return NextResponse.json({ error: "Photo file not found." }, { status: 404 });
  }

  const buffer = await blob.arrayBuffer();

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": photo.mime_type,
      // Never cache private/consent-gated photos across sessions so withdrawals take effect immediately
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
