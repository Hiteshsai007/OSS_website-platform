import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { z } from "zod";
import { certificateSchema } from "@/lib/certificate-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return new Response("Certificate not found.", { status: 404 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return new Response("Certificate downloads are not configured.", { status: 503 });
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError && userError.name !== "AuthSessionMissingError") {
    throw userError;
  }
  if (!userData.user) {
    return new Response("Sign in to download this certificate.", { status: 401 });
  }

  const { data, error } = await supabase
    .from("certificates")
    .select("id, certificate_number, event_id, registration_id, user_id, participant_name, event_title, event_starts_at, template_snapshot, status, issued_by, issued_at, revoked_by, revoked_at, revocation_reason")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load certificate for download: ${error.message}`);
  }
  if (!data) {
    return new Response("Certificate not found.", { status: 404 });
  }

  const certificate = certificateSchema.parse(data);
  if (certificate.status === "revoked") {
    return new Response("This certificate has been revoked.", { status: 410 });
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrl) {
    throw new Error("Certificate downloads require NEXT_PUBLIC_SITE_URL.");
  }

  const parsedSiteUrl = new URL(z.string().url().parse(siteUrl));
  if (
    parsedSiteUrl.pathname !== "/"
    || parsedSiteUrl.search
    || parsedSiteUrl.hash
    || (parsedSiteUrl.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(parsedSiteUrl.hostname))
  ) {
    throw new Error("NEXT_PUBLIC_SITE_URL must be an HTTPS origin (HTTP is allowed on localhost).");
  }

  const verificationUrl = new URL(`/certificates/${certificate.id}`, parsedSiteUrl.origin).toString();
  const qrCode = await QRCode.toBuffer(verificationUrl, {
    errorCorrectionLevel: "H",
    margin: 1,
    type: "png",
    width: 180,
  });
  const pdf = await renderCertificate(certificate, qrCode, verificationUrl);

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="${certificate.certificate_number}.pdf"`,
      "Content-Type": "application/pdf",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function renderCertificate(
  certificate: z.infer<typeof certificateSchema>,
  qrCode: Buffer,
  verificationUrl: string,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      layout: "landscape",
      margin: 48,
      size: "A4",
    });
    const chunks: Buffer[] = [];

    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);

    const accent = certificate.template_snapshot.accent_color;
    const pageWidth = document.page.width;
    const pageHeight = document.page.height;

    document.lineWidth(2).strokeColor(accent).roundedRect(28, 28, pageWidth - 56, pageHeight - 56, 16).stroke();
    document.fillColor(accent).font("Helvetica-Bold").fontSize(16)
      .text(certificate.template_snapshot.issuer_name, 70, 76, { align: "center" });
    document.fillColor("#1f2937").fontSize(32)
      .text(certificate.template_snapshot.title, 70, 132, { align: "center" });
    document.fillColor("#4b5563").font("Helvetica").fontSize(14)
      .text("This certificate is presented to", 70, 206, { align: "center" });
    document.fillColor("#111827").font("Helvetica-Bold").fontSize(29)
      .text(certificate.participant_name, 90, 240, { align: "center", width: pageWidth - 180 });
    document.fillColor("#4b5563").font("Helvetica").fontSize(14)
      .text(`For participation in ${certificate.event_title}`, 90, 294, {
        align: "center",
        width: pageWidth - 180,
      });
    document.fontSize(11)
      .text(`Event date: ${formatDate(certificate.event_starts_at)}`, 90, 330, {
        align: "center",
        width: pageWidth - 180,
      });

    if (certificate.template_snapshot.signatory_name) {
      document.moveTo(100, pageHeight - 112).lineTo(300, pageHeight - 112).strokeColor(accent).stroke();
      document.fillColor("#111827").font("Helvetica-Bold").fontSize(11)
        .text(certificate.template_snapshot.signatory_name, 100, pageHeight - 102, { width: 200 });
      if (certificate.template_snapshot.signatory_title) {
        document.fillColor("#4b5563").font("Helvetica").fontSize(9)
          .text(certificate.template_snapshot.signatory_title, 100, pageHeight - 84, { width: 200 });
      }
    }

    document.image(qrCode, pageWidth - 150, pageHeight - 154, { width: 88 });
    document.fillColor("#4b5563").font("Helvetica").fontSize(8)
      .text(`Certificate ${certificate.certificate_number}`, 70, pageHeight - 66);
    document.text(verificationUrl, pageWidth - 270, pageHeight - 52, {
      align: "right",
      width: 210,
    });
    document.end();
  });
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "long",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}
