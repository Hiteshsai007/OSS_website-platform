import { renderIssueDetailRoute } from "@/lib/issues/issue-detail-page";

export const instant = false;

export default async function ProjectShortcutIssueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; number: string }>;
  searchParams?: Promise<{ source?: string }>;
}) {
  const [{ slug, number }, sp] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({ source: undefined }),
  ]);

  return renderIssueDetailRoute({
    projectSlug: slug,
    rawNumber: number,
    source: sp?.source,
  });
}
