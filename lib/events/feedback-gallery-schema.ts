import { z } from "zod";

export const FEEDBACK_AUDIENCES = [
  "authenticated",
  "registered_only",
  "attendees_only",
] as const;

export type FeedbackAudience = (typeof FEEDBACK_AUDIENCES)[number];

export const FEEDBACK_QUESTION_TYPES = [
  "rating",
  "multiple_choice",
  "text",
] as const;

export type FeedbackQuestionType = (typeof FEEDBACK_QUESTION_TYPES)[number];

export const GALLERY_VISIBILITIES = [
  "public",
  "members",
  "organizers_only",
] as const;

export type GalleryVisibility = (typeof GALLERY_VISIBILITIES)[number];

export const PHOTO_CONSENT_STATUSES = [
  "pending",
  "verified",
  "withdrawn",
] as const;

export type PhotoConsentStatus = (typeof PHOTO_CONSENT_STATUSES)[number];

export const PHOTO_STATUSES = ["active", "archived", "removed"] as const;

export type PhotoStatus = (typeof PHOTO_STATUSES)[number];

export const PHOTO_REMOVAL_REQUEST_TYPES = [
  "consent_withdrawn",
  "archive_request",
  "removal_request",
] as const;

export type PhotoRemovalRequestType =
  (typeof PHOTO_REMOVAL_REQUEST_TYPES)[number];

export const PHOTO_REMOVAL_DECISIONS = [
  "approved_archived",
  "approved_removed",
  "rejected",
] as const;

export type PhotoRemovalDecision = (typeof PHOTO_REMOVAL_DECISIONS)[number];

export const ALLOWED_GALLERY_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

export type AllowedGalleryMimeType =
  (typeof ALLOWED_GALLERY_MIME_TYPES)[number];

export const MAX_GALLERY_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_BULK_UPLOAD_FILES = 20;

export const feedbackQuestionSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, "Question ID must be a lowercase slug."),
    label: z
      .string()
      .trim()
      .min(2, "Question label must be at least 2 characters.")
      .max(240, "Question label cannot exceed 240 characters."),
    type: z.enum(FEEDBACK_QUESTION_TYPES),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.type === "multiple_choice") {
      const uniqueOptions = new Set(q.options ?? []);
      if (!q.options || q.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Multiple choice questions require at least 2 options.",
        });
      } else if (uniqueOptions.size !== q.options.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Multiple choice options must be unique.",
        });
      }
    }
  });

export type FeedbackQuestion = z.infer<typeof feedbackQuestionSchema>;

export const upsertFeedbackFormSchema = z.object({
  eventId: z.string().uuid(),
  isOpen: z.boolean(),
  allowAnonymous: z.boolean(),
  audience: z.enum(FEEDBACK_AUDIENCES),
  promptIntro: z.string().trim().max(1000).default(""),
  questions: z
    .array(feedbackQuestionSchema)
    .max(20, "At most 20 custom questions are supported.")
    .refine(
      (questions) => new Set(questions.map((q) => q.id)).size === questions.length,
      "Question IDs must be unique.",
    ),
  closesAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const submitFeedbackSchema = z.object({
  eventId: z.string().uuid(),
  isAnonymous: z.boolean().default(false),
  overallRating: z.coerce
    .number()
    .int()
    .min(1, "Select an overall rating from 1 to 5.")
    .max(5, "Select an overall rating from 1 to 5."),
  answers: z
    .record(z.string(), z.union([z.string().max(2000), z.number().int().min(1).max(5)]))
    .default({}),
  writtenFeedback: z
    .string()
    .trim()
    .max(4000, "Written feedback cannot exceed 4,000 characters.")
    .default(""),
});

export const upsertGalleryAlbumSchema = z.object({
  albumId: z.string().uuid().nullable().optional(),
  eventId: z.string().uuid(),
  title: z
    .string()
    .trim()
    .min(1, "Album title is required.")
    .max(120, "Album title cannot exceed 120 characters."),
  description: z.string().trim().max(1000).default(""),
  visibility: z.enum(GALLERY_VISIBILITIES).default("public"),
  displayOrder: z.coerce.number().int().min(0).max(10000).default(0),
  isArchived: z.boolean().default(false),
});

export const updateGalleryPhotoSchema = z.object({
  photoId: z.string().uuid(),
  albumId: z.string().uuid(),
  caption: z.string().trim().max(500).default(""),
  altText: z
    .string()
    .trim()
    .min(3, "Accessible alt text must be at least 3 characters.")
    .max(300, "Alt text cannot exceed 300 characters."),
  photographerCredit: z.string().trim().max(120).default(""),
  displayOrder: z.coerce.number().int().min(0).max(10000).default(0),
  consentStatus: z.enum(PHOTO_CONSENT_STATUSES),
  consentNotes: z.string().trim().max(500).default(""),
  visibility: z.enum(GALLERY_VISIBILITIES),
  status: z.enum(PHOTO_STATUSES),
  removalReason: z.string().trim().max(500).nullable().optional(),
});

export const submitPhotoRemovalRequestSchema = z.object({
  photoId: z.string().uuid(),
  requestType: z.enum(PHOTO_REMOVAL_REQUEST_TYPES),
  reason: z
    .string()
    .trim()
    .min(5, "Please explain your request in at least 5 characters.")
    .max(1000, "Reason cannot exceed 1,000 characters."),
});

export const resolvePhotoRemovalRequestSchema = z.object({
  requestId: z.string().uuid(),
  decision: z.enum(PHOTO_REMOVAL_DECISIONS),
  resolutionNotes: z
    .string()
    .trim()
    .min(3, "Provide resolution notes of at least 3 characters.")
    .max(1000, "Resolution notes cannot exceed 1,000 characters."),
  restoreConsent: z.boolean().default(false),
});

/**
 * Inspect image file header magic bytes to confirm actual media format
 * instead of trusting client-supplied MIME types or file extensions.
 */
export function detectGalleryImageMimeType(
  bytes: Uint8Array,
): AllowedGalleryMimeType | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // AVIF: ....ftypavif or ....ftypavis
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    (bytes[11] === 0x66 || bytes[11] === 0x73)
  ) {
    return "image/avif";
  }

  return null;
}

export function mimeTypeToExtension(mimeType: AllowedGalleryMimeType): string {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/avif":
      return "avif";
  }
}

export function parseFeedbackQuestions(raw: unknown): FeedbackQuestion[] {
  if (!Array.isArray(raw)) return [];
  const parsed: FeedbackQuestion[] = [];
  for (const item of raw) {
    const result = feedbackQuestionSchema.safeParse(item);
    if (result.success) {
      parsed.push(result.data);
    }
  }
  return parsed;
}
