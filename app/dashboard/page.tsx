import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";

const links = [
  ["Profile", "/dashboard/profile"],
  ["Projects", "/dashboard/projects"],
  ["Project proposals", "/dashboard/projects/proposals"],
  ["Contributions", "/dashboard/contributions"],
  ["Events", "/dashboard/events"],
  ["Membership", "/dashboard/membership"],
  ["Notifications", "/dashboard/notifications"],
  ["Settings", "/dashboard/settings"],
  ["Privacy", "/dashboard/privacy"],
] as const;

export default function DashboardPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
        <h1 className="text-3xl font-semibold">Member dashboard</h1>
        <nav className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Member dashboard navigation">
          {links.map(([label, href]) => (
            <Link className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 font-semibold hover:border-[var(--accent)]" href={href} key={href}>{label}</Link>
          ))}
        </nav>
      </main>
    </div>
  );
}
