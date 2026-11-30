import Link from "next/link";

const links = [
  ["Projects", "/projects"],
  ["Contribute", "/contribute"],
  ["Events", "/events"],
  ["Community", "/community"],
  ["Team", "/team"],
  ["Join", "/join"],
] as const;

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--background)]/95 backdrop-blur">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="flex h-16 items-center justify-between">
          <Link className="flex items-center gap-3 font-semibold" href="/" aria-label="OSS Club home">
            <span className="grid size-8 place-items-center rounded-md border border-[var(--border)] font-mono text-xs text-[#56d364]">OSS</span>
            <span className="hidden sm:inline">OSS Club</span>
          </Link>
          <nav className="hidden items-center gap-6 text-sm md:flex" aria-label="Primary navigation">
            {links.map(([label, href]) => (
              <Link className="text-[var(--muted)] transition-colors hover:text-[var(--foreground)]" href={href} key={href}>{label}</Link>
            ))}
          </nav>
          <Link className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface)]" href="/login">Sign in</Link>
        </div>
        <nav className="flex gap-5 overflow-x-auto pb-3 text-sm md:hidden" aria-label="Mobile primary navigation">
          {links.map(([label, href]) => (
            <Link className="whitespace-nowrap text-[var(--muted)] hover:text-[var(--foreground)]" href={href} key={href}>{label}</Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
