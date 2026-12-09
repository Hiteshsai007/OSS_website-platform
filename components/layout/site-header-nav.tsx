"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Menu, ShieldCheck, X } from "lucide-react";
import {
  useAuthSession,
  type AuthSessionAccount,
} from "@/components/auth/auth-session-provider";
import { HeaderAuthActions } from "@/components/layout/header-auth-actions";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { cn } from "@/components/ui/cn";

export const primaryNavLinks = [
  ["About", "/about"],
  ["Projects", "/projects"],
  ["Events", "/events"],
  ["Contribute", "/contribute"],
] as const;

export const moreNavLinks = [
  ["Search", "/search"],
  ["Community", "/community"],
  ["Core team", "/team"],
  ["Achievements", "/achievements"],
  ["Leaderboard", "/leaderboard"],
  ["Sponsors", "/sponsors"],
  ["Announcements", "/announcements"],
  ["Contact", "/contact"],
] as const;

/** The step-up target `/admin` itself redirects to, kept in one place. */
const ADMIN_MFA_STEP_UP_HREF = "/dashboard/security/mfa?next=%2Fadmin";

function isRouteActive(pathname: string, href: string): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Where the Admin entry point should send this session. An eligible role that
 * has not completed MFA step-up goes straight to enrollment and returns to
 * /admin afterwards; every other session links to /admin, which re-checks the
 * database permission and redirects if the role was revoked meanwhile.
 */
export function getAdminEntryHref(account: AuthSessionAccount | null): string {
  return account?.canStepUpToAdmin === true ? ADMIN_MFA_STEP_UP_HREF : "/admin";
}

export function DesktopNavigation() {
  const pathname = usePathname() ?? "";
  const { status, account } = useAuthSession();
  const showAdmin = status === "authenticated" && account?.canAccessAdmin === true;
  const adminHref = getAdminEntryHref(account);
  const [openForPathname, setOpenForPathname] = useState<string | null>(null);
  const moreOpen = openForPathname === pathname;
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const moreMenuId = useId();
  const hasActiveMore = moreNavLinks.some(([, href]) => isRouteActive(pathname, href));

  useEffect(() => {
    if (!moreOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) {
        setOpenForPathname(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenForPathname(null);
        moreButtonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreOpen]);

  return (
    <nav className="hidden items-center gap-1 text-sm lg:flex" aria-label="Primary navigation">
      {primaryNavLinks.map(([label, href]) => {
        const active = isRouteActive(pathname, href);
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative inline-flex min-h-10 items-center rounded-md px-3 font-medium transition-colors duration-150",
              active
                ? "text-foreground"
                : "text-muted hover:bg-surface hover:text-foreground",
            )}
            href={href}
            key={href}
          >
            {label}
            {active ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-3 bottom-1 h-0.5 rounded-full bg-accent-fg"
              />
            ) : null}
          </Link>
        );
      })}

      {showAdmin ? (
        <Link
          aria-current={isRouteActive(pathname, "/admin") ? "page" : undefined}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-accent-fg/40 bg-surface px-3 font-semibold text-accent-fg transition-colors hover:border-accent-fg hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          href={adminHref}
        >
          <ShieldCheck aria-hidden="true" className="size-4" />
          Admin
        </Link>
      ) : null}

      <div className="relative" ref={moreRef}>
        <button
          aria-controls={moreMenuId}
          aria-expanded={moreOpen}
          ref={moreButtonRef}
          className={cn(
            "inline-flex min-h-10 items-center gap-1 rounded-md px-3 font-medium transition-colors duration-150",
            hasActiveMore || moreOpen
              ? "bg-surface text-foreground"
              : "text-muted hover:bg-surface hover:text-foreground",
          )}
          onClick={() => setOpenForPathname((prev) => (prev === pathname ? null : pathname))}
          type="button"
        >
          More
          <ChevronDown
            aria-hidden="true"
            className={cn("size-3.5 transition-transform duration-150", moreOpen && "rotate-180")}
          />
        </button>

        {moreOpen ? (
          <div
            className="absolute right-0 top-full z-50 mt-2 grid min-w-52 gap-1 rounded-xl border border-border bg-surface-elevated p-2 shadow-[var(--shadow-elevated)]"
            id={moreMenuId}
          >
            {moreNavLinks.map(([label, href]) => {
              const active = isRouteActive(pathname, href);
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-10 items-center justify-between rounded-md px-3 text-sm transition-colors duration-150",
                    active
                      ? "bg-surface font-semibold text-accent-fg"
                      : "text-muted hover:bg-surface hover:text-foreground",
                  )}
                  href={href}
                  key={href}
                  onClick={() => setOpenForPathname(null)}
                >
                  <span>{label}</span>
                  {active ? <span aria-hidden="true" className="size-1.5 rounded-full bg-accent-fg" /> : null}
                </Link>
              );
            })}
          </div>
        ) : null}
      </div>
    </nav>
  );
}

export function MobileNavigation() {
  const pathname = usePathname() ?? "";
  const { status, account } = useAuthSession();
  const showAdmin = status === "authenticated" && account?.canAccessAdmin === true;
  const adminHref = getAdminEntryHref(account);
  const [openForPathname, setOpenForPathname] = useState<string | null>(null);
  const open = openForPathname === pathname;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenForPathname(null);
        toggleRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        aria-controls={panelId}
        aria-expanded={open}
        aria-label={open ? "Close navigation menu" : "Open navigation menu"}
        className="inline-flex size-11 items-center justify-center rounded-md border border-border bg-surface text-foreground transition-colors duration-150 hover:border-accent-fg/50 hover:bg-surface-elevated"
        onClick={() => setOpenForPathname((prev) => (prev === pathname ? null : pathname))}
        ref={toggleRef}
        type="button"
      >
        {open ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
      </button>

      {open ? (
        <div
          className="absolute inset-x-0 top-full z-50 max-h-[calc(100dvh-4.5rem)] overflow-y-auto overscroll-contain border-b border-border bg-background px-5 pb-6 pt-4 shadow-[var(--shadow-elevated)] sm:max-h-[calc(100dvh-5rem)] sm:px-8"
          id={panelId}
        >
          <nav aria-label="Mobile navigation" className="mx-auto max-w-6xl space-y-5">
            <div>
              <p className="mb-2 font-mono text-xs uppercase tracking-widest text-muted">Explore</p>
              <ul className="grid gap-1 sm:grid-cols-2">
                {primaryNavLinks.map(([label, href]) => {
                  const active = isRouteActive(pathname, href);
                  return (
                    <li key={href}>
                      <Link
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium transition-colors",
                          active
                            ? "bg-surface text-accent-fg"
                            : "text-foreground hover:bg-surface",
                        )}
                        href={href}
                        onClick={() => setOpenForPathname(null)}
                      >
                        <span>{label}</span>
                        {active ? <span aria-hidden="true" className="size-1.5 rounded-full bg-accent-fg" /> : null}
                      </Link>
                    </li>
                  );
                })}
                {showAdmin ? (
                  <li>
                    <Link
                      aria-current={isRouteActive(pathname, "/admin") ? "page" : undefined}
                      className="flex min-h-11 items-center gap-2 rounded-md border border-accent-fg/40 bg-surface px-3 text-sm font-semibold text-accent-fg transition-colors hover:border-accent-fg hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      href={adminHref}
                      onClick={() => setOpenForPathname(null)}
                    >
                      <ShieldCheck aria-hidden="true" className="size-4" />
                      Admin
                    </Link>
                  </li>
                ) : null}
              </ul>
            </div>

            <div className="border-t border-border pt-4">
              <p className="mb-2 font-mono text-xs uppercase tracking-widest text-muted">More sections</p>
              <ul className="grid gap-1 sm:grid-cols-2">
                {moreNavLinks.map(([label, href]) => {
                  const active = isRouteActive(pathname, href);
                  return (
                    <li key={href}>
                      <Link
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center justify-between rounded-md px-3 text-sm transition-colors",
                          active
                            ? "bg-surface font-semibold text-accent-fg"
                            : "text-muted hover:bg-surface hover:text-foreground",
                        )}
                        href={href}
                        onClick={() => setOpenForPathname(null)}
                      >
                        <span>{label}</span>
                        {active ? <span aria-hidden="true" className="size-1.5 rounded-full bg-accent-fg" /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <ThemeToggle className="min-h-11" showLabel />
              <HeaderAuthActions
                onNavigate={() => setOpenForPathname(null)}
                variant="mobile"
              />
            </div>
          </nav>
        </div>
      ) : null}
    </div>
  );
}

export function StickyHeaderScrollTracker() {
  useEffect(() => {
    const header = document.querySelector("[data-site-header]");
    if (!header) return;

    function updateScrollState() {
      header?.setAttribute("data-scrolled", window.scrollY > 8 ? "true" : "false");
    }

    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    return () => window.removeEventListener("scroll", updateScrollState);
  }, []);

  return null;
}
