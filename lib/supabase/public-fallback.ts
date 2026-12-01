import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PublicSetupIssue = "missing_env" | "missing_schema" | "unreachable";

export type SupabaseServerClient = NonNullable<
  Awaited<ReturnType<typeof createSupabaseServerClient>>
>;

type ErrorLike = {
  code?: unknown;
  message?: unknown;
  cause?: unknown;
};

function getErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as ErrorLike).code;
    return typeof code === "string" ? code : "";
  }
  return "";
}

function getErrorText(error: unknown): string {
  if (error instanceof Error) {
    const causeText = error.cause instanceof Error ? ` ${error.cause.message}` : "";
    return `${error.message}${causeText}`;
  }
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as ErrorLike).message;
    return typeof message === "string" ? message : "";
  }
  return String(error ?? "");
}

export function classifyPublicSetupError(error: unknown): PublicSetupIssue | null {
  const code = getErrorCode(error);
  if (code === "PGRST205" || code === "PGRST202" || code === "42P01" || code === "42883") {
    return "missing_schema";
  }

  const text = getErrorText(error);
  if (/Could not find the (?:table|function) .+ in the schema cache/i.test(text)) {
    return "missing_schema";
  }
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|Unable to connect/i.test(text)) {
    return "unreachable";
  }

  return null;
}

export function formatMissingConfigError(operation: string): Error {
  return new Error(
    `${operation} requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.`,
  );
}

export function throwSupabaseQueryError(
  operation: string,
  error: { code?: string; message: string } | null,
): void {
  if (!error) return;
  const setupIssue = classifyPublicSetupError(error);
  if (setupIssue === "missing_schema") {
    const wrapped = new Error(
      `Unable to ${operation}: ${error.message} (Run 'pnpm db:reset' for local Supabase or push migrations to your remote project.)`,
    ) as Error & { code?: string };
    wrapped.code = error.code;
    throw wrapped;
  }
  const wrapped = new Error(`Unable to ${operation}: ${error.message}`) as Error & {
    code?: string;
  };
  wrapped.code = error.code;
  throw wrapped;
}

export async function runPublicSupabaseQuery<T>({
  fallback,
  operation,
  run,
  onSetupIssue,
}: {
  fallback: T;
  operation: string;
  run: (supabase: SupabaseServerClient) => Promise<T>;
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}): Promise<T> {
  const allowDevFallback = process.env.NODE_ENV !== "production";
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    if (allowDevFallback) {
      onSetupIssue?.("missing_env");
      return fallback;
    }
    throw formatMissingConfigError(operation);
  }

  try {
    return await run(supabase);
  } catch (error) {
    const setupIssue = classifyPublicSetupError(error);
    if (allowDevFallback && setupIssue) {
      onSetupIssue?.(setupIssue);
      return fallback;
    }
    throw error;
  }
}
