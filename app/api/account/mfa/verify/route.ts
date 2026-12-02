import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";

const verifyMfaSchema = z.object({
  factorId: z.string().trim().min(1, "Factor ID is required."),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = verifyMfaSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Invalid MFA verification code.",
      400,
    );
  }

  const { factorId, code } = validated.data;
  const { error } = await guard.supabase.auth.mfa.challengeAndVerify({
    factorId,
    code,
  });

  if (error) {
    return apiError("MFA_VERIFY_FAILED", error.message, 400);
  }

  await recordSecurityAudit({
    supabase: guard.supabase,
    action: "mfa.enrolled",
    targetType: "mfa_factor",
    targetId: factorId,
  });

  return apiSuccess({ verified: true, factorId });
}
