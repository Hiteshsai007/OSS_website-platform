import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  notificationCategories,
  notificationCategoryLabels,
  notificationCategorySchema,
  notificationPreferenceRowSchema,
} from "@/lib/notification-schema";
import { z } from "zod";
import { updateNotificationPreferenceAction } from "./actions";

export const instant = false;

type SettingsPageProps = {
  searchParams: Promise<{ saved?: string }>;
};

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("The authenticated user could not be loaded.");
  }

  const { data, error } = await supabase
    .from("notification_preferences")
    .select("category, email_enabled, in_app_enabled")
    .eq("user_id", userData.user.id)
    .order("category");

  if (error) {
    throw new Error(`Unable to load notification preferences: ${error.message}`);
  }

  const preferences = z.array(notificationPreferenceRowSchema).parse(data ?? []);
  if (preferences.length !== notificationCategories.length) {
    throw new Error("Notification preferences are incomplete for this account.");
  }

  const { saved } = await searchParams;
  const savedCategory = notificationCategorySchema.safeParse(saved);
  const preferencesByCategory = new Map(preferences.map((preference) => [preference.category, preference]));

  return (
    <PageShell
      title="Notification settings"
      description="Choose which categories can send email or appear in your in-app notification center."
    >
      {savedCategory.success && (
        <p className="mt-6 rounded-md border border-[#2da44e]/40 bg-[#2da44e]/10 px-4 py-3 text-sm" role="status">
          {notificationCategoryLabels[savedCategory.data]} preferences saved.
        </p>
      )}
      <div className="mt-8 space-y-4">
        {notificationCategories.map((category) => {
          const preference = preferencesByCategory.get(category);
          if (!preference) {
            throw new Error(`Notification preference for ${category} is missing.`);
          }

          return (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5" key={category}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{notificationCategoryLabels[category]}</h2>
                  {category === "security" && (
                    <p className="mt-1 text-sm text-[var(--muted)]">Security notices are always delivered.</p>
                  )}
                </div>
                {category === "security" ? (
                  <p className="text-sm font-medium text-[#2da44e]">Email and in-app enabled</p>
                ) : (
                  <form action={updateNotificationPreferenceAction} className="flex flex-wrap items-center gap-4">
                    <input name="category" type="hidden" value={category} />
                    <label className="flex items-center gap-2 text-sm">
                      <input defaultChecked={preference.in_app_enabled} name="in_app_enabled" type="checkbox" />
                      In app
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input defaultChecked={preference.email_enabled} name="email_enabled" type="checkbox" />
                      Email
                    </label>
                    <button className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--background)]" type="submit">
                      Save
                    </button>
                  </form>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </PageShell>
  );
}
