import type { z } from "zod";
import type { contactInquirySchema } from "@/lib/contact-inquiry-schema";
import { deliverTransactionalEmail } from "@/lib/email/deliver";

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
  const recipient = process.env.CONTACT_INQUIRY_RECIPIENT;
  const result = await deliverTransactionalEmail(
    {
      to: recipient ?? "",
      replyTo: inquiry.email,
      subject: `Contact inquiry: ${inquiry.subject}`,
      text: `Name: ${inquiry.name}\nEmail: ${inquiry.email}\nSubject: ${inquiry.subject}\n\n${inquiry.message}`,
      html: `<p><strong>Name:</strong> ${escapeHtml(inquiry.name)}</p><p><strong>Email:</strong> ${escapeHtml(inquiry.email)}</p><p><strong>Subject:</strong> ${escapeHtml(inquiry.subject)}</p><p>${escapeHtml(inquiry.message).replace(/\r?\n/g, "<br>")}</p>`,
    },
    {
      category: "contact",
      template: "contact_inquiry",
    },
  );
  if (!result.ok) {
    if (result.reason === "not_configured") {
      throw new Error("Contact inquiry email delivery is not configured.");
    }
    throw new ContactInquiryEmailError();
  }
}
