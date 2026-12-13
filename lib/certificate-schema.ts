import { z } from "zod";
import { CORE_TEAM_ROSTER, type CoreTeamRole } from "@/lib/core-team-roster";

export const OFFICIAL_CERTIFICATE_ISSUER = "Open Source Software Club, SVIT";
export const OFFICIAL_CERTIFICATE_SUBTITLE =
  "Sai Vidya Institute of Technology · Bengaluru";
export const OFFICIAL_CERTIFICATE_ACCENT_COLOR = "#2da44e";

export interface ApprovedCertificateSignatory {
  id: string;
  name: string;
  role: CoreTeamRole;
  title: string;
}

export const APPROVED_CERTIFICATE_SIGNATORIES: readonly ApprovedCertificateSignatory[] =
  CORE_TEAM_ROSTER.filter(
    (entry): entry is typeof entry & { name: string } =>
      typeof entry.name === "string" && entry.name.trim().length > 0,
  ).map((entry) => ({
    id: entry.id,
    name: entry.name,
    role: entry.role,
    title: `${entry.role}, Open Source Software Club`,
  }));

export const DEFAULT_CERTIFICATE_SIGNATORY: ApprovedCertificateSignatory =
  APPROVED_CERTIFICATE_SIGNATORIES.find((entry) => entry.role === "President") ??
  APPROVED_CERTIFICATE_SIGNATORIES[0] ?? {
    id: "club-president",
    name: "B V HITESH SAI",
    role: "President",
    title: "President, Open Source Software Club",
  };

export const certificateEligibilityConditions = [
  "attendance",
  "registration_approval",
  "feedback_submission",
  "participation_duration",
  "assessment_completion",
] as const;

const certificateColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const certificateEligibilityArraySchema = z
  .array(z.enum(certificateEligibilityConditions))
  .min(1)
  .max(5)
  .refine((conditions) => new Set(conditions).size === conditions.length);

export const certificateEligibilityParametersSchema = z
  .object({
    min_attended_minutes: z.number().int().min(0).max(10080).optional(),
  })
  .strict()
  .default({});

const storedCertificateTemplateFields = {
  title: z.string().trim().min(1).max(120),
  issuer_name: z.string().trim().min(1).max(120),
  signatory_name: z.string().trim().max(120),
  signatory_title: z.string().trim().max(120),
  accent_color: certificateColor,
  eligibility_conditions: certificateEligibilityArraySchema,
  eligibility_parameters: certificateEligibilityParametersSchema,
};

export const certificateTemplateInputSchema = z.object({
  ...storedCertificateTemplateFields,
  signatory_name: z
    .string()
    .trim()
    .min(1, "Enter an authorized signatory name before saving the certificate template.")
    .max(120),
  signatory_title: z
    .string()
    .trim()
    .min(1, "Enter the authorized signatory title before saving the certificate template.")
    .max(120),
});

export const certificateTemplateSchema = z.object({
  ...storedCertificateTemplateFields,
  id: z.string().uuid(),
  event_id: z.string().uuid(),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});

export const certificateTemplateSnapshotSchema = z.object(
  storedCertificateTemplateFields,
);

export const certificateEligibilityCheckSchema = z.object({
  condition_code: z.string(),
  satisfied: z.boolean(),
  message: z.string(),
});

export function hasApprovedSignatoryDetails(
  template:
    | Pick<z.infer<typeof certificateTemplateSnapshotSchema>, "signatory_name" | "signatory_title">
    | null
    | undefined,
): boolean {
  if (!template) return false;
  return (
    template.signatory_name.trim().length > 0 &&
    template.signatory_title.trim().length > 0
  );
}

export const certificateSchema = z.object({
  id: z.string().uuid(),
  certificate_number: z.string().regex(/^OSS-\d{4}-[A-F0-9]{32}$/),
  event_id: z.string().uuid(),
  registration_id: z.string().uuid(),
  user_id: z.string().uuid(),
  participant_name: z.string(),
  event_title: z.string(),
  event_starts_at: z.string().datetime({ offset: true }),
  template_snapshot: certificateTemplateSnapshotSchema,
  status: z.enum(["issued", "revoked"]),
  issued_by: z.string().uuid().nullable(),
  issued_at: z.string().datetime({ offset: true }),
  revoked_by: z.string().uuid().nullable(),
  revoked_at: z.string().datetime({ offset: true }).nullable(),
  revocation_reason: z.string().nullable(),
});

export const certificateHistorySchema = z.object({
  id: z.union([z.number().int(), z.string().regex(/^\d+$/)]),
  certificate_id: z.string().uuid(),
  event_id: z.string().uuid(),
  action: z.enum(["issued", "revoked"]),
  actor_id: z.string().uuid().nullable(),
  reason: z.string().nullable(),
  created_at: z.string().datetime({ offset: true }),
});

export const certificateVerificationSchema = z.object({
  certificate_number: z.string().regex(/^OSS-\d{4}-[A-F0-9]{32}$/),
  participant_name: z.string(),
  event_title: z.string(),
  event_starts_at: z.string().datetime({ offset: true }),
  issued_at: z.string().datetime({ offset: true }),
  revoked_at: z.string().datetime({ offset: true }).nullable(),
  status: z.enum(["issued", "revoked"]),
});

export type CertificateTemplate = z.infer<typeof certificateTemplateSchema>;
export type CertificateTemplateInput = z.infer<typeof certificateTemplateInputSchema>;
export type Certificate = z.infer<typeof certificateSchema>;
export type CertificateHistoryEntry = z.infer<typeof certificateHistorySchema>;
