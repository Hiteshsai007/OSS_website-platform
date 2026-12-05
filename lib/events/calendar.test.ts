import { describe, expect, it } from "vitest";
import {
  buildEventIcs,
  buildEventsFeedIcs,
  buildGoogleCalendarUrl,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtcDate,
  sanitizeIcsFilename,
  type CalendarEventInput,
} from "./calendar";

const sampleEvent: CalendarEventInput = {
  id: "22000000-0000-0000-0000-000000000001",
  slug: "open-source-workshop",
  title: "Open Source Workshop, Part 1; Git & PRs",
  summary: "Hands-on session covering forks, branches, and reviews.",
  description: "Bring your laptop.\nPath: C:\\oss\\workshop",
  startsAt: "2026-12-15T14:30:00.000Z",
  endsAt: "2026-12-15T16:30:00.000Z",
  location: "SVIT Auditorium, Room 204; Bengaluru",
  status: "published",
  updatedAt: "2026-12-04T09:00:00.000Z",
};

describe("calendar exports", () => {
  it("formats ISO dates to RFC 5545 UTC timestamps", () => {
    expect(formatIcsUtcDate("2026-12-15T14:30:00+05:30")).toBe("20261215T090000Z");
    expect(() => formatIcsUtcDate("not-a-date")).toThrow();
  });

  it("escapes RFC 5545 special characters and normalizes newlines", () => {
    expect(escapeIcsText("A, B; C\\D\r\nLine 2\nLine 3")).toBe(
      "A\\, B\\; C\\\\D\\nLine 2\\nLine 3",
    );
  });

  it("folds lines longer than 75 UTF-8 octets without breaking multi-byte characters", () => {
    const longLine = `SUMMARY:${"🚀".repeat(25)}`; // each emoji is 4 UTF-8 bytes
    const folded = foldIcsLine(longLine);
    const segments = folded.split("\r\n");

    expect(segments.length).toBeGreaterThan(1);
    for (const [idx, segment] of segments.entries()) {
      expect(new TextEncoder().encode(segment).length).toBeLessThanOrEqual(75);
      if (idx > 0) {
        expect(segment.startsWith(" ")).toBe(true);
      }
    }
    // Unfolding reconstructs original line verbatim
    expect(folded.replace(/\r\n /g, "")).toBe(longLine);
  });

  it("builds RFC 5545 compliant single-event .ics output with CRLF endings", () => {
    const ics = buildEventIcs(sampleEvent, {
      baseUrl: "https://oss.svit.edu.in/",
    });

    expect(ics.endsWith("\r\n")).toBe(true);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("BEGIN:VCALENDAR\r\n");
    expect(unfolded).toContain("VERSION:2.0\r\n");
    expect(unfolded).toContain("METHOD:PUBLISH\r\n");
    expect(unfolded).toContain("UID:22000000-0000-0000-0000-000000000001@oss-website-platform\r\n");
    expect(unfolded).toContain("DTSTART:20261215T143000Z\r\n");
    expect(unfolded).toContain("DTEND:20261215T163000Z\r\n");
    expect(unfolded).toContain("SUMMARY:Open Source Workshop\\, Part 1\\; Git & PRs\r\n");
    expect(unfolded).toContain("LOCATION:SVIT Auditorium\\, Room 204\\; Bengaluru\r\n");
    expect(unfolded).toContain("URL:https://oss.svit.edu.in/events/open-source-workshop\r\n");
    expect(unfolded).toContain("STATUS:CONFIRMED\r\n");
    expect(unfolded).toContain("END:VEVENT\r\n");
    expect(unfolded).toContain("END:VCALENDAR\r\n");
  });

  it("builds multi-event feeds and marks cancelled events appropriately", () => {
    const cancelledEvent: CalendarEventInput = {
      ...sampleEvent,
      id: "22000000-0000-0000-0000-000000000002",
      slug: "cancelled-talk",
      title: "Cancelled Talk",
      status: "cancelled",
    };
    const feed = buildEventsFeedIcs([sampleEvent, cancelledEvent], {
      calendarName: "OSS Feed",
    });
    const unfolded = feed.replace(/\r\n /g, "");
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(unfolded).toContain("STATUS:CANCELLED\r\n");
    expect(unfolded).toContain("X-WR-CALNAME:OSS Feed\r\n");
  });

  it("builds a Google Calendar template URL with UTC dates, details, and location", () => {
    const url = new URL(
      buildGoogleCalendarUrl(sampleEvent, { baseUrl: "https://oss.svit.edu.in" }),
    );
    expect(url.origin).toBe("https://calendar.google.com");
    expect(url.pathname).toBe("/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("text")).toBe(sampleEvent.title);
    expect(url.searchParams.get("dates")).toBe("20261215T143000Z/20261215T163000Z");
    expect(url.searchParams.get("location")).toBe(sampleEvent.location);
    expect(url.searchParams.get("details")).toContain(
      "https://oss.svit.edu.in/events/open-source-workshop",
    );
  });

  it("sanitizes .ics download filenames", () => {
    expect(sanitizeIcsFilename("Open Source 101!!")).toBe("open-source-101.ics");
    expect(sanitizeIcsFilename("///")).toBe("event.ics");
  });
});
