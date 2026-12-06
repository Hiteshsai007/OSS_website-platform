import Link from "next/link";
import { Search } from "lucide-react";
import { BrandLockup } from "@/components/brand/brand-lockup";
import { HeaderAuthActions } from "@/components/layout/header-auth-actions";
import {
  DesktopNavigation,
  MobileNavigation,
  StickyHeaderScrollTracker,
} from "@/components/layout/site-header-nav";
import { ThemeToggle } from "@/components/layout/theme-toggle";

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
            <Link
              aria-label="Search platform"
              className="inline-flex size-10 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors duration-150 hover:border-foreground/40 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              href="/search"
              title="Search"
            >
              <Search aria-hidden="true" className="size-4" />
            </Link>
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              <HeaderAuthActions variant="desktop" />
            </div>
            <MobileNavigation />
          </div>
        </div>
      </header>
    </>
  );
}
