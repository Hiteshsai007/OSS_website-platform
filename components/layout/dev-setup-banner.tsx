import { Alert } from "@/components/ui/alert";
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
  if (process.env.NODE_ENV === "production" || !issue) return null;

  const { title, detail } = messages[issue];
  return (
    <aside aria-label="Local development setup notice" className={className}>
      <Alert title={title} variant="warning">
        <p className="mt-0.5 text-xs leading-5 opacity-90">{detail}</p>
      </Alert>
    </aside>
  );
}
