import { z } from "zod";
import { normalizeEnvValue } from "@/lib/env";

export type PrivacyAnalyticsConfig =
  | {
      provider: "plausible";
      domain: string;
      scriptUrl: string;
    }
  | {
      provider: "umami";
      websiteId: string;
      scriptUrl: string;
    };

const DEFAULT_PLAUSIBLE_SCRIPT_URL = "https://plausible.io/js/script.js";

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const uuidSchema = z.string().uuid();

const EXCLUDED_ROUTE_PREFIXES = [
  "/admin",
  "/dashboard",
  "/auth",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
] as const;

function parseHttpsScriptUrl(raw: string | undefined): string | null {
  const normalized = normalizeEnvValue(raw);
  if (!normalized) {
    return null;
  }

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Resolves the optional, cookie-less website traffic analytics configuration
 * (Plausible or Umami). Strictly separated from internal club/business
 * analytics and disabled unless explicitly configured via environment variables.
 */
export function getPrivacyAnalyticsConfig(
  env: Record<string, string | undefined> = process.env,
): PrivacyAnalyticsConfig | null {
  const provider = normalizeEnvValue(env.NEXT_PUBLIC_PRIVACY_ANALYTICS_PROVIDER)?.toLowerCase();

  if (provider === "plausible") {
    const domain = normalizeEnvValue(env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN)?.toLowerCase();
    if (!domain || !DOMAIN_RE.test(domain)) {
      return null;
    }

    const customScript = normalizeEnvValue(env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL);
    const scriptUrl = customScript
      ? parseHttpsScriptUrl(customScript)
      : DEFAULT_PLAUSIBLE_SCRIPT_URL;
    if (!scriptUrl) {
      return null;
    }

    return {
      provider: "plausible",
      domain,
      scriptUrl,
    };
  }

  if (provider === "umami") {
    const websiteId = normalizeEnvValue(env.NEXT_PUBLIC_UMAMI_WEBSITE_ID);
    const scriptUrl = parseHttpsScriptUrl(env.NEXT_PUBLIC_UMAMI_SCRIPT_URL);
    if (!websiteId || !uuidSchema.safeParse(websiteId).success || !scriptUrl) {
      return null;
    }

    return {
      provider: "umami",
      websiteId,
      scriptUrl,
    };
  }

  return null;
}

/**
 * Prevents third-party website traffic analytics scripts from loading on
 * authenticated, administrative, or authentication routes.
 */
export function isPrivacyAnalyticsAllowedPath(pathname: string | null | undefined): boolean {
  if (!pathname) {
    return false;
  }

  const normalized = pathname.trim().toLowerCase();
  if (!normalized.startsWith("/")) {
    return false;
  }

  return !EXCLUDED_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}
