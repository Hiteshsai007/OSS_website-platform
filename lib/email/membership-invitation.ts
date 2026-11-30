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
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    throw new Error("Invitation email delivery is not configured.");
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
        to: [email],
        subject: "Invitation to join OSS Club",
        text: `You have been invited to join OSS Club. Accept your invitation: ${invitationUrl}`,
        html: `<p>You have been invited to join OSS Club.</p><p><a href="${escapeHtml(invitationUrl)}">Accept your invitation</a></p><p>This link expires in seven days.</p>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("Invitation email delivery failed.");
  }

  if (!response.ok) {
    throw new Error("Invitation email delivery failed.");
  }
}
