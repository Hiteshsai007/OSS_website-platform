export const notificationColumns = "id, category, title, body, href, created_at, read_at";
export const notificationColumnsWithPriority = `${notificationColumns}, priority`;

/** Only tolerate the specific expected error during an app-first rollout. */
export function isMissingPriorityColumn(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "42703" && /\bpriority\b/i.test(error.message ?? "");
}
