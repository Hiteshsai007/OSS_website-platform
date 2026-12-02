import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import {
  isPrivilegedAccount,
  parseJsonBody,
  verifyUserPassword,
} from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { recordSecurityAudit } from "@/lib/security/audit";

const unenrollSchema = z.object({
  factorId: z.string().trim().min(1, "Factor ID is required."),
  currentPassword: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = unenrollSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Factor ID is required.",
      400,
    );
  }

  const { factorId, currentPassword } = validated.data;
  const [privileged, { data: factorsData }] = await Promise.all([
    isPrivilegedAccount(guard.supabase, guard.user.id),
    guard.supabase.auth.mfa.listFactors(),
  ]);

  const remainingVerified = (factorsData?.all ?? []).filter(
    (factor) => factor.status === "verified" && factor.id !== factorId,
  );

  if (privileged && remainingVerified.length === 0) {
    return apiError(
      "PRIVILEGED_MFA_REQUIRED",
      "Administrators and leadership officers must maintain at least one active MFA factor.",
      403,
    );
  }

  const reauth = await verifyUserPassword(guard.supabase, guard.user, currentPassword);
  if (!reauth.ok) {
    return apiError(reauth.code, reauth.message, reauth.status);
  }

  const { error } = await guard.supabase.auth.mfa.unenroll({ factorId });
  if (error) {
    return apiError("MFA_UNENROLL_FAILED", error.message, 400);
  }

  await recordSecurityAudit({
    supabase: guard.supabase,
    action: "mfa.unenrolled",
    targetType: "mfa_factor",
    targetId: factorId,
  });

  return apiSuccess({ unenrolled: true, factorId });
}
