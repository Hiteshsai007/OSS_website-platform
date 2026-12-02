import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { certificateVerificationSchema } from "@/lib/certificate-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEventDate } from "@/lib/event-schema";

export const instant = false;

export const metadata: Metadata = {
  title: "Certificate verification",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CertificateVerificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Certificate verification requires Supabase server configuration.");
  }

  const { data, error } = await supabase.rpc("verify_event_certificate", {
    target_certificate_id: id,
  });
  if (error) {
    throw new Error(`Unable to verify certificate: ${error.message}`);
  }

  const certificate = z.array(certificateVerificationSchema).parse(data ?? [])[0];
  if (!certificate) notFound();

  const revoked = certificate.status === "revoked";

  return (
    <PageShell
      description="Verify the issuance status and event details for this certificate."
      eyebrow="Verification"
      title="Certificate verification"
    >
      <Card className="mt-8 sm:p-8">
        <section aria-labelledby="certificate-status-heading">
          <StatusBadge tone={revoked ? "danger" : "success"}>
            {revoked ? "Revoked certificate" : "Valid certificate"}
          </StatusBadge>
          <h2 className="mt-3 text-2xl font-semibold" id="certificate-status-heading">
            {certificate.participant_name}
          </h2>
          <p className="mt-2 text-muted">{certificate.event_title}</p>
          <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
            <div className="rounded-md border border-border bg-background p-3.5">
              <dt className="text-xs text-muted">Certificate number</dt>
              <dd className="mt-1 break-all font-mono font-medium">{certificate.certificate_number}</dd>
            </div>
            <div className="rounded-md border border-border bg-background p-3.5">
              <dt className="text-xs text-muted">Event date</dt>
              <dd className="mt-1">{formatEventDate(certificate.event_starts_at)}</dd>
            </div>
            <div className="rounded-md border border-border bg-background p-3.5">
              <dt className="text-xs text-muted">Issued</dt>
              <dd className="mt-1">{formatEventDate(certificate.issued_at)}</dd>
            </div>
            <div className="rounded-md border border-border bg-background p-3.5">
              <dt className="text-xs text-muted">Status</dt>
              <dd className="mt-1 capitalize">
                {certificate.status}
                {certificate.revoked_at && ` · ${formatEventDate(certificate.revoked_at)}`}
              </dd>
            </div>
          </dl>
        </section>
      </Card>
    </PageShell>
  );
}
