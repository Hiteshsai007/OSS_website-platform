import Link from "next/link";
import { z } from "zod";
import { ContentManager } from "@/app/admin/content/content-forms";
import { requireHomepageManager } from "@/lib/auth/require-homepage-manager";
import { adminFaqSchema } from "@/lib/faq-schema";
import { adminSocialLinkSchema } from "@/lib/social-link-schema";

export const instant = false;

export default async function AdminContentPage() {
  const supabase = await requireHomepageManager();

  const [{ data: faqRows, error: faqError }, { data: linkRows, error: linkError }] =
    await Promise.all([
      supabase.rpc("list_admin_faqs"),
      supabase.rpc("list_admin_social_links"),
    ]);
  if (faqError) {
    throw new Error(`Unable to load FAQs: ${faqError.message}`);
  }
  if (linkError) {
    throw new Error(`Unable to load social links: ${linkError.message}`);
  }

  const faqs = z.array(adminFaqSchema).parse(faqRows ?? []);
  const socialLinks = z.array(adminSocialLinkSchema).parse(linkRows ?? []);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <header className="border-b border-[var(--border)] pb-8">
        <h1 className="text-3xl font-semibold">FAQs &amp; social links</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Manage the public FAQ content and the approved club social links shown in the site
          footer. Changes are audited and follow the same content workflow as the homepage CMS.
        </p>
        <Link className="mt-4 inline-block text-sm text-[var(--accent)] hover:underline" href="/admin">
          Back to administration
        </Link>
      </header>
      <div className="mt-8">
        <ContentManager faqs={faqs} socialLinks={socialLinks} />
      </div>
    </main>
  );
}
