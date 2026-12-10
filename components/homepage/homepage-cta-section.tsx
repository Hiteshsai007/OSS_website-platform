"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { isAuthHref, useAuthSession } from "@/components/auth/auth-session-provider";
import { buttonClasses } from "@/components/ui/button";
import type { HomepageContent } from "@/lib/homepage-content-schema";

export function HomepageCtaSection({
  content,
}: {
  content: Pick<
    HomepageContent,
    | "cta_heading"
    | "cta_description"
    | "cta_primary_label"
    | "cta_primary_href"
    | "cta_secondary_label"
    | "cta_secondary_href"
  >;
}) {
  const { status } = useAuthSession();
  const primaryIsAuth = isAuthHref(content.cta_primary_href);
  const secondaryIsAuth = isAuthHref(content.cta_secondary_href);

  // If the CTA card is centered on account signup/sign-in, hide the entire
  // guest-only CTA card while restoring session or when signed in.
  if (primaryIsAuth && status !== "unauthenticated") {
    return null;
  }

  const showSecondary = !secondaryIsAuth || status === "unauthenticated";

  return (
    <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
      <div className="flex flex-col gap-6 rounded-md border border-border bg-surface p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-muted">
            Open contribution
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl" data-split="">
            {content.cta_heading}
          </h2>
          <p className="mt-2 max-w-[65ch] text-sm leading-6 text-muted">
            {content.cta_description}
          </p>
        </div>
        <div
          className={`grid w-full shrink-0 grid-cols-1 gap-3 ${
            showSecondary ? "sm:grid-cols-2 md:w-[22rem]" : "md:w-[12rem]"
          }`}
        >
          <Link
            className={buttonClasses({
              variant: "primary",
              size: "md",
              className: "w-full justify-center",
            })}
            href={content.cta_primary_href}
          >
            {content.cta_primary_label} <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          {showSecondary ? (
            <Link
              className={buttonClasses({
                variant: "outline",
                size: "md",
                className: "w-full justify-center",
              })}
              href={content.cta_secondary_href}
            >
              {content.cta_secondary_label}
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}
