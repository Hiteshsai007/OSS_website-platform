import type { Metadata } from "next";
import { HelpCircle } from "lucide-react";
import { z } from "zod";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { publicFaqSchema } from "@/lib/faq-schema";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

export const metadata: Metadata = {
  title: "Frequently asked questions",
  description: "Answers to common questions about the Open Source Software Club.",
};

export const instant = false;

export default async function FaqPage() {
  let setupIssue: PublicSetupIssue | null = null;
  const recordSetupIssue = (issue: PublicSetupIssue) => {
    setupIssue ??= issue;
  };

  const faqs = await runPublicSupabaseQuery({
    fallback: [],
    operation: "FAQ list",
    onSetupIssue: recordSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc("list_public_faqs");
      throwSupabaseQueryError("load published FAQs", error);
      return z.array(publicFaqSchema).parse(data ?? []);
    },
  });

  return (
    <PageShell
      description="Quick answers to the questions we hear most often about joining, contributing, and working in the open."
      eyebrow="Help"
      title="Frequently asked questions"
    >
      <div className="mt-8">
        <DevSetupBanner issue={setupIssue} />
      </div>

      {faqs.length === 0 ? (
        <EmptyState
          actionHref="/contact"
          actionLabel="Ask us a question"
          className="mt-8"
          description="Published questions and answers will appear here. In the meantime, reach out and we will help."
          icon={HelpCircle}
          title="No FAQs published yet"
        />
      ) : (
        <dl className="mt-8 space-y-4">
          {faqs.map((faq) => (
            <Card className="p-5 sm:p-6" key={faq.question}>
              <dt className="text-base font-semibold tracking-tight text-foreground">
                {faq.question}
              </dt>
              <dd className="mt-2 whitespace-pre-line text-sm leading-6 text-muted">
                {faq.answer}
              </dd>
            </Card>
          ))}
        </dl>
      )}
    </PageShell>
  );
}
