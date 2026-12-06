import { describe, expect, it } from "vitest";
import { isMissingPriorityColumn } from "./columns";
import { notificationRowSchema } from "@/lib/notification-schema";

const row = { id: "79100000-0000-4000-8000-000000000001", category: "events", title: "Test", body: "Body", href: null, created_at: "2026-01-01", read_at: null };

describe("notification priority compatibility", () => {
  it("accepts valid and unclassified rows but rejects unknown priorities", () => {
    expect(notificationRowSchema.safeParse(row).success).toBe(true);
    expect(notificationRowSchema.safeParse({ ...row, priority: null }).success).toBe(true);
    for (const priority of ["critical", "important", "informational"]) {
      expect(notificationRowSchema.safeParse({ ...row, priority }).success).toBe(true);
    }
    expect(notificationRowSchema.safeParse({ ...row, priority: "urgent" }).success).toBe(false);
  });
  it("only falls back for an absent priority column", () => {
    expect(isMissingPriorityColumn({ code: "42703", message: "column notifications.priority does not exist" })).toBe(true);
    expect(isMissingPriorityColumn({ code: "42501", message: "permission denied for priority" })).toBe(false);
    expect(isMissingPriorityColumn({ code: "42703", message: "column other does not exist" })).toBe(false);
    expect(isMissingPriorityColumn(null)).toBe(false);
  });
});
