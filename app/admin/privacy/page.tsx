import Link from "next/link";
import { requireUsersManager } from "@/lib/auth/require-governance";
import type {
  DataRetentionJobRunItem,
  DataRetentionPolicyItem,
} from "@/lib/privacy-schema";
import {
  PrivacyQueue,
  type AdminCorrectionRequestRow,
  type AdminDeletionRequestRow,
} from "./privacy-queue";
import { RetentionPanel } from "./retention-panel";

export const instant = false;

export default async function AdminPrivacyPage() {
  const supabase = await requireUsersManager();

  const [deletionsResult, correctionsResult, retentionResult] = await Promise.all([
    supabase.rpc("list_admin_account_deletion_requests"),
    supabase.rpc("list_admin_data_correction_requests"),
    supabase.rpc("list_data_retention_overview"),
  ]);

  if (deletionsResult.error) {
    throw deletionsResult.error;
  }
  if (correctionsResult.error) {
    throw correctionsResult.error;
  }

  const deletionRequests = (deletionsResult.data ?? []) as AdminDeletionRequestRow[];
  const correctionRequests = (correctionsResult.data ?? []) as AdminCorrectionRequestRow[];

  let retentionLoadError: string | null = null;
  let retentionPolicies: DataRetentionPolicyItem[] = [];
  let retentionRuns: DataRetentionJobRunItem[] = [];
  let pendingStorageDeletions = 0;

  if (retentionResult.error) {
    console.error("Failed to load data retention overview:", retentionResult.error);
    retentionLoadError =
      "Unable to load data retention policies and run history right now. Deletion and correction queues above remain available.";
  } else {
    const retentionData = (retentionResult.data ?? {}) as {
      policies?: DataRetentionPolicyItem[];
      recent_runs?: DataRetentionJobRunItem[];
      pending_storage_deletions?: number;
    };
    retentionPolicies = retentionData.policies ?? [];
    retentionRuns = retentionData.recent_runs ?? [];
    pendingStorageDeletions =
      typeof retentionData.pending_storage_deletions === "number"
        ? retentionData.pending_storage_deletions
        : 0;
  }

  const pendingDeletions = deletionRequests.filter((row) => row.status === "pending").length;
  const openCorrections = correctionRequests.filter(
    (row) => row.status === "pending" || row.status === "in_review",
  ).length;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Privacy requests &amp; account deletion
          </h1>
          <p className="mt-1 text-sm text-muted">
            Process account anonymization requests and review verified personal data correction
            requests. All actions require AAL2 MFA and write immutable audit logs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className="rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
            href="/admin/users"
          >
            Users directory
          </Link>
          <Link
            className="rounded border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-elevated"
            href="/admin/audit-logs"
          >
            Audit logs
          </Link>
        </div>
      </div>

      <dl className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4">
          <dt className="text-xs font-medium text-muted">Pending deletion requests</dt>
          <dd className="mt-1 text-2xl font-semibold text-foreground">{pendingDeletions}</dd>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <dt className="text-xs font-medium text-muted">Open correction requests</dt>
          <dd className="mt-1 text-2xl font-semibold text-foreground">{openCorrections}</dd>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <dt className="text-xs font-medium text-muted">Total logged requests</dt>
          <dd className="mt-1 text-2xl font-semibold text-foreground">
            {deletionRequests.length + correctionRequests.length}
          </dd>
        </div>
      </dl>

      <PrivacyQueue
        correctionRequests={correctionRequests}
        deletionRequests={deletionRequests}
      />

      <RetentionPanel
        loadError={retentionLoadError}
        pendingStorageDeletions={pendingStorageDeletions}
        policies={retentionPolicies}
        recentRuns={retentionRuns}
      />
    </main>
  );
}
