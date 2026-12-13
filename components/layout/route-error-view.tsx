"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClasses } from "@/components/ui/button";

export function RouteErrorView({
  error,
  reset,
  title = "Something went wrong",
  description = "We could not load this page right now. Try refreshing or return to a safe route.",
  backHref = "/",
  backLabel = "Return home",
}: {
  error: Error & { digest?: string };
  reset: () => void;
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
}) {
  useEffect(() => {
    console.error("Route error boundary caught an error:", error.digest ?? error.name);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-5 py-16 sm:px-8"
        id="main"
        tabIndex={-1}
      >
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-accent-fg">
          Error recovery
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 text-base leading-7 text-muted">{description}</p>

        <Alert className="mt-6" title="Temporary interruption" variant="error">
          <p className="mt-0.5 text-xs opacity-90">
            Saved records remain intact, though any unsaved input on this page may be lost. Retry loading the view, or navigate back if the issue persists.
          </p>
        </Alert>

        <div className="mt-7 flex flex-wrap gap-3">
          <Button onClick={reset} type="button" variant="primary">
            <RefreshCw aria-hidden="true" className="size-4" />
            Try again
          </Button>
          <Link className={buttonClasses({ variant: "secondary" })} href={backHref}>
            {backLabel}
          </Link>
        </div>
      </main>
      {/* Error boundaries are always client components, so the server-loaded footer
          social links cannot reach this tree. Icons appear again on the next
          successful navigation; keep this footer link-free rather than fetching. */}
      <SiteFooter />
    </div>
  );
}
