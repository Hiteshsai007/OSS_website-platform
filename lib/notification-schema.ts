import { z } from "zod";

export const notificationCategories = [
  "security",
  "membership",
  "projects",
  "contributions",
  "github",
  "events",
  "attendance",
  "certificates",
  "community",
  "recruitment",
  "announcements",
  "sponsors",
  "permissions",
] as const;

export const notificationCategorySchema = z.enum(notificationCategories);
export type NotificationCategory = z.infer<typeof notificationCategorySchema>;

export const notificationCategoryLabels: Record<NotificationCategory, string> = {
  security: "Security",
  membership: "Membership",
  projects: "Projects",
  contributions: "Contributions",
  github: "GitHub activity",
  events: "Events",
  attendance: "Attendance",
  certificates: "Certificates",
  community: "Community",
  recruitment: "Recruitment",
  announcements: "Announcements",
  sponsors: "Sponsors",
  permissions: "Account permissions",
};

export const notificationPriorities = ["critical", "important", "informational"] as const;
export const notificationPrioritySchema = z.enum(notificationPriorities);
export type NotificationPriority = z.infer<typeof notificationPrioritySchema>;
export const notificationPriorityLabels: Record<NotificationPriority, string> = {
  critical: "Critical",
  important: "Important",
  informational: "Informational",
};

export const notificationRowSchema = z.object({
  id: z.string().uuid(),
  category: notificationCategorySchema,
  // Older databases and unaudited legacy producers have no classification.
  priority: notificationPrioritySchema.nullable().optional(),
  title: z.string().min(1),
  body: z.string(),
  href: z.string().nullable(),
  created_at: z.string().min(1),
  read_at: z.string().nullable(),
});

export const notificationPreferenceRowSchema = z.object({
  category: notificationCategorySchema,
  email_enabled: z.boolean(),
  in_app_enabled: z.boolean(),
});
