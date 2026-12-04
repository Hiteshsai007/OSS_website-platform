import { z } from "zod";

export const CORRECTION_CATEGORIES = [
  "profile",
  "membership",
  "contributions",
  "certificates",
  "events",
  "other",
] as const;

export type CorrectionCategory = (typeof CORRECTION_CATEGORIES)[number];

export const CORRECTION_CATEGORY_LABELS: Record<CorrectionCategory, string> = {
  profile: "Profile details",
  membership: "Club membership",
  contributions: "Contribution records",
  certificates: "Certificates",
  events: "Event attendance & registrations",
  other: "Other personal data",
};

export const CORRECTION_STATUSES = [
  "pending",
  "in_review",
  "resolved",
  "rejected",
] as const;

export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

export const submitCorrectionRequestSchema = z.object({
  category: z.enum(CORRECTION_CATEGORIES),
  fieldName: z
    .string()
    .trim()
    .min(1, "Enter the field or record name that needs correction.")
    .max(120, "Field name cannot exceed 120 characters."),
  currentValue: z
    .string()
    .trim()
    .max(500, "Current value cannot exceed 500 characters.")
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  requestedValue: z
    .string()
    .trim()
    .min(1, "Enter the corrected value you are requesting.")
    .max(1000, "Requested value cannot exceed 1000 characters."),
  reason: z
    .string()
    .trim()
    .min(5, "Explain briefly why this record should be corrected (at least 5 characters).")
    .max(2000, "Reason cannot exceed 2000 characters."),
});

export type SubmitCorrectionRequestInput = z.infer<typeof submitCorrectionRequestSchema>;

export const reviewCorrectionRequestSchema = z
  .object({
    requestId: z.string().uuid("Invalid correction request ID."),
    status: z.enum(["in_review", "resolved", "rejected"]),
    resolutionNotes: z
      .string()
      .trim()
      .max(2000, "Resolution notes cannot exceed 2000 characters.")
      .optional()
      .transform((v) => (v && v.length > 0 ? v : null)),
  })
  .refine(
    (data) =>
      data.status === "in_review" ||
      (typeof data.resolutionNotes === "string" && data.resolutionNotes.length > 0),
    {
      message: "Resolution notes are required when resolving or rejecting a correction request.",
      path: ["resolutionNotes"],
    },
  );

export const processDeletionRequestSchema = z.object({
  requestId: z.string().uuid("Invalid deletion request ID."),
  action: z.enum(["complete", "cancel"]),
  resolutionNotes: z
    .string()
    .trim()
    .max(2000, "Resolution notes cannot exceed 2000 characters.")
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const RETENTION_CATEGORIES = [
  "read_notifications",
  "contact_inquiries",
  "auth_rate_limits",
  "closed_privacy_requests",
  "disconnected_identities",
  "rejected_recruitment_applications",
] as const;

export type RetentionCategory = (typeof RETENTION_CATEGORIES)[number];

export const updateRetentionPolicySchema = z.object({
  category: z.enum(RETENTION_CATEGORIES),
  retentionDays: z.coerce
    .number()
    .int("Retention days must be a whole number.")
    .min(7, "Retention window must be at least 7 days.")
    .max(3650, "Retention window cannot exceed 3650 days (10 years)."),
  enabled: z.boolean(),
});

export const runRetentionJobSchema = z.object({
  dryRun: z.boolean(),
});

export interface DataRetentionPolicyItem {
  category: RetentionCategory;
  label: string;
  description: string;
  action: "delete" | "anonymize";
  retention_days: number;
  enabled: boolean;
  legal_basis: string;
  updated_at: string;
}

export interface DataRetentionCategorySummary {
  enabled: boolean;
  action: "delete" | "anonymize";
  retention_days: number;
  affected: number;
}

export interface DataRetentionJobRunItem {
  id: string;
  trigger_source: "scheduled_cron" | "manual_admin";
  triggered_by: string | null;
  dry_run: boolean;
  status: "completed" | "failed";
  summary: Record<string, DataRetentionCategorySummary>;
  total_affected: number;
  started_at: string;
  completed_at: string;
}

export interface PersonalDataExportPayload {
  exported_at: string;
  account: Record<string, unknown>;
  profile: Record<string, unknown>;
  user_settings: Record<string, unknown> | null;
  linked_accounts: Record<string, unknown>[];
  membership: Record<string, unknown> | null;
  membership_history: Record<string, unknown>[];
  project_memberships: Record<string, unknown>[];
  contribution_requests: Record<string, unknown>[];
  event_registrations: Record<string, unknown>[];
  certificates: Record<string, unknown>[];
  achievements: {
    available: boolean;
    items: Record<string, unknown>[];
    note: string;
  };
  notification_preferences: Record<string, unknown>[];
  notifications: Record<string, unknown>[];
  account_deletion_requests: Record<string, unknown>[];
  data_correction_requests: Record<string, unknown>[];
}

export interface DataCorrectionRequestItem {
  id: string;
  category: CorrectionCategory;
  field_name: string;
  current_value: string | null;
  requested_value: string;
  reason: string;
  status: CorrectionStatus;
  resolution_notes: string | null;
  requested_at: string;
  resolved_at: string | null;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Escapes a single CSV field and neutralizes spreadsheet formula prefixes
 * (`=`, `+`, `-`, `@`, tab, CR) so downloaded personal data exports cannot
 * execute formulas when opened in Excel or LibreOffice Calc.
 */
export function escapeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) {
    return "";
  }

  let text: string;
  if (typeof raw === "string") {
    text = raw;
  } else if (typeof raw === "number" || typeof raw === "boolean") {
    text = String(raw);
  } else {
    text = JSON.stringify(raw);
  }

  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

/**
 * Serializes a structured personal-data export object into a flat,
 * spreadsheet-safe CSV table with columns:
 * `section,record_index,field,value`
 */
export function serializePersonalDataToCsv(payload: Record<string, unknown>): string {
  const rows: string[] = ["section,record_index,field,value"];

  const pushRow = (section: string, index: number, field: string, value: unknown) => {
    rows.push(
      [
        escapeCsvCell(section),
        escapeCsvCell(index),
        escapeCsvCell(field),
        escapeCsvCell(value),
      ].join(","),
    );
  };

  for (const [section, value] of Object.entries(payload)) {
    if (value === null || value === undefined) {
      pushRow(section, 0, "value", "");
      continue;
    }

    if (Array.isArray(value)) {
      if (value.length === 0) {
        pushRow(section, 0, "items", "none");
        continue;
      }

      value.forEach((item, idx) => {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          for (const [field, fieldValue] of Object.entries(item as Record<string, unknown>)) {
            pushRow(section, idx + 1, field, fieldValue);
          }
        } else {
          pushRow(section, idx + 1, "value", item);
        }
      });
      continue;
    }

    if (typeof value === "object") {
      for (const [field, fieldValue] of Object.entries(value as Record<string, unknown>)) {
        pushRow(section, 0, field, fieldValue);
      }
      continue;
    }

    pushRow(section, 0, "value", value);
  }

  return `${rows.join("\n")}\n`;
}
