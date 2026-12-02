import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const enrollSchema = z.object({
  friendlyName: z.string().trim().min(1).max(60).optional(),
});

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  let friendlyName = "OSS Club Authenticator";
  if (request.headers.get("content-length") !== "0") {
    const parsedBody = await parseJsonBody(request);
    if (parsedBody.ok) {
      const validated = enrollSchema.safeParse(parsedBody.body ?? {});
      if (validated.success && validated.data.friendlyName) {
        friendlyName = validated.data.friendlyName;
      }
    }
  }

  const { data, error } = await guard.supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName,
  });

  if (error || !data) {
    return apiError("MFA_ENROLL_FAILED", error?.message ?? "Could not start MFA enrollment.", 400);
  }

  return apiSuccess({
    factorId: data.id,
    type: data.type,
    totp: data.totp,
  });
}
