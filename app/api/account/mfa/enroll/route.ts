import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const enrollSchema = z
  .object({
    friendlyName: z.string().trim().min(1, "Friendly name cannot be empty.").max(60),
  })
  .strict();

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  let friendlyName = "OSS Club Authenticator";
  const rawText = await request.text().catch(() => "");
  if (rawText.trim().length > 0) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return apiError("INVALID_JSON", "Invalid JSON request body.", 400);
    }

    const validated = enrollSchema.partial().safeParse(parsedJson);
    if (!validated.success) {
      return apiError(
        "VALIDATION_ERROR",
        validated.error.issues[0]?.message ?? "Invalid MFA enrollment options.",
        400,
      );
    }

    if (validated.data.friendlyName) {
      friendlyName = validated.data.friendlyName;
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
