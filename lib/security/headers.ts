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
      { key: "X-Frame-Options", value: "DENY" },
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains",
      },
    );
  }

  return headers;
}
