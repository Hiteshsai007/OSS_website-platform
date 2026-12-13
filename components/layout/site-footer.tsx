import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { GuestOnly } from "@/components/auth/guest-only";
import { BrandLockup } from "@/components/brand/brand-lockup";
import {
  socialLinkPlatformLabels,
  type PublicSocialLink,
} from "@/lib/social-link-schema";

const footerGroups = [
  {
    title: "Discover",
    links: [
      ["About the club", "/about"],
      ["Projects", "/projects"],
      ["Events", "/events"],
      ["Announcements", "/announcements"],
    ],
  },
  {
    title: "Get involved",
    links: [
      ["Contribute", "/contribute"],
      ["Join the club", "/join"],
      ["Core team", "/team"],
      ["Recruitment", "/recruitment"],
    ],
  },
  {
    title: "More",
    links: [
      ["Community", "/community"],
      ["Sponsors", "/sponsors"],
      ["Achievements", "/achievements"],
      ["Leaderboard", "/leaderboard"],
      ["FAQs", "/faq"],
      ["Contact", "/contact"],
    ],
  },
] as const;

export function SiteFooter({
  socialLinks = [],
}: {
  socialLinks?: PublicSocialLink[];
} = {}) {
  return (
    <footer className="mt-auto border-t border-border bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.5fr_repeat(3,1fr)]">
        <div>
          <BrandLockup showSublabel size="sm" />
          <p className="mt-4 max-w-xs text-sm leading-6 text-muted">
            The official Open Source Software Club of Sai Vidya Institute of Technology, Bengaluru.
          </p>
          <GuestOnly>
            <div className="mt-5 flex flex-wrap gap-4 text-sm">
              <Link className="inline-flex min-h-10 items-center font-medium text-accent-fg hover:underline" href="/login">
                Sign in
              </Link>
              <Link className="inline-flex min-h-10 items-center font-medium text-muted hover:text-foreground" href="/register">
                Create account
              </Link>
            </div>
          </GuestOnly>
        </div>

        {footerGroups.map((group) => (
          <nav aria-label={group.title} key={group.title}>
            <h2 className="font-mono text-xs font-medium uppercase tracking-widest text-muted">
              {group.title}
            </h2>
            <ul className="mt-4 space-y-1.5">
              {group.links.map(([label, href]) => (
                <li key={href}>
                  <Link
                    className="inline-flex min-h-10 items-center text-sm text-muted transition-colors duration-150 hover:text-foreground hover:underline sm:min-h-8"
                    href={href}
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>Building and learning in the open · OSS Club SVIT</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {socialLinks.map((link) => (
              <a
                className="inline-flex min-h-10 w-fit items-center gap-1.5 transition-colors hover:text-foreground hover:underline sm:min-h-0"
                href={link.url}
                key={link.platform}
                rel="noopener noreferrer"
                target="_blank"
              >
                {socialLinkPlatformLabels[link.platform]}
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </a>
            ))}
            <a
              className="inline-flex min-h-10 w-fit items-center gap-1.5 transition-colors hover:text-foreground hover:underline sm:min-h-0"
              href="https://github.com/Open-Source-Software-Club/OSS_website"
              rel="noopener noreferrer"
              target="_blank"
            >
              View the website source on GitHub
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
