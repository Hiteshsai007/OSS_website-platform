import { z } from "zod";

export const announcementAudiences = [
  "public",
  "registered",
  "members",
  "alumni",
] as const;

export const announcementSensitivities = [
  "routine",
  "sensitive",
] as const;

export const announcementStatuses = [
  "draft",
  "pending_approval",
  "scheduled",
  "published",
  "archived",
] as const;

export const visibleAnnouncementSchema = z.object({
  announcement_id: z.string().uuid(),
  title: z.string(),
  summary: z.string(),
  body: z.string(),
  audience: z.enum(announcementAudiences),
  pinned: z.boolean(),
  published_at: z.string(),
  expires_at: z.string().nullable(),
});

export const adminAnnouncementSchema = z.object({
  announcement_id: z.string().uuid(),
  title: z.string(),
  summary: z.string(),
  body: z.string(),
  audience: z.enum(announcementAudiences),
  sensitivity: z.enum(announcementSensitivities),
  status: z.enum(announcementStatuses),
  pinned: z.boolean(),
  scheduled_at: z.string().nullable(),
  published_at: z.string().nullable(),
  expires_at: z.string().nullable(),
  created_by_name: z.string().nullable(),
  approved_by_name: z.string().nullable(),
  approved_at: z.string().nullable(),
  revision_count: z.number().int().nonnegative(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const announcementInputSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(160),
  summary: z.string().trim().min(10, "Summary must be at least 10 characters.").max(400),
  body: z.string().trim().min(10, "Body must be at least 10 characters.").max(8000),
  audience: z.enum(announcementAudiences),
  sensitivity: z.enum(announcementSensitivities),
  expires_at: z.string().trim().optional().transform((value) => (value ? value : null)),
});

export type VisibleAnnouncement = z.infer<typeof visibleAnnouncementSchema>;
export type AdminAnnouncement = z.infer<typeof adminAnnouncementSchema>;
