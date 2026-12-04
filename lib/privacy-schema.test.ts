import { describe, expect, it } from "vitest";
import {
  escapeCsvCell,
  processDeletionRequestSchema,
  reviewCorrectionRequestSchema,
  serializePersonalDataToCsv,
  submitCorrectionRequestSchema,
} from "./privacy-schema";

describe("privacy-schema", () => {
  it("validates a correction request and normalizes optional blank currentValue to null", () => {
    const parsed = submitCorrectionRequestSchema.safeParse({
      category: "certificates",
      fieldName: "Participant Name",
      currentValue: "   ",
      requestedValue: "Asha Rao",
      reason: "Certificate missed my surname after profile update.",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.currentValue).toBeNull();
      expect(parsed.data.fieldName).toBe("Participant Name");
    }
  });

  it("rejects short reasons or unknown categories on correction requests", () => {
    const badReason = submitCorrectionRequestSchema.safeParse({
      category: "profile",
      fieldName: "Display Name",
      requestedValue: "Asha Rao",
      reason: "Fix",
    });
    expect(badReason.success).toBe(false);

    const badCategory = submitCorrectionRequestSchema.safeParse({
      category: "billing",
      fieldName: "Invoice",
      requestedValue: "Updated",
      reason: "Needs correction on billing statement.",
    });
    expect(badCategory.success).toBe(false);
  });

  it("requires resolution notes when resolving or rejecting a correction request", () => {
    const resolvedWithoutNotes = reviewCorrectionRequestSchema.safeParse({
      requestId: "11111111-1111-4111-8111-111111111111",
      status: "resolved",
      resolutionNotes: "   ",
    });
    expect(resolvedWithoutNotes.success).toBe(false);

    const inReviewWithoutNotes = reviewCorrectionRequestSchema.safeParse({
      requestId: "11111111-1111-4111-8111-111111111111",
      status: "in_review",
    });
    expect(inReviewWithoutNotes.success).toBe(true);
  });

  it("validates account deletion processing inputs", () => {
    const ok = processDeletionRequestSchema.safeParse({
      requestId: "11111111-1111-4111-8111-111111111111",
      action: "complete",
      resolutionNotes: "Verified request and anonymized profile.",
    });
    expect(ok.success).toBe(true);

    const bad = processDeletionRequestSchema.safeParse({
      requestId: "not-a-uuid",
      action: "purge",
    });
    expect(bad.success).toBe(false);
  });

  it("neutralizes spreadsheet formula injection prefixes and escapes CSV syntax", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("@HYPERLINK")).toBe("'@HYPERLINK");
    expect(escapeCsvCell('hello, "world"\nline2')).toBe('"hello, ""world""\nline2"');
    expect(escapeCsvCell(null)).toBe("");
  });

  it("flattens structured personal data payloads into deterministic CSV rows", () => {
    const csv = serializePersonalDataToCsv({
      exported_at: "2026-12-04T00:00:00Z",
      account: { email: "member@example.com" },
      certificates: [{ certificate_number: "OSSC-1", participant_name: "=EvilName" }],
      notifications: [],
    });

    expect(csv).toContain("section,record_index,field,value");
    expect(csv).toContain("exported_at,0,value,2026-12-04T00:00:00Z");
    expect(csv).toContain("account,0,email,member@example.com");
    expect(csv).toContain("certificates,1,certificate_number,OSSC-1");
    expect(csv).toContain("certificates,1,participant_name,'=EvilName");
    expect(csv).toContain("notifications,0,items,none");
  });
});
