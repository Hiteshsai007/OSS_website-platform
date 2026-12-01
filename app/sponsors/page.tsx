import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ExternalLink, Handshake, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import {
  publicSponsorSchema,
  publicSponsorTierSchema,
} from "@/lib/sponsor-schema";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

export const metadata: Metadata = {
  title: "Sponsors and partners",
  description: "Organizations and partners supporting the OSS Club.",
};

export const instant = false;

export default async function SponsorsPage() {
  let setupIssue: PublicSetupIssue | null = null;
  const recordSetupIssue = (issue: PublicSetupIssue) => {
    setupIssue ??= issue;
  };

  const [tiers, sponsors] = await Promise.all([
    runPublicSupabaseQuery(
      {
        fallback: [],
        operation: "Sponsor directory",
        onSetupIssue: recordSetupIssue,
        run: async (supabase) => {
          const { data, error } = await supabase.rpc("list_public_sponsor_tiers");
          throwSupabaseQueryError("load public sponsor tiers", error);
          return z.array(publicSponsorTierSchema).parse(data ?? []);
        },
      },
    ),
    runPublicSupabaseQuery(
      {
        fallback: [],
        operation: "Sponsor directory",
        onSetupIssue: recordSetupIssue,
        run: async (supabase) => {
          const { data, error } = await supabase.rpc("list_public_sponsors");
          throwSupabaseQueryError("load public sponsors", error);
          return z.array(publicSponsorSchema).parse(data ?? []);
        },
      },
    ),
  ]);

  return (
    <PageShell
      title="Sponsors and partners"
      description="A place to recognize the organizations that support open-source learning and collaboration."
    >
      <div className="mt-10 space-y-10">
        <DevSetupBanner issue={setupIssue} />

        {sponsors.length > 0 ? (
          <section aria-labelledby="approved-sponsors-heading" className="space-y-4">
            <h2 className="text-xl font-semibold" id="approved-sponsors-heading">
              Confirmed sponsors and partners
            </h2>
            <ul className="grid gap-4 md:grid-cols-2">
              {sponsors.map((sponsor) => (
                <li
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
                  key={sponsor.sponsor_id}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      {sponsor.logo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          alt={`${sponsor.organization_name} logo`}
                          className="mb-3 h-12 max-w-40 object-contain object-left"
                          src={sponsor.logo_url}
                        />
                      ) : null}
                      {sponsor.tier_name ? (
                        <p className="font-mono text-xs text-[#56d364]">
                          {sponsor.tier_name}
                        </p>
                      ) : null}
                      <h3 className="mt-1 text-lg font-semibold">
                        {sponsor.organization_name}
                      </h3>
                    </div>
                    {sponsor.website_url ? (
                      <a
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#56d364] hover:underline"
                        href={sponsor.website_url}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        Visit <ExternalLink aria-hidden="true" className="size-3.5" />
                      </a>
                    ) : null}
                  </div>
                  {sponsor.public_description ? (
                    <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                      {sponsor.public_description}
                    </p>
                  ) : null}
                  {sponsor.approved_benefits.length > 0 ? (
                    <ul className="mt-4 flex flex-wrap gap-2 text-xs text-[var(--muted)]">
                      {sponsor.approved_benefits.map((benefit) => (
                        <li
                          className="rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5"
                          key={benefit}
                        >
                          {benefit}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center sm:px-10">
            <div className="mx-auto grid size-12 place-items-center rounded-full border border-[#56d364]/30 bg-[#56d364]/10 text-[#56d364]">
              <Handshake aria-hidden="true" className="size-5" />
            </div>
            <h2 className="mt-4 text-xl font-semibold">No partners announced yet</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">
              This page will feature confirmed sponsors and partners with approved
              descriptions and links. We do not publish unverified affiliations.
            </p>
            <Link
              className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#56d364] hover:underline"
              href="/contact"
            >
              Contact the club <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </section>
        )}

        {tiers.length > 0 ? (
          <section aria-labelledby="sponsor-tiers-heading" className="space-y-4">
            <h2 className="text-xl font-semibold" id="sponsor-tiers-heading">
              Sponsorship tiers
            </h2>
            <div className="grid gap-4 md:grid-cols-3">
              {tiers.map((tier) => (
                <div
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
                  key={tier.tier_id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold">{tier.name}</h3>
                    {tier.featured ? (
                      <span className="rounded-full border border-[#56d364]/40 bg-[#56d364]/10 px-2.5 py-0.5 text-xs font-medium text-[#56d364]">
                        Featured
                      </span>
                    ) : null}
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
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <aside className="flex gap-4 rounded-xl border border-[var(--border)] p-5">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#56d364]" />
          <p className="text-sm leading-6 text-[var(--muted)]">
            Sponsor information is published only after it has been approved for
            public display. Private contact and partnership details are not shown
            here.
          </p>
        </aside>
      </div>
    </PageShell>
  );
}
