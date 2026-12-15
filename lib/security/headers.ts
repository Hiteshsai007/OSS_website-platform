/**
 * Security response headers applied to every route.
 *
 * Framing protection (`X-Frame-Options`) and HSTS are production-only so that
 * local development and embedded previews are never blocked from rendering the
 * site inside a frame, while deployed environments keep clickjacking and
 * protocol-downgrade protection. See issue #37.
 */

export type SecurityHeader = {
  key: string;
  value: string;
};

/**
 * Content-Security-Policy (issue #37). Production-only, matching the framing
 * policy above: local development and embedded previews must keep rendering.
 *
 * The policy is Next.js-compatible (`'unsafe-inline'` for scripts/styles —
 * Next injects inline bootstrap scripts) but pins every other directive:
 * scripts and styles only from our origin plus the Turnstile challenge frame,
 * data/`https:` images, Supabase data/websocket connections, no plugins, no
 * framing, no form posts to foreign origins. Reviewed in
 * `docs/SECURITY_REVIEW.md`.
 */
export function buildContentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    // Next.js inline bootstrap scripts require 'unsafe-inline' here; the
    // remaining directives close the classic exfiltration vectors.
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function buildSecurityHeaders({
  isProduction,
}: {
  isProduction: boolean;
}): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
  ];

  if (isProduction) {
    headers.push(
      { key: "Content-Security-Policy", value: buildContentSecurityPolicy() },
      { key: "X-Frame-Options", value: "DENY" },
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains",
      },
    );
  }

  return headers;
}
