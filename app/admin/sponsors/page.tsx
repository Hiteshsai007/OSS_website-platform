import Link from "next/link";
import { z } from "zod";
import {
  CreateSponsorForm,
  CreateSponsorTierForm,
  EditSponsorTierForm,
  SponsorAdminControls,
  SponsorTierApprovalControl,
} from "@/app/admin/sponsors/sponsor-forms";
import { requireSponsorManager } from "@/lib/auth/require-sponsor-manager";
import {
  adminSponsorSchema,
  adminSponsorTierSchema,
  sponsorCommunicationRowSchema,
  type SponsorCommunicationRow,
} from "@/lib/sponsor-schema";

export const instant = false;

export default async function AdminSponsorsPage() {
  const { supabase, canManage, canApprove } = await requireSponsorManager();

  const [tiersRes, sponsorsRes] = await Promise.all([
    supabase.rpc("list_admin_sponsor_tiers"),
    supabase.rpc("list_admin_sponsors"),
  ]);

  if (tiersRes.error) throw tiersRes.error;
  if (sponsorsRes.error) throw sponsorsRes.error;

  const tiersParsed = z.array(adminSponsorTierSchema).safeParse(tiersRes.data ?? []);
  const sponsorsParsed = z.array(adminSponsorSchema).safeParse(sponsorsRes.data ?? []);

  if (!tiersParsed.success || !sponsorsParsed.success) {
    throw new Error("Unexpected sponsor payload from database.");
  }

  const tiers = tiersParsed.data;
  const sponsors = await Promise.all(sponsorsParsed.data.map(async (sponsor) => {
    const communicationsRes = await supabase.rpc("list_sponsor_communications", {
      target_sponsor_id: sponsor.sponsor_id,
    });
    if (communicationsRes.error) throw communicationsRes.error;
    const parsedCommunications = z.array(sponsorCommunicationRowSchema).safeParse(communicationsRes.data ?? []);
    if (!parsedCommunications.success) throw new Error("Unexpected sponsor communication payload from database.");
    return { sponsor, communications: parsedCommunications.data as SponsorCommunicationRow[] };
  }));

  return (
    <main className="mx-auto max-w-6xl px-6 py-12 text-[var(--foreground)]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
            Admin
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Sponsors &amp; Partners
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">
            Manage configurable sponsorship tiers, private partner contacts,
            pipeline stages, renewals, and public directory approvals.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-elevated)]"
            href="/sponsors"
          >
            Public directory
          </Link>
          <Link
            className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-elevated)]"
            href="/admin"
          >
            Back to admin
          </Link>
        </div>
      </div>

      {canManage ? (
        <div className="mt-8 grid gap-8 lg:grid-cols-2">
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 className="text-lg font-semibold">Create sponsorship tier</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Only active, approved, non-custom tiers appear on the public
              sponsors page.
            </p>
            <CreateSponsorTierForm canApprove={canApprove} />
          </section>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 className="text-lg font-semibold">Add sponsor or partner</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Private contact details and internal notes are never exposed
              through public directory endpoints.
            </p>
            <CreateSponsorForm tiers={tiers} />
          </section>
        </div>
      ) : null}

      <section className="mt-10 space-y-4">
        <h2 className="text-lg font-semibold">
          Configured tiers ({tiers.length})
        </h2>
        {tiers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--muted)]">
            No sponsorship tiers configured yet.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tiers.map((tier) => (
              <div
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
                key={tier.tier_id}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold">{tier.name}</h3>
                  <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-xs">
                    {tier.is_approved ? "Approved" : "Draft"}
                  </span>
                </div>
                {tier.amount_label ? (
                  <p className="mt-1 font-mono text-xs text-[#56d364]">
                    {tier.amount_label}
                  </p>
                ) : null}
                {tier.description ? (
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    {tier.description}
                  </p>
                ) : null}
                {tier.benefits.length > 0 ? (
                  <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-[var(--muted)]">
                    {tier.benefits.map((benefit) => (
                      <li key={benefit}>{benefit}</li>
                    ))}
                  </ul>
                ) : null}
                {canManage ? (
                  <details className="mt-4 border-t border-[var(--border)] pt-4">
                    <summary className="cursor-pointer text-sm font-semibold text-[#56d364]">Edit tier</summary>
                    <EditSponsorTierForm canApprove={canApprove} tier={tier} />
                  </details>
                ) : null}
                <SponsorTierApprovalControl canApprove={canApprove} tier={tier} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-10 space-y-4">
        <h2 className="text-lg font-semibold">
          Sponsor pipeline ({sponsors.length})
        </h2>
        {sponsors.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--muted)]">
            No sponsors or inquiries in the pipeline yet.
          </div>
        ) : (
          <ul className="space-y-4">
            {sponsors.map(({ sponsor, communications }) => (
              <li
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
                key={sponsor.sponsor_id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 font-medium uppercase">
                        {sponsor.pipeline_status.replaceAll("_", " ")}
                      </span>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 text-[var(--muted)]">
                        {sponsor.sponsorship_status.replaceAll("_", " ")}
                      </span>
                      {sponsor.tier_name ? (
                        <span className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 text-[var(--muted)]">
                          {sponsor.tier_name}
                        </span>
                      ) : null}
                      {sponsor.is_approved_public ? (
                        <span className="rounded-full border border-[#56d364]/40 bg-[#56d364]/10 px-2.5 py-0.5 font-medium text-[#56d364]">
                          Publicly listed
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-3 text-xl font-semibold">
                      {sponsor.organization_name}
                    </h3>
                    {sponsor.public_description ? (
                      <p className="mt-1 text-sm text-[var(--muted)]">
                        {sponsor.public_description}
                      </p>
                    ) : null}
                  </div>
                  <div className="text-right text-xs text-[var(--muted)]">
                    <p>Communications: {sponsor.communication_count}</p>
                    {sponsor.renewal_on ? (
                      <p className="mt-1">Renewal: {sponsor.renewal_on}</p>
                    ) : null}
                    {sponsor.assigned_rep_name ? (
                      <p className="mt-1">Rep: {sponsor.assigned_rep_name}</p>
                    ) : null}
                  </div>
                </div>

                {(sponsor.private_contact_name ||
                  sponsor.private_contact_email ||
                  sponsor.private_contact_phone ||
                  sponsor.internal_notes) ? (
                  <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 text-xs text-[var(--muted)]">
                    <p className="font-semibold text-[var(--foreground)]">
                      Private contact &amp; internal notes
                    </p>
                    {sponsor.private_contact_name ? (
                      <p className="mt-1">Contact: {sponsor.private_contact_name}</p>
                    ) : null}
                    {sponsor.private_contact_email ? (
                      <p>Email: {sponsor.private_contact_email}</p>
                    ) : null}
                    {sponsor.private_contact_phone ? (
                      <p>Phone: {sponsor.private_contact_phone}</p>
                    ) : null}
                    {sponsor.internal_notes ? (
                      <p className="mt-1 whitespace-pre-wrap">
                        Notes: {sponsor.internal_notes}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <SponsorAdminControls
                  canApprove={canApprove}
                  canManage={canManage}
                  sponsor={sponsor}
                  communications={communications}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
