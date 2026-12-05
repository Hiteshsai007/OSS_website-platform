import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildEventIcs, sanitizeIcsFilename } from "@/lib/events/calendar";

export const dynamic = "force-dynamic";

function resolveSiteUrl(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return new URL(request.url).origin;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Calendar export is temporarily unavailable." },
      { status: 503 },
    );
  }

  const { data: event, error } = await supabase
    .from("events")
    .select("id, slug, title, summary, description, starts_at, ends_at, location, eligibility, status, updated_at")
    .eq("slug", slug)
    .in("status", ["published", "completed"])
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Unable to load event calendar data." },
      { status: 500 },
    );
  }

  if (!event) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  const ics = buildEventIcs(
    {
      id: event.id,
      slug: event.slug,
      title: event.title,
      summary: event.summary,
      description: event.description,
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      location: event.location,
      status: event.status,
      updatedAt: event.updated_at,
    },
    { baseUrl: resolveSiteUrl(request) },
  );

  const filename = sanitizeIcsFilename(event.slug);
  const cacheControl =
    event.eligibility === "public"
      ? "public, max-age=300"
      : "private, no-store";

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
