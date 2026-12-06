import { NextResponse, type NextRequest } from "next/server";
import { performPasswordUpdate } from "@/lib/auth/password-update-service";

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const outcome = await performPasswordUpdate(request, rawBody);
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.message }, { status: outcome.status, headers: outcome.retryAfterSeconds ? { "Retry-After": String(outcome.retryAfterSeconds) } : undefined });
  }

  return NextResponse.json({ updated: true }, { status: 200 });
}
