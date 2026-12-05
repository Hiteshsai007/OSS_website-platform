import { describe, expect, it, vi, beforeEach } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { GET } from "./route";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

const mockedCreateClient = vi.mocked(createSupabaseServerClient);

describe("GET /api/events/[slug]/calendar.ics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns RFC 5545 calendar data with attachment headers for a published event", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: "22000000-0000-0000-0000-000000000001",
        slug: "git-workshop",
        title: "Git Workshop",
        summary: "Learn Git collaboratively.",
        description: "Bring your laptop.",
        starts_at: "2026-12-20T10:00:00.000Z",
        ends_at: "2026-12-20T12:00:00.000Z",
        location: "Main Lab",
        eligibility: "public",
        status: "published",
        updated_at: "2026-12-04T08:00:00.000Z",
      },
      error: null,
    });

    mockedCreateClient.mockResolvedValue({
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            in: vi.fn().mockReturnValue({ maybeSingle }),
          }),
        }),
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(
      new Request("https://oss.svit.edu.in/api/events/git-workshop/calendar.ics"),
      { params: Promise.resolve({ slug: "git-workshop" }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="git-workshop.ics"',
    );
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");

    const body = await response.text();
    expect(body).toContain("BEGIN:VCALENDAR\r\n");
    expect(body).toContain("SUMMARY:Git Workshop\r\n");
    expect(body).toContain("DTSTART:20261220T100000Z\r\n");
    expect(body).toContain("DTEND:20261220T120000Z\r\n");
  });

  it("uses private no-store cache headers for members-only events", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: "22000000-0000-0000-0000-000000000002",
        slug: "members-sync",
        title: "Members Sync",
        summary: "Internal sync.",
        description: null,
        starts_at: "2026-12-21T10:00:00.000Z",
        ends_at: "2026-12-21T11:00:00.000Z",
        location: "Discord",
        eligibility: "members",
        status: "published",
        updated_at: "2026-12-04T08:00:00.000Z",
      },
      error: null,
    });

    mockedCreateClient.mockResolvedValue({
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            in: vi.fn().mockReturnValue({ maybeSingle }),
          }),
        }),
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(
      new Request("https://oss.svit.edu.in/api/events/members-sync/calendar.ics"),
      { params: Promise.resolve({ slug: "members-sync" }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("returns 404 when the event is not found or not visible", async () => {
    mockedCreateClient.mockResolvedValue({
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            in: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        }),
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(
      new Request("https://oss.svit.edu.in/api/events/draft-event/calendar.ics"),
      { params: Promise.resolve({ slug: "draft-event" }) },
    );

    expect(response.status).toBe(404);
  });
});
