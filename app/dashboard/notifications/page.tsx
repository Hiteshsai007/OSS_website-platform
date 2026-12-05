import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { notificationRowSchema } from "@/lib/notification-schema";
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

  const { data, error } = await supabase
    .from("notifications")
    .select("id, category, title, body, href, created_at, read_at")
    .order("created_at", { ascending: false });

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
