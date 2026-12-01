import { z } from "zod";

export const sponsorPipelineStatuses = [
  "new",
  "under_review",
  "contacted",
  "negotiating",
  "accepted",
  "rejected",
  "closed",
] as const;

export const sponsorshipStatuses = [
  "prospective",
  "active",
  "renewal_due",
  "paused",
  "inactive",
] as const;

export const sponsorCommunicationTypes = [
  "inquiry",
  "email",
  "call",
  "meeting",
  "handover",
  "renewal",
  "note",
] as const;

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const sponsorTierFormSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().toLowerCase().regex(slugRegex, "Use lowercase letters, numbers, and hyphens."),
  description: z.string().trim().max(500).default(""),
  benefits: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  amountLabel: z.string().trim().max(60).default(""),
  displayOrder: z.coerce.number().int().min(0).max(9999).default(0),
  featured: z.boolean().default(false),
  isActive: z.boolean().default(true),
  isCustom: z.boolean().default(false),
  isApproved: z.boolean().optional(),
});

export const sponsorFormSchema = z.object({
  tierId: z.string().uuid().nullable(),
  organizationName: z.string().trim().min(2).max(120),
  slug: z.string().trim().toLowerCase().regex(slugRegex, "Use lowercase letters, numbers, and hyphens."),
  websiteUrl: z.string().trim().max(300).default(""),
  logoUrl: z.string().trim().max(300).default(""),
  publicDescription: z.string().trim().max(1000).default(""),
  approvedBenefits: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  privateContactName: z.string().trim().max(120).default(""),
  privateContactEmail: z.string().trim().max(160).default(""),
  privateContactPhone: z.string().trim().max(60).default(""),
  internalNotes: z.string().trim().max(2000).default(""),
});

export const sponsorPipelineSchema = z.object({
  pipelineStatus: z.enum(sponsorPipelineStatuses),
  sponsorshipStatus: z.enum(sponsorshipStatuses),
  renewalOn: z.string().trim().nullable().optional(),
  assignedRepId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(1000).default(""),
});

export const sponsorCommunicationSchema = z.object({
  entryType: z.enum(sponsorCommunicationTypes),
  summary: z.string().trim().min(3).max(2000),
  followUpOn: z.string().trim().nullable().optional(),
});

export const publicSponsorTierSchema = z.object({
  tier_id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  benefits: z.array(z.string()),
  amount_label: z.string(),
  display_order: z.number().int(),
  featured: z.boolean(),
});

export const publicSponsorSchema = z.object({
  sponsor_id: z.string().uuid(),
  organization_name: z.string(),
  slug: z.string(),
  tier_name: z.string().nullable(),
  tier_slug: z.string().nullable(),
  website_url: z.string(),
  logo_url: z.string(),
  public_description: z.string(),
  approved_benefits: z.array(z.string()),
});

export const adminSponsorTierSchema = z.object({
  tier_id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  benefits: z.array(z.string()),
  amount_label: z.string(),
  display_order: z.number().int(),
  featured: z.boolean(),
  is_active: z.boolean(),
  is_approved: z.boolean(),
  is_custom: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const adminSponsorSchema = z.object({
  sponsor_id: z.string().uuid(),
  tier_id: z.string().uuid().nullable(),
  tier_name: z.string().nullable(),
  organization_name: z.string(),
  slug: z.string(),
  website_url: z.string(),
  logo_url: z.string(),
  public_description: z.string(),
  approved_benefits: z.array(z.string()),
  pipeline_status: z.enum(sponsorPipelineStatuses),
  sponsorship_status: z.enum(sponsorshipStatuses),
  renewal_on: z.string().nullable(),
  assigned_rep_id: z.string().uuid().nullable(),
  assigned_rep_name: z.string().nullable(),
  is_approved_public: z.boolean(),
  approved_at: z.string().nullable(),
  private_contact_name: z.string(),
  private_contact_email: z.string(),
  private_contact_phone: z.string(),
  internal_notes: z.string(),
  communication_count: z.number().int().nonnegative(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const sponsorCommunicationRowSchema = z.object({
  communication_id: z.string().uuid(),
  entry_type: z.enum(sponsorCommunicationTypes),
  summary: z.string(),
  follow_up_on: z.string().nullable(),
  author_name: z.string().nullable(),
  created_at: z.string(),
});

export type PublicSponsorTier = z.infer<typeof publicSponsorTierSchema>;
export type PublicSponsor = z.infer<typeof publicSponsorSchema>;
export type AdminSponsorTier = z.infer<typeof adminSponsorTierSchema>;
export type AdminSponsor = z.infer<typeof adminSponsorSchema>;
export type SponsorCommunicationRow = z.infer<typeof sponsorCommunicationRowSchema>;

export function parseBenefitsLines(raw: FormDataEntryValue | null): string[] {
  if (typeof raw !== "string") return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
