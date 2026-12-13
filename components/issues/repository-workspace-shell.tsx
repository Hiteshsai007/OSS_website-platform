import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  GitBranch,
  GitPullRequest,
  KanbanSquare,
  ListChecks,
  Map as MapIcon,
  Plus,
  Settings,
} from "lucide-react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import type { RepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import { getFooterSocialLinks } from "@/lib/social-links";

export type WorkspaceTabKey =
  | "overview"
  | "issues"
  | "pulls"
  | "new"
  | "board"
  | "roadmap"
  | "reports"
  | "settings";

export async function RepositoryWorkspaceShell({
  workspace,
  activeTab,
  children,
}: {
  workspace: RepositoryWorkspaceContext;
  activeTab: WorkspaceTabKey;
  children: ReactNode;
}) {
  const socialLinks = await getFooterSocialLinks();
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;
  const navItems: Array<{ key: WorkspaceTabKey; label: string; href: string; icon: typeof ListChecks }> = [
    { key: "overview", label: "Overview", href: baseHref, icon: GitBranch },
    { key: "issues", label: "Issues", href: `${baseHref}/issues`, icon: ListChecks },
    { key: "pulls", label: "Pull Requests", href: `${baseHref}/pulls`, icon: GitPullRequest },
    { key: "board", label: "Board", href: `${baseHref}/board`, icon: KanbanSquare },
    { key: "roadmap", label: "Roadmap", href: `${baseHref}/roadmap`, icon: MapIcon },
    { key: "reports", label: "Reports", href: `${baseHref}/reports`, icon: BarChart3 },
    ...(workspace.viewer.isMaintainer
      ? [{ key: "settings" as const, label: "Settings", href: `${baseHref}/settings`, icon: Settings }]
      : []),
  ];

  const githubAuth = workspace.viewer.githubAuth;
  const needsGitHubLink = Boolean(workspace.viewer.userId && githubAuth && !githubAuth.linkedGitHubAccountId);
  const needsGitHubAppAuth = Boolean(
    workspace.viewer.userId &&
      githubAuth &&
      githubAuth.configured &&
      githubAuth.linkedGitHubAccountId &&
      !githubAuth.authorized,
  );

  const isVirtualRepo = workspace.repository.id.startsWith("live:");

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8" id="main" tabIndex={-1}>
        <div className="border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-muted">
              <Link className="hover:text-foreground" href="/projects">
                Projects
              </Link>
              <span>/</span>
              <Link className="hover:text-foreground" href={`/projects/${workspace.project.slug}`}>
                {workspace.project.title}
              </Link>
              <span>/</span>
              <span className="font-semibold text-foreground">{workspace.repository.full_name}</span>
            </nav>

            <div className="flex flex-wrap items-center gap-2">
              {workspace.repositories.length > 1 ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-mono text-muted">Repo:</span>
                  {workspace.repositories.map((repo) => (
                    <Link
                      className={cn(
                        "rounded border px-2 py-0.5 font-mono transition-colors",
                        repo.id === workspace.repository.id
                          ? "border-accent-fg/60 bg-accent/10 text-accent-fg"
                          : "border-border bg-surface text-muted hover:text-foreground",
                      )}
                      href={`/projects/${workspace.project.slug}/repositories/${repo.slug}/${activeTab === "pulls" ? "pulls" : "issues"}`}
                      key={repo.id}
                    >
                      {repo.name}
                    </Link>
                  ))}
                </div>
              ) : null}

              <Badge
                tone={
                  workspace.repository.last_sync_status === "healthy"
                    ? "success"
                    : workspace.repository.last_sync_status === "error"
                      ? "danger"
                      : "neutral"
                }
              >
                {workspace.repository.last_sync_status === "healthy" ? (
                  <CheckCircle2 aria-hidden="true" className="size-3" />
                ) : (
                  <AlertCircle aria-hidden="true" className="size-3" />
                )}
                Sync: {workspace.repository.last_sync_status}
              </Badge>

              {workspace.repository.html_url ? (
                <a
                  className={buttonClasses({ variant: "outline", size: "sm" })}
                  href={workspace.repository.html_url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  GitHub <ArrowUpRight aria-hidden="true" className="size-3.5" />
                </a>
              ) : null}

              {isVirtualRepo ? (
                workspace.repository.html_url ? (
                  <a
                    className={buttonClasses({ variant: "primary", size: "sm" })}
                    href={`${workspace.repository.html_url}/issues/new`}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                    New Issue on GitHub
                  </a>
                ) : null
              ) : workspace.viewer.userId ? (
                <Link className={buttonClasses({ variant: "primary", size: "sm" })} href={`${baseHref}/issues/new`}>
                  <Plus aria-hidden="true" className="size-3.5" />
                  New Issue
                </Link>
              ) : (
                <Link className={buttonClasses({ variant: "secondary", size: "sm" })} href="/login">
                  Sign in to report
                </Link>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {workspace.repository.name} Issue Tracker
              </h1>
              {workspace.repository.description ? (
                <p className="mt-1 max-w-3xl text-sm text-muted">{workspace.repository.description}</p>
              ) : null}
            </div>
          </div>

          {(needsGitHubLink || needsGitHubAppAuth) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning-fg">
              <span>
                {needsGitHubLink
                  ? "Link your GitHub account in Profile & GitHub to attribute issues and comments to your GitHub handle."
                  : "Authorize GitHub App write access to create or update public GitHub issues directly from the website."}
              </span>
              {needsGitHubLink ? (
                <Link className={buttonClasses({ variant: "outline", size: "sm" })} href="/dashboard/profile">
                  Link GitHub account
                </Link>
              ) : (
                <a
                  className={buttonClasses({ variant: "outline", size: "sm" })}
                  href={`/api/github/app/authorize?returnTo=${encodeURIComponent(`${baseHref}/issues`)}`}
                >
                  Authorize GitHub App writes
                </a>
              )}
            </div>
          )}

          <nav aria-label="Repository workspace navigation" className="mt-4 flex flex-wrap gap-1 border-t border-border pt-3">
            {navItems.map(({ key, label, href, icon: Icon }) => {
              const active = activeTab === key;
              return (
                <Link
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-accent-fg/50 bg-accent/10 text-foreground"
                      : "border-transparent text-muted hover:border-border hover:bg-surface hover:text-foreground",
                  )}
                  href={href}
                  key={key}
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="mt-6">{children}</div>
      </main>
      <SiteFooter socialLinks={socialLinks} />
    </div>
  );
}
