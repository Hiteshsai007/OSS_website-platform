import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { z } from "zod";
import {
  OFFICIAL_CERTIFICATE_SUBTITLE,
  certificateSchema,
} from "@/lib/certificate-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type RouteContext = {
  params: Promise<{ id: string }>;
};

let cachedBrandLogoDataUrl: string | null | undefined;

function loadApprovedBrandLogoDataUrl(): string | null {
  if (cachedBrandLogoDataUrl !== undefined) {
    return cachedBrandLogoDataUrl;
  }
  try {
    const logoPath = path.join(process.cwd(), "public", "assets", "brand", "logo.png");
    cachedBrandLogoDataUrl = fs.existsSync(logoPath)
      ? `data:image/png;base64,${fs.readFileSync(logoPath).toString("base64")}`
      : null;
  } catch {
    cachedBrandLogoDataUrl = null;
  }
  return cachedBrandLogoDataUrl;
}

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
  const qrCodeDataUrl = await QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: "H",
    margin: 1,
    type: "image/png",
    width: 180,
  });
  const pdf = await renderCertificate(
    certificate,
    qrCodeDataUrl,
    verificationUrl,
    loadApprovedBrandLogoDataUrl(),
  );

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
  qrCodeDataUrl: string,
  verificationUrl: string,
  brandLogoDataUrl: string | null,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      layout: "landscape",
      margin: 24,
      size: "A4",
    });
    const chunks: Buffer[] = [];

    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);

    const accent = certificate.template_snapshot.accent_color;
    const pageWidth = document.page.width;
    const pageHeight = document.page.height;
    const contentWidth = pageWidth - 160;

    // Approved dual-border certificate frame (A4 Landscape: 841.89 x 595.28 pt)
    document
      .lineWidth(2.2)
      .strokeColor(accent)
      .roundedRect(26, 26, pageWidth - 52, pageHeight - 52, 14)
      .stroke();
    document
      .lineWidth(0.75)
      .strokeColor("#d1d5db")
      .roundedRect(36, 36, pageWidth - 72, pageHeight - 72, 10)
      .stroke();

    // Brand emblem + institutional lockup
    let headerTopY = 58;
    if (brandLogoDataUrl) {
      document.image(brandLogoDataUrl, (pageWidth - 46) / 2, 50, {
        fit: [46, 46],
        align: "center",
      });
      headerTopY = 104;
    }

    document
      .fillColor(accent)
      .font("Helvetica-Bold")
      .fontSize(15)
      .text(certificate.template_snapshot.issuer_name, 80, headerTopY, {
        align: "center",
        width: contentWidth,
      });

    document
      .fillColor("#6b7280")
      .font("Helvetica")
      .fontSize(10)
      .text(OFFICIAL_CERTIFICATE_SUBTITLE, 80, headerTopY + 20, {
        align: "center",
        width: contentWidth,
      });

    // Certificate title & accent rule — shrink title font if needed so up to
    // 120-character titles never collide with the accent rule or recipient line.
    const titleY = headerTopY + 42;
    let titleFontSize = 30;
    document.font("Helvetica-Bold");
    while (titleFontSize > 18) {
      document.fontSize(titleFontSize);
      if (
        document.heightOfString(certificate.template_snapshot.title, {
          align: "center",
          width: contentWidth,
        }) <= 44
      ) {
        break;
      }
      titleFontSize -= 1;
    }

    document.fontSize(titleFontSize);
    const renderedTitleHeight = Math.max(
      32,
      document.heightOfString(certificate.template_snapshot.title, {
        align: "center",
        width: contentWidth,
      }),
    );

    document
      .fillColor("#111827")
      .font("Helvetica-Bold")
      .fontSize(titleFontSize)
      .text(certificate.template_snapshot.title, 80, titleY, {
        align: "center",
        width: contentWidth,
      });

    const ruleY = titleY + renderedTitleHeight + 8;
    document
      .lineWidth(1.5)
      .strokeColor(accent)
      .moveTo(pageWidth / 2 - 72, ruleY)
      .lineTo(pageWidth / 2 + 72, ruleY)
      .stroke();

    // Recipient & event statement — dynamically fit font size and vertical
    // spacing so full legal/display names (up to 100 chars) never clip or
    // truncate with an ellipsis on a single A4 landscape page.
    const presentationY = ruleY + 14;
    document
      .fillColor("#4b5563")
      .font("Helvetica")
      .fontSize(13)
      .text("This certificate is proudly presented to", 80, presentationY, {
        align: "center",
        width: contentWidth,
      });

    const nameY = presentationY + 22;
    const maxNameHeight = 68;
    document.font("Helvetica-Bold");

    let singleLineNameSize = 27;
    while (singleLineNameSize > 18) {
      document.fontSize(singleLineNameSize);
      if (document.widthOfString(certificate.participant_name) <= contentWidth) {
        break;
      }
      singleLineNameSize -= 1;
    }

    let nameFontSize = singleLineNameSize;
    while (nameFontSize > 15) {
      document.fontSize(nameFontSize);
      if (
        document.heightOfString(certificate.participant_name, {
          align: "center",
          width: contentWidth,
        }) <= maxNameHeight
      ) {
        break;
      }
      nameFontSize -= 1;
    }

    document.fontSize(nameFontSize);
    const renderedNameHeight = Math.max(
      28,
      document.heightOfString(certificate.participant_name, {
        align: "center",
        width: contentWidth,
      }),
    );

    document
      .fillColor("#111827")
      .font("Helvetica-Bold")
      .fontSize(nameFontSize)
      .text(certificate.participant_name, 80, nameY, {
        align: "center",
        width: contentWidth,
      });

    const eventStatement = `in recognition of participation in ${certificate.event_title}`;
    const eventLineY = nameY + renderedNameHeight + 10;
    document.font("Helvetica").fontSize(13);
    const renderedEventHeight = Math.max(
      18,
      document.heightOfString(eventStatement, {
        align: "center",
        width: contentWidth,
      }),
    );

    document
      .fillColor("#374151")
      .font("Helvetica")
      .fontSize(13)
      .text(eventStatement, 80, eventLineY, {
        align: "center",
        width: contentWidth,
      });

    document
      .fillColor("#6b7280")
      .font("Helvetica")
      .fontSize(10.5)
      .text(
        `Event date: ${formatDate(certificate.event_starts_at)}   ·   Issued: ${formatDate(certificate.issued_at)}`,
        80,
        eventLineY + renderedEventHeight + 10,
        {
          align: "center",
          width: contentWidth,
        },
      );

    // Official signatory block (bottom-left)
    const footerBaseY = pageHeight - 122;
    if (certificate.template_snapshot.signatory_name) {
      document
        .lineWidth(1)
        .strokeColor(accent)
        .moveTo(76, footerBaseY + 26)
        .lineTo(296, footerBaseY + 26)
        .stroke();
      document
        .fillColor("#111827")
        .font("Helvetica-Bold")
        .fontSize(11)
        .text(certificate.template_snapshot.signatory_name, 76, footerBaseY + 33, {
          ellipsis: true,
          height: 16,
          width: 220,
        });
      if (certificate.template_snapshot.signatory_title) {
        document
          .fillColor("#4b5563")
          .font("Helvetica")
          .fontSize(9)
          .text(certificate.template_snapshot.signatory_title, 76, footerBaseY + 49, {
            ellipsis: true,
            height: 14,
            width: 220,
          });
      }
      document
        .fillColor("#6b7280")
        .font("Helvetica")
        .fontSize(7.5)
        .text("Authorized Club Signatory", 76, footerBaseY + 64, {
          lineBreak: false,
          width: 220,
        });
    }

    // Server-verifiable certificate number & verification metadata (bottom-center)
    const centerBlockX = 302;
    const centerBlockWidth = pageWidth - 468;
    const certificateIdLabel = `Certificate ID: ${certificate.certificate_number}`;
    let certIdFontSize = 8.5;
    document.font("Helvetica-Bold");
    while (certIdFontSize > 6.5) {
      document.fontSize(certIdFontSize);
      if (document.widthOfString(certificateIdLabel) <= centerBlockWidth) {
        break;
      }
      certIdFontSize -= 0.5;
    }

    document
      .fillColor("#374151")
      .font("Helvetica-Bold")
      .fontSize(certIdFontSize)
      .text(certificateIdLabel, centerBlockX, footerBaseY + 44, {
        align: "center",
        lineBreak: false,
        width: centerBlockWidth,
      });
    document
      .fillColor("#6b7280")
      .font("Helvetica")
      .fontSize(7.5)
      .text("Digitally verifiable via QR or public verification URL", centerBlockX, footerBaseY + 58, {
        align: "center",
        lineBreak: false,
        width: centerBlockWidth,
      });

    // QR verification block (bottom-right)
    document.image(qrCodeDataUrl, pageWidth - 154, pageHeight - 154, { width: 82 });
    document
      .fillColor("#4b5563")
      .font("Helvetica")
      .fontSize(7)
      .text(verificationUrl, pageWidth - 286, pageHeight - 66, {
        align: "right",
        ellipsis: true,
        height: 18,
        width: 214,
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
