import type { z } from "zod";
import type { contactInquirySchema } from "@/lib/contact-inquiry-schema";

type ContactInquiryMessage = z.infer<typeof contactInquirySchema>;

export class ContactInquiryEmailError extends Error {
  constructor() {
    super("Contact inquiry notification delivery failed.");
    this.name = "ContactInquiryEmailError";
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character] ?? character;
  });
}

export async function sendContactInquiryNotification(
  inquiry: ContactInquiryMessage,
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  const recipient = process.env.CONTACT_INQUIRY_RECIPIENT;
  if (!apiKey || !from || !recipient) {
    throw new Error("Contact inquiry email delivery is not configured.");
  }

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [recipient],
        reply_to: inquiry.email,
        subject: `Contact inquiry: ${inquiry.subject}`,
        text: `Name: ${inquiry.name}\nEmail: ${inquiry.email}\nSubject: ${inquiry.subject}\n\n${inquiry.message}`,
        html: `<p><strong>Name:</strong> ${escapeHtml(inquiry.name)}</p><p><strong>Email:</strong> ${escapeHtml(inquiry.email)}</p><p><strong>Subject:</strong> ${escapeHtml(inquiry.subject)}</p><p>${escapeHtml(inquiry.message).replace(/\r?\n/g, "<br>")}</p>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ContactInquiryEmailError();
  }

  if (!response.ok) {
    throw new ContactInquiryEmailError();
  }
}
