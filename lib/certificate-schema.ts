import { z } from "zod";

export const certificateEligibilityConditions = [
  "attendance",
  "registration_approval",
] as const;

const certificateColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const certificateTemplateInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  issuer_name: z.string().trim().min(1).max(120),
  signatory_name: z.string().trim().max(120),
  signatory_title: z.string().trim().max(120),
  accent_color: certificateColor,
  eligibility_conditions: z
    .array(z.enum(certificateEligibilityConditions))
    .min(1)
    .max(2)
    .refine((conditions) => new Set(conditions).size === conditions.length),
});

export const certificateTemplateSchema = certificateTemplateInputSchema.extend({
  id: z.string().uuid(),
  event_id: z.string().uuid(),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});

export const certificateTemplateSnapshotSchema = certificateTemplateInputSchema;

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
