import { NextResponse, type NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import {
  getRepositoryWorkspaceWithFallback,
  listAllRepositoryIssuesWithCounts,
} from "@/lib/issues/live-workspace-fallback";
import {
  buildRepositoryReportSummary,
  getRepositoryReportData,
  serializeIssuesToCsv,
} from "@/lib/issues/reports";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ repositoryId: string }> },
) {
  const { repositoryId } = await context.params;
  const format = request.nextUrl.searchParams.get("format");
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return apiError("SERVICE_UNAVAILABLE", "Database service is not configured.", 503);
  }

  const { data: canExportReports } = await supabase.rpc("has_permission", {
    required_permission: "issues.export_reports",
  });
  if (!canExportReports) {
    return apiError(
      "FORBIDDEN",
      "You do not have permission to export repository issue reports.",
      403,
    );
  }

  // Resolve repository & project metadata so unsynced public repositories export the same
  // merged live + DB issue dataset shown on the reports page.
  const isVirtualRepo = repositoryId.startsWith("live:");
  let workspace = null;
  if (isVirtualRepo) {
    const projectId = repositoryId.slice("live:".length);
    const { data: projectRow } = await supabase
      .from("projects")
      .select("slug")
      .eq("id", projectId)
      .maybeSingle();
    if (projectRow?.slug) {
      workspace = await getRepositoryWorkspaceWithFallback(supabase, projectRow.slug);
    }
  } else {
    const { data: repoRow } = await supabase
      .from("project_repositories")
      .select("slug, project:projects(slug)")
      .eq("id", repositoryId)
      .maybeSingle();
    const projectRel = Array.isArray(repoRow?.project) ? repoRow?.project[0] : repoRow?.project;
    if (repoRow?.slug && projectRel?.slug) {
      workspace = await getRepositoryWorkspaceWithFallback(supabase, projectRel.slug, repoRow.slug);
    }
  }

  const dbData = isVirtualRepo ? null : await getRepositoryReportData(supabase, repositoryId);
  const needsLiveMerge =
    Boolean(workspace) &&
    !workspace?.repository.is_private &&
    (isVirtualRepo ||
      !workspace?.repository.github_last_synced_at ||
      (dbData && dbData.issues.length === 0));

  let issues = dbData?.issues ?? [];
  let report = dbData?.report ?? buildRepositoryReportSummary([], []);

  if (workspace && needsLiveMerge) {
    const liveList = await listAllRepositoryIssuesWithCounts(supabase, workspace, {
      status: "all",
    });
    issues = liveList.issues;
    report = buildRepositoryReportSummary(
      liveList.issues,
      workspace.milestones.map((m) => ({
        id: m.id,
        title: m.title,
        state: m.state,
        due_on: m.due_on,
      })),
    );
  }

  if (format === "csv") {
    const csv = serializeIssuesToCsv(issues);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="repository-${repositoryId}-issues.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return apiSuccess({ report });
}
