import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const primaryLinks = [
  ["About", "/about"],
  ["Projects", "/projects"],
  ["Events", "/events"],
  ["Contribute", "/contribute"],
] as const;

const moreLinks = [
  ["Community", "/community"],
  ["Core team", "/team"],
  ["Achievements", "/achievements"],
  ["Leaderboard", "/leaderboard"],
  ["Sponsors", "/sponsors"],
  ["Contact", "/contact"],
] as const;

function MoreNavigation() {
  return (
    <details className="group relative">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-[var(--muted)] transition-colors hover:text-[var(--foreground)] [&::-webkit-details-marker]:hidden">
        More <ChevronDown aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="absolute right-0 top-full z-50 mt-3 grid min-w-48 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-xl">
        {moreLinks.map(([label, href]) => (
          <Link className="rounded-md px-3 py-2 text-sm text-[var(--muted)] hover:bg-[var(--background)] hover:text-[var(--foreground)]" href={href} key={href}>
            {label}
          </Link>
        ))}
      </div>
    </details>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--background)]/95 backdrop-blur">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="flex h-16 items-center justify-between">
          <Link className="flex items-center gap-3 font-semibold" href="/" aria-label="OSS Club home">
            <span className="grid size-9 place-items-center rounded-md border border-[var(--border)] font-mono text-xs text-[#56d364]">OSS</span>
            <span className="hidden sm:inline">OSS Club</span>
          </Link>
          <nav className="hidden items-center gap-5 text-sm lg:flex" aria-label="Primary navigation">
            {primaryLinks.map(([label, href]) => (
              <Link className="text-[var(--muted)] transition-colors hover:text-[var(--foreground)]" href={href} key={href}>
                {label}
              </Link>
            ))}
            <MoreNavigation />
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link className="rounded-md px-3 py-2 text-sm font-semibold text-[var(--muted)] transition-colors hover:text-[var(--foreground)]" href="/login">
              Sign in
            </Link>
            <Link className="rounded-md bg-[#1f6f3a] px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#238636]" href="/join">
              Join
            </Link>
          </div>
        </div>
        <nav className="flex flex-wrap gap-x-5 gap-y-2 pb-3 text-sm lg:hidden" aria-label="Mobile primary navigation">
          {primaryLinks.map(([label, href]) => (
            <Link className="whitespace-nowrap text-[var(--muted)] hover:text-[var(--foreground)]" href={href} key={href}>
              {label}
            </Link>
          ))}
          <MoreNavigation />
        </nav>
      </div>
    </header>
  );
}
