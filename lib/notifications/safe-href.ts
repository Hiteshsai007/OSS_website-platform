import type { z } from "zod";
import type { notificationRowSchema } from "@/lib/notification-schema";

export type NotificationItem = z.infer<typeof notificationRowSchema>;

/**
 * Only allow relative internal application paths so untrusted or malformed
 * notification links can never redirect to external origins or javascript: URLs.
 */
export function getSafeInternalNotificationHref(
  href: string | null | undefined,
): string | null {
  if (
    !href ||
    !href.startsWith("/") ||
    href.startsWith("//") ||
    href.startsWith("/\\")
  ) {
    return null;
  }
  return href;
}

export function formatNotificationTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}
