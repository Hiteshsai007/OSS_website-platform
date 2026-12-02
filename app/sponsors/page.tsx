import type { Metadata } from "next";
import { ExternalLink, Handshake, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/section-header";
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
    runPublicSupabaseQuery({
      fallback: [],
      operation: "Sponsor directory",
      onSetupIssue: recordSetupIssue,
      run: async (supabase) => {
        const { data, error } = await supabase.rpc("list_public_sponsor_tiers");
        throwSupabaseQueryError("load public sponsor tiers", error);
        return z.array(publicSponsorTierSchema).parse(data ?? []);
      },
    }),
    runPublicSupabaseQuery({
      fallback: [],
      operation: "Sponsor directory",
      onSetupIssue: recordSetupIssue,
      run: async (supabase) => {
        const { data, error } = await supabase.rpc("list_public_sponsors");
        throwSupabaseQueryError("load public sponsors", error);
        return z.array(publicSponsorSchema).parse(data ?? []);
      },
    }),
  ]);

  return (
    <PageShell
      description="A place to recognize the organizations that support open-source learning and collaboration."
      eyebrow="Partnerships"
      title="Sponsors and partners"
    >
      <div className="mt-10 space-y-10">
        <DevSetupBanner issue={setupIssue} />

        {sponsors.length > 0 ? (
          <section aria-labelledby="approved-sponsors-heading" className="space-y-5">
            <SectionHeader
              eyebrow="Directory"
              id="approved-sponsors-heading"
              title="Confirmed sponsors and partners"
            />
            <ul className="grid gap-4 md:grid-cols-2">
              {sponsors.map((sponsor) => (
                <li key={sponsor.sponsor_id}>
                  <Card className="h-full">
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
                          <p className="font-mono text-xs font-medium text-accent-fg">
                            {sponsor.tier_name}
                          </p>
                        ) : null}
                        <h3 className="mt-1 text-lg font-semibold">{sponsor.organization_name}</h3>
                      </div>
                      {sponsor.website_url ? (
                        <a
                          className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-accent-fg hover:underline"
                          href={sponsor.website_url}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          Visit <ExternalLink aria-hidden="true" className="size-3.5" />
                        </a>
                      ) : null}
                    </div>
                    {sponsor.public_description ? (
                      <p className="mt-3 text-sm leading-6 text-muted">
                        {sponsor.public_description}
                      </p>
                    ) : null}
                    {sponsor.approved_benefits.length > 0 ? (
                      <ul className="mt-4 flex flex-wrap gap-2">
                        {sponsor.approved_benefits.map((benefit) => (
                          <li key={benefit}>
                            <Badge>{benefit}</Badge>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <EmptyState
            actionHref="/contact"
            actionLabel="Contact the club"
            description="This page will feature confirmed sponsors and partners with approved descriptions and links. We do not publish unverified affiliations."
            icon={Handshake}
            title="No partners announced yet"
          />
        )}

        {tiers.length > 0 ? (
          <section aria-labelledby="sponsor-tiers-heading" className="space-y-5">
            <SectionHeader
              eyebrow="Support"
              id="sponsor-tiers-heading"
              title="Sponsorship tiers"
            />
            <div className="grid gap-4 md:grid-cols-3">
              {tiers.map((tier) => (
                <Card key={tier.tier_id}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold">{tier.name}</h3>
                    {tier.featured ? <Badge tone="accent">Featured</Badge> : null}
                  </div>
                  {tier.amount_label ? (
                    <p className="mt-1 font-mono text-xs text-accent-fg">{tier.amount_label}</p>
                  ) : null}
                  {tier.description ? (
                    <p className="mt-2 text-sm text-muted">{tier.description}</p>
                  ) : null}
                  {tier.benefits.length > 0 ? (
                    <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">
                      {tier.benefits.map((benefit) => (
                        <li key={benefit}>{benefit}</li>
                      ))}
                    </ul>
                  ) : null}
                </Card>
              ))}
            </div>
          </section>
        ) : null}

        <aside className="flex gap-4 rounded-xl border border-border bg-surface p-5">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-fg" />
          <p className="text-sm leading-6 text-muted">
            Sponsor information is published only after it has been approved for public display. Private contact and partnership details are not shown here.
          </p>
        </aside>
      </div>
    </PageShell>
  );
}
