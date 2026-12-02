import Link from "next/link";
import { BrandLockup } from "@/components/brand/brand-lockup";
import {
  DesktopNavigation,
  MobileNavigation,
  StickyHeaderScrollTracker,
} from "@/components/layout/site-header-nav";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { buttonClasses } from "@/components/ui/button";

export function SiteHeader() {
  return (
    <>
      <div className="hidden border-b border-border bg-surface sm:block">
        <div className="mx-auto flex h-9 max-w-6xl items-center justify-between gap-4 px-5 text-xs text-muted sm:px-8">
          <p className="truncate font-display text-[12px] font-medium tracking-wide text-foreground/80">
            Official platform of the Open Source Software Club · SVIT Bengaluru
          </p>
          <div className="flex shrink-0 items-center gap-4">
            <a
              className="transition-colors hover:text-foreground"
              href="https://github.com/Open-Source-Software-Club"
              rel="noopener noreferrer"
              target="_blank"
            >
              GitHub
            </a>
            <Link className="transition-colors hover:text-foreground" href="/contact">
              Contact
            </Link>
          </div>
        </div>
      </div>

      <header
        className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur transition-shadow duration-150 data-[scrolled=true]:shadow-[var(--shadow-elevated)]"
        data-scrolled="false"
        data-site-header=""
      >
        <StickyHeaderScrollTracker />
        <div className="mx-auto flex h-[4.5rem] max-w-6xl items-center justify-between gap-4 px-5 sm:h-20 sm:px-8">
          <BrandLockup priority showSublabel size="md" />

          <DesktopNavigation />

          <div className="flex items-center gap-2">
            <ThemeToggle className="hidden sm:inline-flex" />
            <Link
              className={buttonClasses({
                variant: "outline",
                size: "sm",
                className: "hidden min-w-[5.5rem] sm:inline-flex",
              })}
              href="/login"
            >
              Sign in
            </Link>
            <Link
              className={buttonClasses({
                variant: "primary",
                size: "sm",
                className: "min-w-[5.5rem]",
              })}
              href="/join"
            >
              Join
            </Link>
            <MobileNavigation />
          </div>
        </div>
      </header>
    </>
  );
}
