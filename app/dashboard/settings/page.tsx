import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  notificationCategories,
  notificationCategoryLabels,
  notificationCategorySchema,
  notificationPreferenceRowSchema,
} from "@/lib/notification-schema";
import { z } from "zod";
import { updateNotificationPreferenceAction, updateOutreachConsentAction } from "./actions";

export const instant = false;

type SettingsPageProps = {
  searchParams: Promise<{ saved?: string; outreach?: string }>;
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

  const outreachResult = await supabase.from("notification_outreach_consent")
    .select("public_events, public_announcements, membership_opportunities")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (outreachResult.error) {
    throw new Error(`Unable to load outreach preferences: ${outreachResult.error.message}`);
  }
  const outreach = z.object({
    public_events: z.boolean(), public_announcements: z.boolean(), membership_opportunities: z.boolean(),
  }).nullable().parse(outreachResult.data);
  const { saved, outreach: outreachSaved } = await searchParams;
  const savedCategory = notificationCategorySchema.safeParse(saved);
  const preferencesByCategory = new Map(
    preferences.map((preference) => [preference.category, preference]),
  );

  return (
    <DashboardShell
      crumbLabel="Notifications"
      description="Choose which categories deliver emails or appear in your in-app notification inbox."
      title="Notification preferences"
    >
      {savedCategory.success ? (
        <Alert variant="success">
          {notificationCategoryLabels[savedCategory.data]} preferences saved.
        </Alert>
      ) : null}

      {outreachSaved === "saved" && <Alert variant="success">Optional outreach preferences saved.</Alert>}
      <section aria-labelledby="outreach-heading" className="mb-6 rounded border border-border bg-surface p-4">
        <h2 className="font-semibold" id="outreach-heading">Optional outreach</h2>
        <p className="mt-2 text-sm text-muted">Choose which optional opportunities you want to receive when these notifications become available. They are off until you opt in; category delivery settings also apply.</p>
        <form action={updateOutreachConsentAction} className="mt-4 space-y-3">
          <label className="flex items-center gap-2 text-sm"><input defaultChecked={outreach?.public_events ?? false} name="public_events" type="checkbox" /> Public events</label>
          <label className="flex items-center gap-2 text-sm"><input defaultChecked={outreach?.public_announcements ?? false} name="public_announcements" type="checkbox" /> Public announcements</label>
          <label className="flex items-center gap-2 text-sm"><input defaultChecked={outreach?.membership_opportunities ?? false} name="membership_opportunities" type="checkbox" /> Membership opportunities</label>
          <button className="rounded border border-border bg-background px-3 py-1.5 text-sm font-semibold hover:bg-surface-elevated" type="submit">Save outreach preferences</button>
        </form>
      </section>

      <section className="overflow-hidden rounded border border-border bg-surface">
        <div className="border-b border-border bg-surface-elevated px-4 py-2">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Delivery Rules by Category
          </h2>
        </div>

        <div className="divide-y divide-border">
          {notificationCategories.map((category) => {
            const preference = preferencesByCategory.get(category);
            if (!preference) {
              throw new Error(`Notification preference for ${category} is missing.`);
            }

            return (
              <div
                className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-background/40"
                key={category}
              >
                <div>
                  <p className="font-medium text-foreground">
                    {notificationCategoryLabels[category]}
                  </p>
                  {category === "security" ? (
                    <p className="mt-0.5 text-xs text-muted">
                      Security notices are always enabled for account safety.
                    </p>
                  ) : null}
                </div>

                {category === "security" ? (
                  <StatusBadge tone="accent">In-app required; email delivery is best effort</StatusBadge>
                ) : (
                  <form
                    action={updateNotificationPreferenceAction}
                    className="flex flex-wrap items-center gap-4"
                  >
                    <input name="category" type="hidden" value={category} />
                    <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        className="size-4 accent-accent"
                        defaultChecked={preference.in_app_enabled}
                        name="in_app_enabled"
                        type="checkbox"
                      />
                      In-app
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        className="size-4 accent-accent"
                        defaultChecked={preference.email_enabled}
                        name="email_enabled"
                        type="checkbox"
                      />
                      Email
                    </label>
                    <button
                      className="rounded border border-border bg-background px-3 py-1.5 font-mono text-xs font-semibold text-foreground hover:border-control-border hover:bg-surface-elevated"
                      type="submit"
                    >
                      Save
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </DashboardShell>
  );
}
