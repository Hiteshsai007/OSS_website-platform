import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { notificationRowSchema } from "@/lib/notification-schema";
import { isMissingPriorityColumn, notificationColumns, notificationColumnsWithPriority } from "@/lib/notifications/columns";
import { NotificationsLiveList } from "./notifications-live-list";

export const instant = false;

export default async function NotificationsPage() {
  const supabase = await requireVerifiedUser();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("Authenticated user session is required.");
  }

  const primaryResult = await supabase
    .from("notifications")
    .select(notificationColumnsWithPriority)
    .order("created_at", { ascending: false });

  // The app can be deployed before the additive DB migration. Do not mask
  // unrelated authorization or database errors when falling back.
  const { data, error } = isMissingPriorityColumn(primaryResult.error)
    ? await supabase.from("notifications").select(notificationColumns).order("created_at", { ascending: false })
    : primaryResult;

  if (error) {
    throw new Error(`Unable to load notifications: ${error.message}`);
  }

  const notifications = z.array(notificationRowSchema).parse(data ?? []);

  return (
    <PageShell
      title="Notifications"
      description="Updates about your membership, projects, and activity on the OSS Club platform."
    >
      <NotificationsLiveList
        initialNotifications={notifications}
        userId={user.id}
      />
    </PageShell>
  );
}
