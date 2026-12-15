import { deliverTransactionalEmail } from "@/lib/email/deliver";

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

export async function sendMembershipInvitation(email: string, invitationUrl: string): Promise<void> {
  const result = await deliverTransactionalEmail(
    {
      to: email,
      subject: "Invitation to join OSS Club",
      text: `You have been invited to join OSS Club. Accept your invitation: ${invitationUrl}`,
      html: `<p>You have been invited to join OSS Club.</p><p><a href="${escapeHtml(invitationUrl)}">Accept your invitation</a></p><p>This link expires in seven days.</p>`,
    },
    {
      category: "membership",
      template: "membership_invitation",
    },
  );
  if (!result.ok) {
    if (result.reason === "not_configured") {
      throw new Error("Invitation email delivery is not configured.");
    }
    throw new Error("Invitation email delivery failed.");
  }
}
