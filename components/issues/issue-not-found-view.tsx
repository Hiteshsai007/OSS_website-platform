import Link from "next/link";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { buttonClasses } from "@/components/ui/button";
import { getFooterSocialLinks } from "@/lib/social-links";

export async function IssueNotFoundView() {
  const socialLinks = await getFooterSocialLinks();
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main
        className="mx-auto grid w-full max-w-3xl flex-1 place-items-center px-5 py-16 text-center sm:px-8"
        id="main"
        tabIndex={-1}
      >
        <div>
          <p className="font-mono text-sm font-medium text-accent-fg">404 / issue not found</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            This issue is not available
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-muted">
            The issue number may not exist, may belong to a pull request rather than an issue, or
            the repository workspace could not be found.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link className={buttonClasses({ variant: "primary", size: "md" })} href="/projects">
              Explore projects
            </Link>
            <Link className={buttonClasses({ variant: "secondary", size: "md" })} href="/contribute">
              Browse open issues
            </Link>
            <Link className={buttonClasses({ variant: "outline", size: "md" })} href="/">
              Return home
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter socialLinks={socialLinks} />
    </div>
  );
}
