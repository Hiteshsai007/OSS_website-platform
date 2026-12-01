import { AlertTriangle } from "lucide-react";
import type { PublicSetupIssue } from "@/lib/supabase/public-fallback";

const messages: Record<PublicSetupIssue, { title: string; detail: string }> = {
  missing_env: {
    title: "Local development notice: Supabase is not configured",
    detail:
      "Showing empty public data because .env.local does not define NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Run `pnpm setup:local` (with Docker) or configure a Supabase project in .env.local.",
  },
  missing_schema: {
    title: "Local development notice: database migrations have not been applied",
    detail:
      "The configured Supabase project is missing one or more public tables or RPCs. Run `pnpm db:reset` for local Supabase or push `supabase/migrations/` to your remote project.",
  },
  unreachable: {
    title: "Local development notice: Supabase could not be reached",
    detail:
      "Showing empty public data because the configured Supabase URL is unreachable. Start the local stack with `pnpm db:start` or check NEXT_PUBLIC_SUPABASE_URL in .env.local.",
  },
};

export function DevSetupBanner({
  issue,
  className = "mx-auto mt-6 max-w-6xl px-5 sm:px-8",
}: {
  issue: PublicSetupIssue | null | undefined;
  className?: string;
}) {
  if (!issue) return null;

  const { title, detail } = messages[issue];
  return (
    <aside
      aria-label="Local development setup notice"
      className={className}
      role="status"
    >
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-[var(--foreground)]">
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-500" />
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-1 text-xs leading-5 text-[var(--muted)]">{detail}</p>
        </div>
      </div>
    </aside>
  );
}
