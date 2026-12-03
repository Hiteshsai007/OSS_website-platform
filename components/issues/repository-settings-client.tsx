"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import type { RepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import { customFieldTypes } from "@/lib/issues/schemas";

export function RepositorySettingsClient({
  workspace,
  syncJobs,
  syncOperations,
  automationRules,
}: {
  workspace: RepositoryWorkspaceContext;
  syncJobs: Array<{
    id: string;
    operation_type: string;
    status: string;
    attempts: number;
    max_attempts: number;
    last_error: string | null;
    created_at: string;
  }>;
  syncOperations: Array<{
    id: number;
    direction: string;
    operation_type: string;
    outcome: string;
    message: string | null;
    created_at: string;
  }>;
  automationRules: Array<{
    id: string;
    name: string;
    trigger_event: string;
    is_enabled: boolean;
  }>;
}) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<{ tone: "info" | "error" | "success"; text: string } | null>(null);

  const [labelName, setLabelName] = useState("");
  const [labelColor, setLabelColor] = useState("#2563eb");
  const [componentName, setComponentName] = useState("");
  const [versionName, setVersionName] = useState("");
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [milestoneDue, setMilestoneDue] = useState("");
  const [cfKey, setCfKey] = useState("");
  const [cfLabel, setCfLabel] = useState("");
  const [cfType, setCfType] = useState("text");
  const [repoFullName, setRepoFullName] = useState("");
  const [ruleName, setRuleName] = useState("");
  const [ruleTrigger, setRuleTrigger] = useState("issue_created");
  const [rulePriority, setRulePriority] = useState("P1");
  const [syncing, setSyncing] = useState(false);

  async function postMetadata(body: Record<string, unknown>, successMsg: string) {
    setFeedback(null);
    const response = await fetch(`/api/repositories/${workspace.repository.id}/metadata`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    if (!response.ok || !json.ok) {
      setFeedback({ tone: "error", text: json.error?.message ?? "Operation failed." });
      return false;
    }
    setFeedback({ tone: "success", text: successMsg });
    router.refresh();
    return true;
  }

  async function handleLinkRepo(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const response = await fetch(`/api/projects/${workspace.project.id}/repositories`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: repoFullName.trim() }),
    });
    const json = await response.json();
    if (!response.ok || !json.ok) {
      setFeedback({ tone: "error", text: json.error?.message ?? "Could not link repository." });
      return;
    }
    setRepoFullName("");
    setFeedback({ tone: "success", text: "Repository linked to project." });
    router.refresh();
  }

  async function handleManualReconcile(retryJobId?: string) {
    setSyncing(true);
    setFeedback(null);
    try {
      const url = retryJobId
        ? `/api/repositories/${workspace.repository.id}/sync?retryJobId=${encodeURIComponent(retryJobId)}`
        : `/api/repositories/${workspace.repository.id}/sync`;
      const response = await fetch(url, { method: "POST" });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setFeedback({ tone: "error", text: json.error?.message ?? "Sync failed." });
        return;
      }
      setFeedback({
        tone: "success",
        text: retryJobId
          ? "Retried dead-letter sync job."
          : `Sync completed (${json.data.reconcileSummary?.issuesUpserted ?? 0} issues reconciled).`,
      });
      router.refresh();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <Alert variant={feedback.tone} title={feedback.tone === "error" ? "Settings Error" : "Saved"}>
          {feedback.text}
        </Alert>
      )}

      {/* Link Additional Repository */}
      <section className="rounded-md border border-border bg-surface p-4">
        <h2 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Project Repositories ({workspace.repositories.length})
        </h2>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={handleLinkRepo}>
          <Field className="min-w-60 flex-1" htmlFor="link-repo-name" label="Link GitHub Repository (owner/repo)">
            <Input
              id="link-repo-name"
              onChange={(e) => setRepoFullName(e.target.value)}
              placeholder="oss-club/backend-api"
              required
              value={repoFullName}
            />
          </Field>
          <Button type="submit" variant="secondary">
            Link Repository
          </Button>
        </form>
      </section>

      {/* Taxonomy: Labels, Components, Versions, Milestones */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="space-y-3 rounded-md border border-border bg-surface p-4">
          <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Labels ({workspace.labels.length})
          </h3>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await postMetadata({ kind: "label", name: labelName, color: labelColor }, "Label created.")) {
                setLabelName("");
              }
            }}
          >
            <Input
              className="flex-1"
              onChange={(e) => setLabelName(e.target.value)}
              placeholder="label-name"
              required
              value={labelName}
            />
            <Input
              className="w-24"
              onChange={(e) => setLabelColor(e.target.value)}
              type="color"
              value={labelColor}
            />
            <Button size="sm" type="submit">
              Add
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {workspace.labels.map((l) => (
              <Badge key={l.id}>{l.name}</Badge>
            ))}
          </div>
        </section>

        <section className="space-y-3 rounded-md border border-border bg-surface p-4">
          <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Components & Versions
          </h3>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await postMetadata({ kind: "component", name: componentName }, "Component added.")) {
                setComponentName("");
              }
            }}
          >
            <Input
              className="flex-1"
              onChange={(e) => setComponentName(e.target.value)}
              placeholder="Component (e.g. Auth, CLI, Sync)"
              required
              value={componentName}
            />
            <Button size="sm" type="submit" variant="outline">
              Add Component
            </Button>
          </form>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await postMetadata({ kind: "version", name: versionName }, "Version added.")) {
                setVersionName("");
              }
            }}
          >
            <Input
              className="flex-1"
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="Version (e.g. v1.4.0)"
              required
              value={versionName}
            />
            <Button size="sm" type="submit" variant="outline">
              Add Version
            </Button>
          </form>
        </section>

        <section className="space-y-3 rounded-md border border-border bg-surface p-4">
          <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Create Milestone
          </h3>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await postMetadata(
                  { kind: "milestone", title: milestoneTitle, due_on: milestoneDue || null },
                  "Milestone created.",
                )
              ) {
                setMilestoneTitle("");
                setMilestoneDue("");
              }
            }}
          >
            <Input
              className="min-w-44 flex-1"
              onChange={(e) => setMilestoneTitle(e.target.value)}
              placeholder="Milestone title (e.g. v2.0 Launch)"
              required
              value={milestoneTitle}
            />
            <Input className="w-40" onChange={(e) => setMilestoneDue(e.target.value)} type="date" value={milestoneDue} />
            <Button size="sm" type="submit">
              Create
            </Button>
          </form>
        </section>

        <section className="space-y-3 rounded-md border border-border bg-surface p-4">
          <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            Custom Field Definition
          </h3>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await postMetadata(
                  { kind: "custom_field", field_key: cfKey, label: cfLabel, field_type: cfType },
                  "Custom field added.",
                )
              ) {
                setCfKey("");
                setCfLabel("");
              }
            }}
          >
            <Input
              className="w-32"
              onChange={(e) => setCfKey(e.target.value)}
              pattern="^[a-z][a-z0-9_]{1,49}$"
              placeholder="field_key"
              required
              value={cfKey}
            />
            <Input
              className="min-w-36 flex-1"
              onChange={(e) => setCfLabel(e.target.value)}
              placeholder="Display Label"
              required
              value={cfLabel}
            />
            <Select className="w-32" onChange={(e) => setCfType(e.target.value)} value={cfType}>
              {customFieldTypes.map((ft) => (
                <option key={ft} value={ft}>
                  {ft}
                </option>
              ))}
            </Select>
            <Button size="sm" type="submit">
              Add Field
            </Button>
          </form>
        </section>
      </div>

      {/* Automation Rules */}
      <section className="space-y-3 rounded-md border border-border bg-surface p-4">
        <h3 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Automation Rules ({automationRules.length})
        </h3>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await postMetadata(
                {
                  kind: "automation_rule",
                  name: ruleName,
                  trigger_event: ruleTrigger,
                  conditions: { issue_type: "bug" },
                  actions: [{ type: "set_priority", priority: rulePriority }],
                },
                "Automation rule saved.",
              )
            ) {
              setRuleName("");
            }
          }}
        >
          <Input
            className="min-w-48 flex-1"
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="Rule name (e.g. Escalate Bugs)"
            required
            value={ruleName}
          />
          <Select className="w-40" onChange={(e) => setRuleTrigger(e.target.value)} value={ruleTrigger}>
            <option value="issue_created">On issue created</option>
            <option value="status_changed">On status changed</option>
          </Select>
          <Select className="w-28" onChange={(e) => setRulePriority(e.target.value)} value={rulePriority}>
            <option value="P0">Set P0</option>
            <option value="P1">Set P1</option>
            <option value="P2">Set P2</option>
          </Select>
          <Button size="sm" type="submit" variant="secondary">
            Add Rule
          </Button>
        </form>
        {automationRules.length > 0 && (
          <ul className="divide-y divide-border text-xs">
            {automationRules.map((rule) => (
              <li className="flex items-center justify-between py-2" key={rule.id}>
                <span>
                  <strong className="text-foreground">{rule.name}</strong> ·{" "}
                  <span className="font-mono text-muted">{rule.trigger_event}</span>
                </span>
                <Button
                  onClick={() =>
                    void postMetadata(
                      { kind: "toggle_automation", rule_id: rule.id, is_enabled: !rule.is_enabled },
                      "Rule updated.",
                    )
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {rule.is_enabled ? "Enabled (Disable)" : "Disabled (Enable)"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* GitHub Sync Diagnostics & Dead-Letter Queue */}
      <section className="space-y-4 rounded-md border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
          <div>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              GitHub Sync Health & Durable Job Queue
            </h3>
            <p className="text-xs text-muted">
              Status: <strong>{workspace.repository.last_sync_status}</strong>
              {workspace.repository.github_last_synced_at
                ? ` · Last synced ${new Date(workspace.repository.github_last_synced_at).toLocaleString()}`
                : ""}
            </p>
          </div>
          <Button loading={syncing} onClick={() => void handleManualReconcile()} size="sm" variant="primary">
            <RefreshCw aria-hidden="true" className="size-3.5" /> Reconcile Now
          </Button>
        </div>

        {syncJobs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border font-mono text-[11px] uppercase text-muted">
                  <th className="py-1.5 pr-3">Operation</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5 pr-3">Attempts</th>
                  <th className="py-1.5 pr-3">Error</th>
                  <th className="py-1.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {syncJobs.map((job) => (
                  <tr key={job.id}>
                    <td className="py-1.5 pr-3 font-mono">{job.operation_type}</td>
                    <td className="py-1.5 pr-3">
                      <Badge tone={job.status === "completed" ? "success" : job.status === "dead_letter" ? "danger" : "warning"}>
                        {job.status}
                      </Badge>
                    </td>
                    <td className="py-1.5 pr-3 font-mono">
                      {job.attempts}/{job.max_attempts}
                    </td>
                    <td className="py-1.5 pr-3 text-muted">{job.last_error ?? "—"}</td>
                    <td className="py-1.5">
                      {(job.status === "dead_letter" || job.status === "failed") && (
                        <Button
                          onClick={() => void handleManualReconcile(job.id)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          Retry
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {syncOperations.length > 0 && (
          <details className="rounded border border-border bg-background p-3 text-xs">
            <summary className="cursor-pointer font-mono font-medium text-muted">
              Recent Sync Operation Logs ({syncOperations.length})
            </summary>
            <ul className="mt-2 divide-y divide-border">
              {syncOperations.map((op) => (
                <li className="flex justify-between gap-2 py-1" key={op.id}>
                  <span className="font-mono text-foreground">
                    {op.direction} · {op.operation_type} ({op.outcome})
                  </span>
                  <span className="text-muted">{new Date(op.created_at).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}
