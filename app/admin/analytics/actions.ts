"use server";

import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getPermissionDecisions } from "@/lib/auth/permissions";

const exportLogSchema = z.object({
  report_kind: z.string().min(1).max(60),
  filters: z.record(z.string(), z.string()).optional(),
  row_count: z.coerce.number().int().min(0),
});

export type AnalyticsExportState = {
  status: "idle" | "success" | "error";
  message?: string;
};

/**
 * Audited CSV export (PRD §29.3: all sensitive exports must be audited).
 * The `log_analytics_export` RPC re-checks `analytics.view` in the database,
 * so the audit record cannot be bypassed by a client that skips this action.
 */
export async function logAnalyticsExportAction(
  _previousState: AnalyticsExportState,
  formData: FormData,
): Promise<AnalyticsExportState> {
  const filters: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("filter_") && typeof value === "string") {
      filters[key.slice("filter_".length)] = value;
    }
  }

  const parsed = exportLogSchema.safeParse({
    report_kind: formData.get("report_kind"),
    row_count: formData.get("row_count"),
    filters,
  });
  if (!parsed.success) {
    return { status: "error", message: "Invalid export request." };
  }

  const supabase = await requireVerifiedUser();
  const permissions = await getPermissionDecisions(supabase, ["analytics.view"]);
  if (!permissions["analytics.view"]) {
    return {
      status: "error",
      message: "You do not have permission to export analytics.",
    };
  }

  const { error } = await supabase.rpc("log_analytics_export", {
    p_report_kind: parsed.data.report_kind,
    p_filters: parsed.data.filters ?? {},
    p_row_count: parsed.data.row_count,
  });

  if (error) {
    return {
      status: "error",
      message: "The export could not be audited. The download was blocked.",
    };
  }

  return { status: "success", message: "Export audited." };
}
