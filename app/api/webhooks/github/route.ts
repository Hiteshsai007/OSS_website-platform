import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import {
  githubWebhookPayloadSchema,
  verifyGitHubWebhookSignature,
} from "@/lib/github-webhooks";

const maxWebhookBodyBytes = 1_000_000;

export async function POST(request: NextRequest) {
  const secret = process.env.GITHUB_APP_WEBHOOK_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
  const deliveryId = request.headers.get("x-github-delivery");
  const eventName = request.headers.get("x-github-event");
  const signature = request.headers.get("x-hub-signature-256");

  if (!secret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json({ error: "GitHub webhook processing is not configured." }, { status: 503 });
  }
  if (
    !deliveryId ||
    deliveryId.length > 128 ||
    !eventName ||
    !/^[a-z_]{1,64}$/.test(eventName) ||
    !signature
  ) {
    return NextResponse.json({ error: "Missing GitHub webhook headers." }, { status: 400 });
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxWebhookBodyBytes) {
    return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  }

  const rawBody = Buffer.from(await request.arrayBuffer());
  if (rawBody.byteLength > maxWebhookBodyBytes) {
    return NextResponse.json({ error: "Webhook payload is too large." }, { status: 413 });
  }
  if (!verifyGitHubWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsedPayload = githubWebhookPayloadSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return NextResponse.json({ error: "Invalid GitHub webhook payload." }, { status: 400 });
  }
  if (eventName === "repository" && (!parsedPayload.data.action || !parsedPayload.data.repository)) {
    return NextResponse.json({ error: "Repository event is missing required data." }, { status: 400 });
  }

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  const { data, error } = await supabase.rpc("process_github_webhook_delivery", {
    p_delivery_id: deliveryId,
    p_event_name: eventName,
    p_action: parsedPayload.data.action ?? null,
    p_repository: parsedPayload.data.repository ?? null,
  });

  if (error) {
    console.error("Unable to persist GitHub webhook delivery:", error.message);
    return NextResponse.json({ error: "Unable to persist webhook delivery." }, { status: 503 });
  }
  if (typeof data !== "boolean") {
    console.error("GitHub webhook RPC returned an unexpected result.");
    return NextResponse.json({ error: "Unable to confirm webhook delivery." }, { status: 500 });
  }

  return NextResponse.json({ received: true, duplicate: !data }, { status: 202 });
}
