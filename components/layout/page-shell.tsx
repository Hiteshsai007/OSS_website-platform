import type { ReactNode } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

export function PageShell({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-14 sm:px-8">
        <header className="border-b border-[var(--border)] pb-8">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-3 max-w-2xl text-[var(--muted)]">{description}</p>
        </header>
        {children ?? (
          <div className="mt-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
            <p className="font-mono text-sm text-[var(--muted)]">No records published.</p>
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
