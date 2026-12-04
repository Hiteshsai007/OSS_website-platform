import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import {
  githubWebhookPayloadSchema,
  verifyGitHubWebhookSignature,
} from "@/lib/github-webhooks";
import { ingestRepositoryIssueWebhook } from "@/lib/github/sync-processor";

const maxWebhookBodyBytes = 1_000_000;
const githubActivityEvents = new Set(["issues", "pull_request", "pull_request_review"]);
const repositoryTrackerEvents = new Set(["repository", "issues", "issue_comment", "label", "milestone"]);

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
  if (
    eventName === "issues" &&
    (!parsedPayload.data.action || !parsedPayload.data.repository || !parsedPayload.data.issue)
  ) {
    return NextResponse.json({ error: "Issue event is missing required data." }, { status: 400 });
  }
  if (
    eventName === "pull_request" &&
    (!parsedPayload.data.action || !parsedPayload.data.repository || !parsedPayload.data.pull_request)
  ) {
    return NextResponse.json({ error: "Pull request event is missing required data." }, { status: 400 });
  }
  if (
    eventName === "pull_request_review" &&
    (!parsedPayload.data.action ||
      !parsedPayload.data.repository ||
      !parsedPayload.data.pull_request ||
      !parsedPayload.data.review)
  ) {
    return NextResponse.json({ error: "Pull request review event is missing required data." }, { status: 400 });
  }

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  const result = githubActivityEvents.has(eventName)
    ? await supabase.rpc("process_github_activity_delivery", {
        p_delivery_id: deliveryId,
        p_event_name: eventName,
        p_action: parsedPayload.data.action ?? null,
        p_repository: parsedPayload.data.repository ?? null,
        p_issue: parsedPayload.data.issue ?? null,
        p_pull_request: parsedPayload.data.pull_request ?? null,
        p_review: parsedPayload.data.review ?? null,
      })
    : await supabase.rpc("process_github_webhook_delivery", {
        p_delivery_id: deliveryId,
        p_event_name: eventName,
        p_action: parsedPayload.data.action ?? null,
        p_repository: parsedPayload.data.repository ?? null,
      });
  const { data, error } = result;

  if (error) {
    console.error("Unable to persist GitHub webhook delivery:", error.message);
    const failureCode = /^[A-Za-z0-9_-]{1,64}$/.test(error.code ?? "")
      ? error.code
      : "rpc_error";
    const { error: failureLogError } = await supabase.rpc("record_github_webhook_failure", {
      p_delivery_id: deliveryId,
      p_event_name: eventName,
      p_failure_code: failureCode,
    });
    if (failureLogError) {
      console.error("Unable to record GitHub webhook failure:", failureLogError.message);
    }
    return NextResponse.json({ error: "Unable to persist webhook delivery." }, { status: 503 });
  }
  if (typeof data !== "boolean") {
    console.error("GitHub webhook RPC returned an unexpected result.");
    const { error: failureLogError } = await supabase.rpc("record_github_webhook_failure", {
      p_delivery_id: deliveryId,
      p_event_name: eventName,
      p_failure_code: "unexpected_result",
    });
    if (failureLogError) {
      console.error("Unable to record GitHub webhook failure:", failureLogError.message);
    }
    return NextResponse.json({ error: "Unable to confirm webhook delivery." }, { status: 500 });
  }

  const { error: clearFailureError } = await supabase.rpc("clear_github_webhook_failure", {
    p_delivery_id: deliveryId,
  });
  if (clearFailureError) {
    console.error("Unable to clear GitHub webhook failure:", clearFailureError.message);
    return NextResponse.json({ error: "Unable to finalize webhook delivery." }, { status: 503 });
  }

  if (repositoryTrackerEvents.has(eventName) && typeof payload === "object" && payload !== null) {
    await ingestRepositoryIssueWebhook(supabase, {
      deliveryId,
      eventName,
      payload: payload as Record<string, unknown>,
    });
  }

  return NextResponse.json({ received: true, duplicate: !data }, { status: 202 });
}
