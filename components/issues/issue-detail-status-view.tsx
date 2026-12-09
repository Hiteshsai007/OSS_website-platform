import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { RepositoryWorkspaceShell } from "@/components/issues/repository-workspace-shell";
import { DevSetupBanner } from "@/components/layout/dev-setup-banner";
import { PageShell } from "@/components/layout/page-shell";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import type {
  IssueDetailResolutionResult,
  WorkspaceResolutionResult,
} from "@/lib/issues/live-workspace-fallback";
import type { RepositoryWorkspaceContext } from "@/lib/issues/repository-service";

export type IssueDetailFailure =
  | Exclude<WorkspaceResolutionResult, { ok: true }>
  | Exclude<IssueDetailResolutionResult, { ok: true }>;

function safeGitHubIssueUrl(
  repoHtmlUrl: string | null | undefined,
  issueNumber: number,
): string | null {
  if (!repoHtmlUrl || !Number.isInteger(issueNumber) || issueNumber <= 0) return null;
  try {
    const parsed = new URL(repoHtmlUrl);
    if (
      parsed.protocol !== "https:" ||
      (parsed.hostname !== "github.com" && parsed.hostname !== "www.github.com")
    ) {
      return null;
    }
    const base = parsed.toString().replace(/\/+$/, "");
    return `${base}/issues/${issueNumber}`;
  } catch {
    return null;
  }
}

function formatRateLimitWindow(
  retryAfterSeconds?: number | null,
  rateLimitResetAt?: string | null,
): string | null {
  if (typeof retryAfterSeconds === "number" && retryAfterSeconds > 0) {
    return retryAfterSeconds >= 60
      ? `Try again in about ${Math.ceil(retryAfterSeconds / 60)} minute(s).`
      : `Try again in about ${retryAfterSeconds} second(s).`;
  }
  if (rateLimitResetAt) {
    const resetDate = new Date(rateLimitResetAt);
    if (!Number.isNaN(resetDate.getTime())) {
      return `Rate limit resets at ${resetDate.toUTCString()}.`;
    }
  }
  return null;
}

export function IssueDetailStatusView({
  projectSlug,
  issueNumber,
  failure,
  workspace,
  isAuthenticated,
}: {
  projectSlug: string;
  issueNumber: number;
  failure: IssueDetailFailure;
  workspace?: RepositoryWorkspaceContext;
  isAuthenticated?: boolean;
}) {
  if (failure.reason === "missing_config") {
    const isSecretConfig =
      failure.configScope === "secret_client" ||
      (failure.configScope === undefined && Boolean(workspace));

    if (isSecretConfig) {
      const backHref = workspace
        ? `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}/issues`
        : `/projects/${projectSlug}`;
      const backLabel = workspace ? "Back to repository issues" : "Back to project";
      const secretAlert = (
        <Alert
          title={
            workspace
              ? "Unable to verify issue privacy safeguards"
              : "Unable to verify repository privacy safeguards"
          }
          variant="warning"
        >
          <p className="text-sm">
            Configure the server-side <code>SUPABASE_SECRET_KEY</code> (for example by running{" "}
            <code>pnpm setup:local</code> or configuring <code>.env.local</code>) so private,
            archived, and confidential repository safeguards can be verified before falling back to
            GitHub for issue #{issueNumber}. This is a missing server-side secret configuration,
            not a missing GitHub issue.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={backHref}>
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              {backLabel}
            </Link>
            <Link className={buttonClasses({ variant: "primary", size: "sm" })} href="/projects">
              Explore projects
            </Link>
          </div>
        </Alert>
      );

      if (workspace) {
        return (
          <RepositoryWorkspaceShell activeTab="issues" workspace={workspace}>
            {secretAlert}
          </RepositoryWorkspaceShell>
        );
      }

      return (
        <PageShell
          backHref="/projects"
          backLabel="Back to projects"
          description="Server-side Supabase secret configuration is required to enforce privacy safeguards before public GitHub fallback."
          eyebrow="Configuration required"
          title="Server-side database secret is missing"
        >
          <div className="mt-6">{secretAlert}</div>
        </PageShell>
      );
    }

    return (
      <PageShell
        backHref="/projects"
        backLabel="Back to projects"
        description="The issue tracker requires public Supabase client configuration before it can resolve repository workspaces or synchronized issues."
        eyebrow="Configuration required"
        title="Database configuration is missing"
      >
        <div className="mt-6 space-y-4">
          <DevSetupBanner className="" issue="missing_env" />
          <Alert title="Unable to resolve repository workspace" variant="warning">
            <p className="text-sm">
              Configure <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
              <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> (for example by running{" "}
              <code>pnpm setup:local</code> or configuring <code>.env.local</code>) to load
              issue #{issueNumber}. This is a missing database configuration, not a missing
              GitHub issue.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link className={buttonClasses({ variant: "primary", size: "sm" })} href="/projects">
                Explore projects
              </Link>
              <Link className={buttonClasses({ variant: "outline", size: "sm" })} href="/">
                Return home
              </Link>
            </div>
          </Alert>
        </div>
      </PageShell>
    );
  }

  if (failure.reason === "db_error") {
    const setupIssue = failure.setupIssue ?? null;
    const backHref = workspace
      ? `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}/issues`
      : `/projects/${projectSlug}`;
    const backLabel = workspace ? "Back to repository issues" : "Back to project";

    const content = (
      <div className="space-y-4">
        <DevSetupBanner className="" issue={setupIssue} />
        <Alert title="Database query failed" variant="error">
          <p className="text-sm">
            We encountered an operational database error while loading issue #{issueNumber}.
            This does not mean the issue or repository workspace is missing—please try again
            shortly or check database connectivity and applied migrations.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={backHref}>
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              {backLabel}
            </Link>
            <Link className={buttonClasses({ variant: "secondary", size: "sm" })} href="/projects">
              Explore projects
            </Link>
          </div>
        </Alert>
      </div>
    );

    if (workspace) {
      return (
        <RepositoryWorkspaceShell activeTab="issues" workspace={workspace}>
          {content}
        </RepositoryWorkspaceShell>
      );
    }

    return (
      <PageShell
        backHref="/projects"
        backLabel="Back to projects"
        description="An operational database failure prevented resolving this repository workspace or issue."
        eyebrow="Database error"
        title="Unable to load issue workspace"
      >
        <div className="mt-6">{content}</div>
      </PageShell>
    );
  }

  if (failure.reason === "forbidden" || failure.reason === "github_inaccessible") {
    const viewerAuthenticated =
      isAuthenticated ??
      (workspace ? Boolean(workspace.viewer.userId) : undefined) ??
      ("isAuthenticated" in failure ? Boolean(failure.isAuthenticated) : false);
    return (
      <PageShell
        backHref={`/projects/${projectSlug}`}
        backLabel="Back to project"
        description="This repository or issue is private or restricted and cannot be accessed with your current permissions."
        eyebrow="Access restricted"
        title="Repository or issue is inaccessible"
      >
        <Alert className="mt-6" title="Private or inaccessible repository" variant="warning">
          <p className="text-sm">
            Issue #{issueNumber} cannot be displayed because the repository is private,
            inaccessible on GitHub, or requires project contributor or maintainer authorization.
            No private repository details are exposed here.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {!viewerAuthenticated ? (
              <Link className={buttonClasses({ variant: "primary", size: "sm" })} href="/login">
                Sign in
              </Link>
            ) : null}
            <Link
              className={buttonClasses({ variant: "outline", size: "sm" })}
              href={`/projects/${projectSlug}`}
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              Back to project
            </Link>
          </div>
        </Alert>
      </PageShell>
    );
  }

  if (failure.reason === "private_unsynced" && workspace) {
    const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;
    return (
      <RepositoryWorkspaceShell activeTab="issues" workspace={workspace}>
        <Alert title="Private repository synchronization required" variant="info">
          <p className="text-sm">
            Issue #{issueNumber} is not available in the synchronized database for this private
            repository yet. Private repository issues are never fetched via unauthenticated
            public GitHub requests and appear once repository synchronization completes.
          </p>
          <div className="mt-4">
            <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={`${baseHref}/issues`}>
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              Back to repository issues
            </Link>
          </div>
        </Alert>
      </RepositoryWorkspaceShell>
    );
  }

  const publicRepoUrl =
    workspace && !workspace.repository.is_private && workspace.project.visibility === "public"
      ? workspace.repository.html_url
      : "publicRepoHtmlUrl" in failure
        ? failure.publicRepoHtmlUrl
        : null;
  const externalIssueUrl = safeGitHubIssueUrl(publicRepoUrl, issueNumber);
  const backHref = workspace
    ? `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}/issues`
    : `/projects/${projectSlug}`;
  const backLabel = workspace ? "Back to repository issues" : "Back to project";

  if (failure.reason === "github_rate_limited") {
    const resetHint = formatRateLimitWindow(
      failure.retryAfterSeconds,
      failure.rateLimitResetAt,
    );
    const alertNode = (
      <Alert title="GitHub API rate limit reached" variant="warning">
        <p className="text-sm">
          We could not fetch issue #{issueNumber} from GitHub right now because the GitHub API
          rate limit was exceeded. This does not mean the issue is missing.
          {resetHint ? ` ${resetHint}` : " Please wait a moment and reload this page."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {externalIssueUrl ? (
            <a
              className={buttonClasses({ variant: "primary", size: "sm" })}
              href={externalIssueUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              View on GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
          ) : null}
          <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={backHref}>
            <ArrowLeft aria-hidden="true" className="size-3.5" />
            {backLabel}
          </Link>
        </div>
      </Alert>
    );

    if (workspace) {
      return (
        <RepositoryWorkspaceShell activeTab="issues" workspace={workspace}>
          {alertNode}
        </RepositoryWorkspaceShell>
      );
    }

    return (
      <PageShell
        backHref={`/projects/${projectSlug}`}
        backLabel="Back to project"
        description="GitHub temporarily rate-limited live issue retrieval for this repository."
        eyebrow="Rate limited"
        title={`Issue #${issueNumber} is temporarily unavailable`}
      >
        <div className="mt-6">{alertNode}</div>
      </PageShell>
    );
  }

  const unavailableNode = (
    <Alert title="GitHub is temporarily unavailable" variant="warning">
      <p className="text-sm">
        GitHub could not be reached or returned a temporary server error while loading issue #
        {issueNumber}. Please try again in a few moments.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {externalIssueUrl ? (
          <a
            className={buttonClasses({ variant: "primary", size: "sm" })}
            href={externalIssueUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            View on GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </a>
        ) : null}
        <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={backHref}>
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          {backLabel}
        </Link>
      </div>
    </Alert>
  );

  if (workspace) {
    return (
      <RepositoryWorkspaceShell activeTab="issues" workspace={workspace}>
        {unavailableNode}
      </RepositoryWorkspaceShell>
    );
  }

  return (
    <PageShell
      backHref={`/projects/${projectSlug}`}
      backLabel="Back to project"
      description="GitHub did not respond in time or returned a temporary error while loading this issue."
      eyebrow="Temporary unavailability"
      title={`Unable to load issue #${issueNumber} right now`}
    >
      <div className="mt-6">{unavailableNode}</div>
    </PageShell>
  );
}
