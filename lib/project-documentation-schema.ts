import { z } from "zod";

export const projectDocumentStatuses = [
  "draft",
  "in_review",
  "changes_requested",
  "published",
] as const;

export const projectDocumentVisibilities = ["project", "members"] as const;

export const projectDocumentRowSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  body_markdown: z.string(),
  visibility: z.enum(projectDocumentVisibilities),
  status: z.enum(projectDocumentStatuses),
  created_by: z.string().uuid().nullable(),
  updated_by: z.string().uuid().nullable(),
  reviewed_by: z.string().uuid().nullable(),
  published_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const projectDocumentRevisionRowSchema = z.object({
  id: z.number().int(),
  document_id: z.string().uuid(),
  revision_number: z.number().int().positive(),
  actor_id: z.string().uuid().nullable(),
  action: z.enum([
    "created",
    "content_updated",
    "submitted_for_review",
    "published",
    "changes_requested",
  ]),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  body_markdown: z.string(),
  visibility: z.enum(projectDocumentVisibilities),
  status: z.enum(projectDocumentStatuses),
  changed_at: z.string(),
});

export const projectDocumentReviewRowSchema = z.object({
  id: z.number().int(),
  document_id: z.string().uuid(),
  reviewer_id: z.string().uuid().nullable(),
  decision: z.enum(["publish", "request_changes"]),
  review_note: z.string(),
  created_at: z.string(),
});

export const projectDocumentFormSchema = z.object({
  slug: z.string()
    .trim()
    .min(1, "Enter a document URL slug.")
    .max(80, "Document slugs must be 80 characters or fewer.")
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens."),
  title: z.string().trim().min(1, "Enter a document title.").max(160),
  summary: z.string().trim().max(500),
  body_markdown: z.string().trim().min(1, "Write the document content.").max(20000),
  visibility: z.enum(projectDocumentVisibilities),
});

export const projectDocumentReviewFormSchema = z.object({
  decision: z.enum(["publish", "request_changes"]),
  review_note: z.string().trim().max(2000),
}).superRefine((review, context) => {
  if (review.decision === "request_changes" && review.review_note.length === 0) {
    context.addIssue({
      code: "custom",
      message: "Explain what changes are needed before returning the document.",
      path: ["review_note"],
    });
  }
});

export type ProjectDocument = z.infer<typeof projectDocumentRowSchema>;
export type ProjectDocumentRevision = z.infer<typeof projectDocumentRevisionRowSchema>;
export type ProjectDocumentReview = z.infer<typeof projectDocumentReviewRowSchema>;
export type ProjectDocumentStatus = (typeof projectDocumentStatuses)[number];
export type ProjectDocumentVisibility = (typeof projectDocumentVisibilities)[number];
