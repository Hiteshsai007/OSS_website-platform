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
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const unenrollSchema = z.object({
  factorId: z.string().trim().min(1, "Factor ID is required."),
  currentPassword: z.string().optional().nullable(),
});

const userUnenrollQueues = new Map<string, Promise<unknown>>();

async function withUserUnenrollLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const previous = userUnenrollQueues.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current, () => current);
  userUnenrollQueues.set(userId, chained);

  await previous.catch(() => null);
  try {
    return await fn();
  } finally {
    release();
    if (userUnenrollQueues.get(userId) === chained) {
      userUnenrollQueues.delete(userId);
    }
  }
}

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

  const reauth = await verifyUserPassword(guard.supabase, guard.user, currentPassword);
  if (!reauth.ok) {
    return apiError(reauth.code, reauth.message, reauth.status);
  }

  return withUserUnenrollLock(guard.user.id, async () => {
    const [privilegeResult, { data: factorsData, error: factorsError }] = await Promise.all([
      isPrivilegedAccount(guard.supabase),
      guard.supabase.auth.mfa.listFactors(),
    ]);

    if (!privilegeResult.ok) {
      return apiError("PRIVILEGE_CHECK_FAILED", privilegeResult.message, 503);
    }

    if (factorsError) {
      return apiError("MFA_LOOKUP_FAILED", "Could not verify enrolled MFA factors.", 503);
    }

    const remainingVerified = (factorsData?.all ?? []).filter(
      (factor) => factor.status === "verified" && factor.id !== factorId,
    );

    if (privilegeResult.privileged && remainingVerified.length === 0) {
      return apiError(
        "PRIVILEGED_MFA_REQUIRED",
        "Administrators and leadership officers must maintain at least one active MFA factor.",
        403,
      );
    }

    const { error } = await guard.supabase.auth.mfa.unenroll({ factorId });
    if (error) {
      return apiError("MFA_UNENROLL_FAILED", error.message, 400);
    }

    await recordSecurityAudit({
      supabase: createSupabaseSecretClient(),
      actorId: guard.user.id,
      action: "mfa.unenrolled",
      targetType: "mfa_factor",
      targetId: factorId,
    });

    return apiSuccess({ unenrolled: true, factorId });
  });
}
