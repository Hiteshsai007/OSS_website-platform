import Link from "next/link";

const links = [
  ["Users", "/admin/users"],
  ["Memberships", "/admin/memberships"],
  ["Contact inquiries", "/admin/contact"],
  ["Roles", "/admin/roles"],
  ["Permissions", "/admin/permissions"],
  ["Projects", "/admin/projects"],
  ["Project proposals", "/admin/projects/proposals"],
  ["Events", "/admin/events"],
  ["Homepage content", "/admin/homepage"],
  ["Recruitment", "/admin/recruitment"],
  ["Community", "/admin/community"],
  ["Announcements", "/admin/announcements"],
  ["Sponsors", "/admin/sponsors"],
  ["Analytics", "/admin/analytics"],
  ["Audit logs", "/admin/audit-logs"],
  ["Settings", "/admin/settings"],
] as const;

export default function AdminPage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <h1 className="text-3xl font-semibold">Administration</h1>
      <nav className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Administration navigation">
        {links.map(([label, href]) => (
          <Link className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 font-semibold hover:border-[var(--accent)]" href={href} key={href}>{label}</Link>
        ))}
      </nav>
    </main>
  );
}
