"use client";

import type { ReactNode } from "react";
import { isAuthHref, useAuthSession } from "@/components/auth/auth-session-provider";

/**
 * Renders `children` ONLY when the user is confirmed to be signed out.
 * Returns `fallback` (default `null`) both while restoring the session (`loading`)
 * and when signed in (`authenticated`), preventing any flash of guest-only CTAs.
 */
export function GuestOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { status } = useAuthSession();
  if (status !== "unauthenticated") {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}

/**
 * Conditionally wraps a CMS/configured CTA whose destination may point to an
 * authentication route (`/login`, `/register`, etc.). Non-auth links always render;
 * auth links render only for confirmed signed-out visitors.
 */
export function HideIfAuthHref({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  if (!isAuthHref(href)) {
    return <>{children}</>;
  }
  return <GuestOnly>{children}</GuestOnly>;
}
