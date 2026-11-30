import Link from "next/link";

const links = [
  ["About", "/about"],
  ["Projects", "/projects"],
  ["Contribute", "/contribute"],
  ["Events", "/events"],
  ["Community", "/community"],
  ["Team", "/team"],
] as const;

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
            {links.map(([label, href]) => (
              <Link className="text-[var(--muted)] transition-colors hover:text-[var(--foreground)]" href={href} key={href}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link className="rounded-md px-3 py-2 text-sm font-semibold text-[var(--muted)] transition-colors hover:text-[var(--foreground)]" href="/login">
              Sign in
            </Link>
            <Link className="rounded-md bg-[#1f6f3a] px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#238636]" href="/join">
              Join
            </Link>
          </div>
        </div>
        <nav className="flex flex-wrap gap-x-5 gap-y-2 pb-3 text-sm lg:hidden" aria-label="Mobile primary navigation">
          {links.map(([label, href]) => (
            <Link className="whitespace-nowrap text-[var(--muted)] hover:text-[var(--foreground)]" href={href} key={href}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
