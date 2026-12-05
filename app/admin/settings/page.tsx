import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlatformSettingsAdminClient } from "@/app/admin/settings/platform-settings-client";
import { Alert } from "@/components/ui/alert";
import { requirePlatformSettingsManager } from "@/lib/auth/require-platform-settings-manager";
import { getPlatformSettingsConsoleData } from "@/lib/platform-settings";

export const instant = false;

export const metadata: Metadata = {
  title: "Platform Settings",
};

function parsePageParam(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export default async function AdminPlatformSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  await requirePlatformSettingsManager();

  const sp = await searchParams;
  const historyPage = parsePageParam(sp.page);
  const data = await getPlatformSettingsConsoleData({ historyPage });

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent-fg">
            President governance
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-foreground">Platform settings</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Configure operational policies, community edit windows, contribution scoring weights,
            and adaptive abuse protection without redeploying code. Every change is versioned and
            recorded in the immutable audit log.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
            href="/admin/audit-logs"
          >
            View audit logs
          </Link>
          <Link
            className="inline-flex items-center rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
            href="/admin"
          >
            Back to admin
          </Link>
        </div>
      </header>

      {data.loadError ? (
        <div className="mb-6">
          <Alert variant="error">{data.loadError}</Alert>
        </div>
      ) : null}

      {data.settings.length > 0 ? (
        <PlatformSettingsAdminClient
          history={data.history}
          historyPagination={data.historyPagination}
          settings={data.settings}
        />
      ) : !data.loadError ? (
        <Alert variant="warning">
          No platform settings records were returned. Ensure database migrations are up to date.
        </Alert>
      ) : null}
    </main>
  );
}
