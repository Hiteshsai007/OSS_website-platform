import { z } from "zod";

/**
 * Normalizes an environment variable by trimming whitespace and treating
 * unconfigured angle-bracket placeholders (e.g. `<your-key>`) as unset.
 */
export function normalizeEnvValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || /^<[^>]+>$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Returns the normalized, validated Supabase HTTP(S) URL, or `undefined` when
 * missing, blank, a `<placeholder>`, or not a valid HTTP(S) URL.
 */
export function getSupabaseUrl(): string | undefined {
  const url = normalizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (!url || !isValidHttpUrl(url)) {
    return undefined;
  }
  return url;
}

/**
 * Returns the browser-safe Supabase URL and publishable key when both are
 * configured with real non-placeholder values, or `null` otherwise.
 */
export function getPublicSupabaseConfig(): { url: string; publishableKey: string } | null {
  const url = getSupabaseUrl();
  const publishableKey = normalizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  if (!url || !publishableKey) {
    return null;
  }

  return { url, publishableKey };
}

const browserEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
});

export const browserEnv = browserEnvSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: normalizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: normalizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
});
