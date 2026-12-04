import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { apiError } from "@/lib/http/api-response";
import { serializePersonalDataToCsv } from "@/lib/privacy-schema";
import { consumeSharedRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const DISALLOWED_USER_PARAMS = ["userId", "user_id", "targetUserId", "target_user_id", "accountId"];

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  for (const param of DISALLOWED_USER_PARAMS) {
    if (searchParams.has(param)) {
      return apiError(
        "FORBIDDEN",
        "Personal data exports are strictly self-service. You can only export your own account data.",
        403,
      );
    }
  }

  const rawFormat = (searchParams.get("format") ?? "json").trim().toLowerCase();
  if (rawFormat !== "json" && rawFormat !== "csv") {
    return apiError(
      "INVALID_FORMAT",
      "Export format must be either 'json' or 'csv'.",
      400,
    );
  }

  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const rateLimit = await consumeSharedRateLimit({
    supabase: createSupabaseSecretClient(),
    scope: "account-data-export",
    identifier: guard.user.id,
    maxAttempts: 5,
    windowSeconds: 3600,
  });
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMITED",
      "Too many personal data export requests. Try again later.",
      429,
      { "Retry-After": String(rateLimit.retryAfterSeconds) },
    );
  }

  const { data, error } = await guard.supabase.rpc("export_my_personal_data");
  if (error || !data || typeof data !== "object") {
    return apiError(
      "DATA_EXPORT_FAILED",
      error?.message ?? "Could not generate your personal data export.",
      error?.code === "42501" ? 403 : 500,
    );
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const headers = {
    "Cache-Control": "no-store, private",
    "X-Content-Type-Options": "nosniff",
  };

  if (rawFormat === "csv") {
    const csv = serializePersonalDataToCsv(data as Record<string, unknown>);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="oss-club-data-export-${dateStamp}.csv"`,
      },
    });
  }

  return new NextResponse(`${JSON.stringify(data, null, 2)}\n`, {
    status: 200,
    headers: {
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="oss-club-data-export-${dateStamp}.json"`,
    },
  });
}
