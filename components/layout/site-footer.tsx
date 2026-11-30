import Link from "next/link";

const footerGroups = [
  {
    title: "Discover",
    links: [
      ["About the club", "/about"],
      ["Projects", "/projects"],
      ["Events", "/events"],
    ],
  },
  {
    title: "Get involved",
    links: [
      ["Contribute", "/contribute"],
      ["Join the club", "/join"],
      ["Core team", "/team"],
    ],
  },
  {
    title: "More",
    links: [
      ["Community", "/community"],
      ["Sponsors", "/sponsors"],
      ["Achievements", "/achievements"],
      ["Leaderboard", "/leaderboard"],
      ["Contact", "/contact"],
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-10 sm:px-8 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Link className="inline-flex items-center gap-3 font-semibold" href="/" aria-label="OSS Club home">
            <span className="grid size-9 place-items-center rounded-md border border-[var(--border)] font-mono text-xs text-[#56d364]">
              OSS
            </span>
            <span>OSS Club</span>
          </Link>
          <p className="mt-4 max-w-xs text-sm leading-6 text-[var(--muted)]">
            An open-source community at Sai Vidya Institute of Technology, Bengaluru.
          </p>
        </div>

        {footerGroups.map((group) => (
          <nav aria-label={group.title} key={group.title}>
            <h2 className="text-sm font-semibold">{group.title}</h2>
            <ul className="mt-4 space-y-3">
              {group.links.map(([label, href]) => (
                <li key={href}>
                  <Link className="text-sm text-[var(--muted)] transition-colors hover:text-[var(--foreground)]" href={href}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-[var(--border)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-4 text-xs text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>Building and learning in the open.</p>
          <a
            className="w-fit hover:text-[var(--foreground)]"
            href="https://github.com/Open-Source-Software-Club/OSS_website"
            rel="noopener noreferrer"
            target="_blank"
          >
            View the website source on GitHub
          </a>
        </div>
      </div>
    </footer>
  );
}
