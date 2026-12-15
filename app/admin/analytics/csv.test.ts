import { describe, expect, it } from "vitest";
import { buildAnalyticsCsv } from "@/app/admin/analytics/csv";

describe("buildAnalyticsCsv", () => {
  it("renders a header and one line per row", () => {
    const csv = buildAnalyticsCsv([
      { category: "users", metric: "registered_users", value: 12, previous_value: 10 },
      { category: "events", metric: "events_hosted", value: 3, previous_value: null },
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("category,metric,value,previous_value");
    expect(lines[1]).toBe("users,registered_users,12,10");
    expect(lines[2]).toBe("events,events_hosted,3,");
  });

  it("escapes commas, quotes, and newlines per RFC 4180", () => {
    const csv = buildAnalyticsCsv([
      { category: 'we"ird, cat', metric: "line\nbreak", value: 1 },
    ]);
    expect(csv).toContain('"we""ird, cat","line\nbreak",1,');
  });
});
