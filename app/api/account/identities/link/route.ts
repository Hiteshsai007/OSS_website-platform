import { type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { getSafeReturnPath } from "@/lib/auth/redirect";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { consumeSharedRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";

const linkSchema = z.object({
  provider: z.enum(["github", "google"]),
  redirectPath: z.string().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = linkSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Choose a supported identity provider.",
      400,
    );
  }

  const rateLimit = await consumeSharedRateLimit({
    supabase: createSupabaseSecretClient(),
    scope: "identity-link",
    identifier: guard.user.id,
    maxAttempts: 10,
    windowSeconds: 3600,
  });

  if (!rateLimit.allowed) {
    return apiError("RATE_LIMITED", "Too many account-linking attempts. Try again later.", 429, {
      "Retry-After": String(rateLimit.retryAfterSeconds),
    });
  }

  const { provider } = validated.data;
  const fallbackNext = provider === "github" ? "/dashboard/profile" : "/dashboard/privacy";
  const nextPath = getSafeReturnPath(validated.data.redirectPath ?? fallbackNext, request.nextUrl.origin);
  const redirectTo = `${request.nextUrl.origin}/auth/callback?intent=${provider}-link&next=${encodeURIComponent(nextPath)}`;

  const { data, error } = await guard.supabase.auth.linkIdentity({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: true,
    },
  });

  if (error || !data?.url) {
    return apiError(
      "IDENTITY_LINK_FAILED",
      error?.message ?? "Could not start identity linking flow.",
      400,
    );
  }

  return apiSuccess({ provider, url: data.url });
}
