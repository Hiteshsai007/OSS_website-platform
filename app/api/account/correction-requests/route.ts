import type { NextRequest } from "next/server";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { enforceProtection, parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { submitCorrectionRequestSchema } from "@/lib/privacy-schema";

export async function GET() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const { data, error } = await guard.supabase
    .from("data_correction_requests")
    .select(
      "id, category, field_name, current_value, requested_value, reason, status, resolution_notes, requested_at, resolved_at",
    )
    .eq("user_id", guard.user.id)
    .order("requested_at", { ascending: false })
    .limit(50);

  if (error) {
    return apiError(
      "CORRECTION_REQUESTS_UNAVAILABLE",
      "Could not load your data correction requests.",
      500,
    );
  }

  return apiSuccess({ requests: data ?? [] });
}

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const blocked = await enforceProtection({
    request,
    supabase: guard.supabase,
    rateLimits: [
      {
        scope: "privacy_correction_request",
        identifier: guard.user.id,
        maxAttempts: 5,
        windowSeconds: 3600,
      },
    ],
  });
  if (blocked) {
    return blocked;
  }

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return parsed.response;
  }

  const validation = submitCorrectionRequestSchema.safeParse(parsed.body);
  if (!validation.success) {
    return apiError(
      "VALIDATION_ERROR",
      validation.error.issues[0]?.message ?? "Invalid correction request details.",
      400,
    );
  }

  const { category, fieldName, currentValue, requestedValue, reason } = validation.data;
  const { data: requestId, error } = await guard.supabase.rpc(
    "submit_data_correction_request",
    {
      p_category: category,
      p_field_name: fieldName,
      p_current_value: currentValue,
      p_requested_value: requestedValue,
      p_reason: reason,
    },
  );

  if (error) {
    return apiError(
      "CORRECTION_REQUEST_FAILED",
      error.message,
      error.code === "42501" ? 403 : 400,
    );
  }

  return apiSuccess(
    {
      requestId,
      message: "Your data correction request has been submitted for administrator review.",
    },
    201,
  );
}
