import Link from "next/link";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export const instant = false;

export default async function DashboardPrivacyPage() {
  await requireVerifiedUser();

  return (
    <PageShell
      title="Privacy"
      description="Review the visibility choices currently available for your OSS Club profile."
    >
      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <h2 className="text-lg font-semibold">Profile visibility controls</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          You can manage public profile visibility and choose whether your profile appears on the contributor leaderboard. Data export and account deletion are not yet available in the platform.
        </p>
        <Link className="mt-5 inline-flex rounded-md border border-[var(--border)] px-4 py-2.5 text-sm font-semibold hover:bg-[var(--background)]" href="/dashboard/profile">
          Review profile privacy
        </Link>
      </section>
    </PageShell>
  );
}
