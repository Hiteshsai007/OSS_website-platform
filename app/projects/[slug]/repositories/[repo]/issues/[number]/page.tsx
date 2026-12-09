import { renderIssueDetailRoute } from "@/lib/issues/issue-detail-page";

export const instant = false;

export default async function RepositoryIssueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; repo: string; number: string }>;
  searchParams?: Promise<{ source?: string }>;
}) {
  const [{ slug, repo, number }, sp] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({ source: undefined }),
  ]);

  return renderIssueDetailRoute({
    projectSlug: slug,
    repoSlug: repo,
    rawNumber: number,
    source: sp?.source,
  });
}
