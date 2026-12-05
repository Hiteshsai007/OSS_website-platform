import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildEventsFeedIcs } from "@/lib/events/calendar";

export const dynamic = "force-dynamic";

function resolveSiteUrl(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return new URL(request.url).origin;
}

export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Calendar feed is temporarily unavailable." },
      { status: 503 },
    );
  }

  const { data: events, error } = await supabase
    .from("events")
    .select("id, slug, title, summary, description, starts_at, ends_at, location, status, updated_at")
    .eq("status", "published")
    .gte("ends_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(100);

  if (error) {
    return NextResponse.json(
      { error: "Unable to load events calendar feed." },
      { status: 500 },
    );
  }

  const ics = buildEventsFeedIcs(
    (events ?? []).map((event) => ({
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
    })),
    {
      baseUrl: resolveSiteUrl(request),
      calendarName: "Open Source Society Upcoming Events",
    },
  );

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="oss-upcoming-events.ics"',
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
