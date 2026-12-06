import { type NextRequest } from "next/server";
import { performPasswordUpdate } from "@/lib/auth/password-update-service";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const outcome = await performPasswordUpdate(request, parsedBody.body);
  if (!outcome.ok) {
    if (outcome.retryAfterSeconds) {
      const response = apiError(outcome.code, outcome.message, outcome.status);
      response.headers.set("Retry-After", String(outcome.retryAfterSeconds));
      return response;
    }
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess({ updated: true });
}
