import { NextResponse, type NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { getRepositoryReportData, serializeIssuesToCsv } from "@/lib/issues/reports";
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

  const { issues, report } = await getRepositoryReportData(supabase, repositoryId);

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
