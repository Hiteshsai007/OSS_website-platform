import Link from "next/link";
import { z } from "zod";
import { ContactInquiryStatusForm } from "@/components/contact/contact-inquiry-status-form";
import { requireContactManager } from "@/lib/auth/require-contact-manager";
import { contactInquiryRowSchema } from "@/lib/contact-inquiry-schema";

export const instant = false;

function formatInquiryDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value)) + " IST";
}

export default async function ContactInquiryManagementPage() {
  const supabase = await requireContactManager();
  const { data, error } = await supabase.rpc("list_contact_inquiries");
  if (error) {
    throw new Error(`Unable to load contact inquiries: ${error.message}`);
  }

  const inquiries = z.array(contactInquiryRowSchema).parse(data ?? []);

  return (
    <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">Administration</Link>
      <h1 className="mt-3 text-3xl font-semibold">Contact inquiries</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
        Inquiry details are visible only to authorized contact managers. The inbox lists the latest 100 submissions.
      </p>

      {inquiries.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <h2 className="text-lg font-semibold">No inquiries received</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">New public contact form submissions will appear here.</p>
        </section>
      ) : (
        <ul className="mt-8 space-y-4">
          {inquiries.map((inquiry) => (
            <li className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6" key={inquiry.inquiry_id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{inquiry.subject}</p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {inquiry.name} · <a className="text-[#56d364] hover:underline" href={`mailto:${inquiry.email}`}>{inquiry.email}</a>
                  </p>
                </div>
                <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${inquiry.status === "open" ? "border-[#56d364]/40 text-[#56d364]" : "border-[var(--border)] text-[var(--muted)]"}`}>
                  {inquiry.status}
                </span>
              </div>
              <p className="mt-3 text-xs text-[var(--muted)]">
                Received <time dateTime={inquiry.created_at}>{formatInquiryDate(inquiry.created_at)}</time>
              </p>
              <p className="mt-4 whitespace-pre-wrap text-sm leading-6">{inquiry.message}</p>
              <ContactInquiryStatusForm inquiryId={inquiry.inquiry_id} status={inquiry.status} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
