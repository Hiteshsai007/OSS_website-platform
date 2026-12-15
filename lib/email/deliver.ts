import { createClient } from "@supabase/supabase-js";

/**
 * Transactional email delivery with delivery logging, bounded retries and
 * dead-lettering (issue #20). The send is attempted inline so synchronous
 * UX is preserved; the outcome is recorded in `email_deliveries` and failed
 * rows are re-driven verbatim by the process-email-outbox cron. Outbox
 * logging is best-effort: a logging failure never blocks or fails the send.
 */

export type SendOutcome =
  | { ok: true; messageId: string | null }
  | { ok: false; reason: "not_configured" | "send_failed" };

export type DeliveryResult = SendOutcome;

export interface TransactionalMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}

export interface DeliveryLogMeta {
  category: string;
  template: string;
  maxAttempts?: number;
}

type RpcCapable = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

function outboxClient(): RpcCapable | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !serviceKey) return null;
  try {
    return createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    });
  } catch {
    return null;
  }
}

/** Provider send only — no outbox interaction. Used by the inline path and the retry cron. */
export async function sendTransactionalMessage(message: TransactionalMessage): Promise<SendOutcome> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from || !message.to) {
    return { ok: false, reason: "not_configured" };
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
        to: [message.to],
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, reason: "send_failed" };
  }

  if (!response.ok) {
    return { ok: false, reason: "send_failed" };
  }

  let messageId: string | null = null;
  try {
    const payload = (await response.json()) as { id?: unknown };
    messageId = typeof payload.id === "string" ? payload.id : null;
  } catch {
    messageId = null;
  }
  return { ok: true, messageId };
}

async function queueDelivery(meta: DeliveryLogMeta, message: TransactionalMessage): Promise<string | null> {
  const client = outboxClient();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc("queue_email_delivery", {
      p_category: meta.category,
      p_template: meta.template,
      p_recipient: message.to,
      p_payload: {
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      },
      p_max_attempts: meta.maxAttempts ?? 5,
    });
    if (error || typeof data !== "string") {
      console.error("Email delivery logging (queue) failed.", error?.message ?? "invalid_result");
      return null;
    }
    return data;
  } catch (error) {
    console.error("Email delivery logging (queue) failed.", error);
    return null;
  }
}

async function recordOutcome(
  deliveryId: string | null,
  outcome:
    | { kind: "sent"; messageId: string | null }
    | { kind: "failed"; error: string },
): Promise<void> {
  const client = outboxClient();
  if (!client || !deliveryId) return;
  try {
    const { error } =
      outcome.kind === "sent"
        ? await client.rpc("record_email_delivery_sent", {
            p_id: deliveryId,
            p_provider_message_id: outcome.messageId,
          })
        : await client.rpc("record_email_delivery_failed", {
            p_id: deliveryId,
            p_error: outcome.error,
            p_permanent: false,
          });
    if (error) {
      console.error("Email delivery logging (outcome) failed.", error.message);
    }
  } catch (error) {
    console.error("Email delivery logging (outcome) failed.", error);
  }
}

export async function deliverTransactionalEmail(
  message: TransactionalMessage,
  meta: DeliveryLogMeta,
): Promise<DeliveryResult> {
  const deliveryId = await queueDelivery(meta, message);
  const outcome = await sendTransactionalMessage(message);
  if (outcome.ok) {
    await recordOutcome(deliveryId, { kind: "sent", messageId: outcome.messageId });
  } else {
    await recordOutcome(deliveryId, {
      kind: "failed",
      error: outcome.reason === "not_configured" ? "email provider is not configured" : "provider request failed",
    });
  }
  return outcome;
}
