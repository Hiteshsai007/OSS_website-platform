import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getFooterSocialLinks } from "@/lib/social-links";

export default async function ProjectDetailLoading() {
  const socialLinks = await getFooterSocialLinks();
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8" id="main" tabIndex={-1}>
        <p className="sr-only" role="status">
          Loading project details…
        </p>
        <div className="border-b border-border pb-8">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="mt-3 h-10 w-96 max-w-full" />
          <Skeleton className="mt-3 h-5 w-[30rem] max-w-full" />
        </div>
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="space-y-6">
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </main>
      <SiteFooter socialLinks={socialLinks} />
    </div>
  );
}
