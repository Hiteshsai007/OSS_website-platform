import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getFooterSocialLinks } from "@/lib/social-links";

export default async function ProjectsLoading() {
  const socialLinks = await getFooterSocialLinks();
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8" id="main" tabIndex={-1}>
        <p className="sr-only" role="status">
          Loading open-source projects…
        </p>
        <div className="border-b border-border pb-8">
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="mt-3 h-5 w-[34rem] max-w-full" />
        </div>
        <div className="mt-8 space-y-8">
          <Skeleton className="h-20 rounded-xl" />
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton className="h-36 rounded-xl" key={index} />
            ))}
          </div>
        </div>
      </main>
      <SiteFooter socialLinks={socialLinks} />
    </div>
  );
}
