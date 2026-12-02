export type AuthNotificationType = "welcome" | "password_updated" | "security_alert";

export interface AuthNotificationPayload {
  type: AuthNotificationType;
  toEmail: string;
  recipientName?: string | null;
  siteUrl?: string;
  timestampIso?: string;
  attempts?: number;
  retryDelayMs?: number;
}

export interface AuthNotificationResult {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resolveSiteUrl(explicitUrl?: string): string {
  const candidate = (explicitUrl || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").trim();
  return candidate.endsWith("/") ? candidate.slice(0, -1) : candidate;
}

function renderEmailLayout({
  siteUrl,
  eyebrow,
  title,
  bodyHtml,
  ctaLabel,
  ctaHref,
  footerNote,
}: {
  siteUrl: string;
  eyebrow: string;
  title: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaHref: string;
  footerNote: string;
}): string {
  const logoUrl = `${siteUrl}/assets/brand/logo.png`;

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#0d1117;color:#e6edf3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#161b22;border:1px solid #30363d;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;border-bottom:1px solid #30363d;background-color:#0d1117;">
          <table role="presentation" cellspacing="0" cellpadding="0">
            <tr>
              <td style="padding-right:12px;vertical-align:middle;">
                <img src="${escapeHtml(logoUrl)}" alt="OSS Club SVIT" width="44" height="44" style="display:block;border-radius:8px;" />
              </td>
              <td style="vertical-align:middle;">
                <p style="margin:0;font-size:14px;font-weight:700;color:#e6edf3;">Open Source Software Club</p>
                <p style="margin:2px 0 0;font-size:12px;color:#8b949e;">Sai Vidya Institute of Technology, Bengaluru</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#56d364;">${escapeHtml(eyebrow)}</p>
          <h1 style="margin:10px 0 14px;font-size:20px;line-height:1.3;color:#e6edf3;">${escapeHtml(title)}</h1>
          <div style="font-size:14px;line-height:1.6;color:#c9d1d9;">${bodyHtml}</div>
          <p style="margin:24px 0 8px;">
            <a href="${escapeHtml(ctaHref)}" style="display:inline-block;padding:11px 18px;border-radius:6px;background-color:#1f6f3a;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
              ${escapeHtml(ctaLabel)}
            </a>
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:18px 28px;border-top:1px solid #30363d;font-size:12px;line-height:1.5;color:#8b949e;">
          ${escapeHtml(footerNote)}
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildNotificationContent(payload: AuthNotificationPayload) {
  const siteUrl = resolveSiteUrl(payload.siteUrl);
  const safeName = payload.recipientName?.trim() || "Contributor";
  const timestamp = payload.timestampIso || new Date().toISOString();

  switch (payload.type) {
    case "welcome": {
      const subject = "Welcome to Open Source Software Club — SVIT Bengaluru";
      const dashboardUrl = `${siteUrl}/dashboard`;
      const html = renderEmailLayout({
        siteUrl,
        eyebrow: "Account verified",
        title: `Welcome aboard, ${safeName}`,
        bodyHtml: `<p style="margin:0 0 12px;">Your account for the Open Source Software Club portal at Sai Vidya Institute of Technology is verified and ready.</p><p style="margin:0;">Explore active campus repositories, register for workshops, and check contributor pathways directly from your dashboard.</p>`,
        ctaLabel: "Open member dashboard",
        ctaHref: dashboardUrl,
        footerNote: `You received this automated message because ${payload.toEmail} verified an OSS Club SVIT account.`,
      });
      const text = [
        `Welcome to Open Source Software Club — SVIT Bengaluru, ${safeName}!`,
        "",
        "Your account is verified and ready. Visit your dashboard:",
        dashboardUrl,
      ].join("\n");
      return { subject, html, text };
    }
    case "password_updated": {
      const subject = "Security confirmation: Your OSS Club password was updated";
      const loginUrl = `${siteUrl}/login`;
      const html = renderEmailLayout({
        siteUrl,
        eyebrow: "Security confirmation",
        title: "Password updated successfully",
        bodyHtml: `<p style="margin:0 0 12px;">Hello ${escapeHtml(safeName)}, your Open Source Software Club account password was updated on ${escapeHtml(timestamp)}.</p><p style="margin:0;">If you made this change, no further action is required. If you did not authorize this update, reset your password immediately or contact the core team.</p>`,
        ctaLabel: "Sign in to your account",
        ctaHref: loginUrl,
        footerNote: "Automated security notification from OSS Club, SVIT Bengaluru.",
      });
      const text = [
        `Hello ${safeName},`,
        "",
        `Your OSS Club SVIT password was updated on ${timestamp}.`,
        `If you did not make this change, visit ${siteUrl}/forgot-password immediately.`,
      ].join("\n");
      return { subject, html, text };
    }
    case "security_alert": {
      const attempts = payload.attempts ?? 5;
      const subject = "Security alert: Repeated failed sign-in attempts detected";
      const resetUrl = `${siteUrl}/forgot-password`;
      const html = renderEmailLayout({
        siteUrl,
        eyebrow: "Security alert",
        title: "Unusual sign-in activity detected",
        bodyHtml: `<p style="margin:0 0 12px;">We detected ${attempts} consecutive failed sign-in attempts for <strong>${escapeHtml(payload.toEmail)}</strong> around ${escapeHtml(timestamp)}.</p><p style="margin:0;">Sign-in has been temporarily paused in your browser session for protection. If this was not you, we recommend resetting your password right away.</p>`,
        ctaLabel: "Reset your password",
        ctaHref: resetUrl,
        footerNote: "Automated security alert from OSS Club, SVIT Bengaluru.",
      });
      const text = [
        `Security alert for ${payload.toEmail}:`,
        `${attempts} consecutive failed sign-in attempts were detected around ${timestamp}.`,
        `If this was not you, reset your password at ${resetUrl}.`,
      ].join("\n");
      return { subject, html, text };
    }
  }
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendAuthNotification(
  payload: AuthNotificationPayload,
): Promise<AuthNotificationResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim() || process.env.FROM_EMAIL?.trim();

  if (!apiKey || !from) {
    return {
      sent: false,
      skipped: true,
      reason: "Email delivery is not configured in environment variables.",
    };
  }

  const { subject, html, text } = buildNotificationContent(payload);
  const maxAttempts = 3;
  const baseDelay = payload.retryDelayMs ?? 150;

  let lastReason = "Email delivery failed.";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [payload.toEmail],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (response.ok) {
        return { sent: true };
      }

      lastReason = `Provider returned status ${response.status}.`;
      const isRetryable = response.status >= 500 || response.status === 429;
      if (!isRetryable || attempt === maxAttempts) {
        return { sent: false, reason: lastReason };
      }
    } catch (error) {
      lastReason = error instanceof Error ? error.message : "Network error during email send.";
      if (attempt === maxAttempts) {
        return { sent: false, reason: lastReason };
      }
    }

    if (baseDelay > 0) {
      await wait(baseDelay * 2 ** (attempt - 1));
    }
  }

  return { sent: false, reason: lastReason };
}
