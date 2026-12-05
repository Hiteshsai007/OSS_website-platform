export interface CalendarEventInput {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description?: string | null;
  startsAt: string;
  endsAt: string;
  location?: string | null;
  status?: "draft" | "published" | "cancelled" | "completed";
  updatedAt?: string | null;
}

const ICS_MAX_OCTETS = 75;
const UTF8_ENCODER = new TextEncoder();

export function formatIcsUtcDate(isoOrDate: string | Date): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid calendar date: ${String(isoOrDate)}`);
  }

  const year = date.getUTCFullYear().toString().padStart(4, "0");
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const day = date.getUTCDate().toString().padStart(2, "0");
  const hours = date.getUTCHours().toString().padStart(2, "0");
  const minutes = date.getUTCMinutes().toString().padStart(2, "0");
  const seconds = date.getUTCSeconds().toString().padStart(2, "0");

  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
}

export function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    // Strip ASCII control characters other than tab and newline
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

/**
 * RFC 5545 Section 3.1: fold lines longer than 75 UTF-8 octets with CRLF + SPACE,
 * never splitting in the middle of a multi-byte Unicode character.
 */
export function foldIcsLine(line: string): string {
  if (UTF8_ENCODER.encode(line).length <= ICS_MAX_OCTETS) {
    return line;
  }

  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  let maxBytes = ICS_MAX_OCTETS;

  for (const char of line) {
    const charBytes = UTF8_ENCODER.encode(char).length;
    if (currentBytes + charBytes > maxBytes && current.length > 0) {
      parts.push(current);
      current = ` ${char}`;
      currentBytes = 1 + charBytes;
      maxBytes = ICS_MAX_OCTETS;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    parts.push(current);
  }

  return parts.join("\r\n");
}

function buildDescription(event: CalendarEventInput, eventUrl?: string): string {
  const sections: string[] = [];
  const summary = event.summary.trim();
  const description = (event.description ?? "").trim();

  if (summary) sections.push(summary);
  if (description && description !== summary) sections.push(description);
  if (eventUrl) sections.push(`Event details: ${eventUrl}`);

  return sections.join("\n\n");
}

function buildEventUrl(baseUrl: string | undefined, slug: string): string | undefined {
  if (!baseUrl) return undefined;
  const normalized = baseUrl.replace(/\/+$/, "");
  return `${normalized}/events/${encodeURIComponent(slug)}`;
}

function buildVEventLines(
  event: CalendarEventInput,
  options: { baseUrl?: string; now?: Date },
): string[] {
  const eventUrl = buildEventUrl(options.baseUrl, event.slug);
  const dtStamp = formatIcsUtcDate(event.updatedAt ?? options.now ?? new Date());
  const dtStart = formatIcsUtcDate(event.startsAt);
  const dtEnd = formatIcsUtcDate(event.endsAt);
  const icsStatus = event.status === "cancelled" ? "CANCELLED" : "CONFIRMED";
  const description = buildDescription(event, eventUrl);
  const location = (event.location ?? "").trim();

  const lines = [
    "BEGIN:VEVENT",
    `UID:${event.id}@oss-website-platform`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(event.title.trim())}`,
    `STATUS:${icsStatus}`,
  ];

  if (description) {
    lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  }

  if (location) {
    lines.push(`LOCATION:${escapeIcsText(location)}`);
  }

  if (eventUrl) {
    lines.push(`URL:${eventUrl}`);
  }

  lines.push("END:VEVENT");
  return lines;
}

export function buildEventIcs(
  event: CalendarEventInput,
  options: { baseUrl?: string; calendarName?: string; now?: Date } = {},
): string {
  return buildEventsFeedIcs([event], {
    baseUrl: options.baseUrl,
    calendarName: options.calendarName ?? event.title,
    now: options.now,
  });
}

export function buildEventsFeedIcs(
  events: CalendarEventInput[],
  options: { baseUrl?: string; calendarName?: string; now?: Date } = {},
): string {
  const calendarName = (options.calendarName ?? "Open Source Society Events").trim();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Open Source Society//Event Platform//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const event of events) {
    lines.push(...buildVEventLines(event, options));
  }

  lines.push("END:VCALENDAR");

  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

export function buildGoogleCalendarUrl(
  event: CalendarEventInput,
  options: { baseUrl?: string } = {},
): string {
  const eventUrl = buildEventUrl(options.baseUrl, event.slug);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title.trim(),
    dates: `${formatIcsUtcDate(event.startsAt)}/${formatIcsUtcDate(event.endsAt)}`,
    details: buildDescription(event, eventUrl),
  });

  const location = (event.location ?? "").trim();
  if (location) {
    params.set("location", location);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function sanitizeIcsFilename(slug: string): string {
  const safe = slug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${safe || "event"}.ics`;
}
