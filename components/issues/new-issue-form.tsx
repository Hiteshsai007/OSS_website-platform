"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { RepositoryWorkspaceContext } from "@/lib/issues/repository-service";
import {
  issuePriorities,
  issueSeverities,
  issueTypes,
  issueTypeLabels,
  priorityLabels,
  severityLabels,
  type IssueType,
} from "@/lib/issues/schemas";

export function NewIssueForm({
  workspace,
  existingEpics,
}: {
  workspace: RepositoryWorkspaceContext;
  existingEpics: Array<{ id: string; issue_number: number; title: string }>;
}) {
  const router = useRouter();
  const baseHref = `/projects/${workspace.project.slug}/repositories/${workspace.repository.slug}`;

  const [title, setTitle] = useState("");
  const [issueType, setIssueType] = useState<IssueType>("bug");
  const [severity, setSeverity] = useState("medium");
  const [priority, setPriority] = useState("P2");
  const [body, setBody] = useState("");
  const [environment, setEnvironment] = useState("");
  const [reproductionSteps, setReproductionSteps] = useState("");
  const [expectedBehavior, setExpectedBehavior] = useState("");
  const [actualBehavior, setActualBehavior] = useState("");
  const [componentId, setComponentId] = useState("");
  const [affectedVersionId, setAffectedVersionId] = useState("");
  const [targetVersionId, setTargetVersionId] = useState("");
  const [milestoneId, setMilestoneId] = useState("");
  const [epicIssueId, setEpicIssueId] = useState("");
  const [assigneeUserId, setAssigneeUserId] = useState("");
  const [storyPoints, setStoryPoints] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [isConfidential, setIsConfidential] = useState(false);
  const [syncToGitHub, setSyncToGitHub] = useState(
    Boolean(workspace.repository.sync_enabled && workspace.viewer.githubAuth?.authorized),
  );
  const [customValues, setCustomValues] = useState<Record<string, unknown>>({});

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const visibleCustomFields = workspace.customFields.filter(
    (cf) => cf.applies_to_types.length === 0 || cf.applies_to_types.includes(issueType),
  );

  function toggleLabel(id: string) {
    setSelectedLabelIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const normalizedCustomFields: Record<string, unknown> = {};
      for (const cf of visibleCustomFields) {
        const raw = customValues[cf.field_key];
        if (cf.field_type === "multi_select") {
          const selected = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
          if (cf.is_required && selected.length === 0) {
            setErrorMessage(`Please select at least one option for "${cf.label}".`);
            setSubmitting(false);
            return;
          }
          if (selected.length > 0) {
            normalizedCustomFields[cf.field_key] = selected;
          }
        } else if (cf.field_type === "boolean") {
          normalizedCustomFields[cf.field_key] = Boolean(raw);
        } else if (cf.field_type === "number") {
          if (raw !== undefined && raw !== "") {
            const parsedNum = Number(raw);
            if (!Number.isFinite(parsedNum)) {
              setErrorMessage(`"${cf.label}" must be a valid number.`);
              setSubmitting(false);
              return;
            }
            normalizedCustomFields[cf.field_key] = parsedNum;
          }
        } else if (typeof raw === "string" && raw.trim() !== "") {
          normalizedCustomFields[cf.field_key] = raw;
        }
      }

      const response = await fetch(
        `/api/projects/${workspace.project.id}/repositories/${workspace.repository.id}/issues`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            body,
            issue_type: issueType,
            severity,
            priority,
            environment: issueType === "bug" && environment.trim() ? environment.trim() : null,
            reproduction_steps: issueType === "bug" && reproductionSteps.trim() ? reproductionSteps.trim() : null,
            expected_behavior: issueType === "bug" && expectedBehavior.trim() ? expectedBehavior.trim() : null,
            actual_behavior: issueType === "bug" && actualBehavior.trim() ? actualBehavior.trim() : null,
            ...(workspace.viewer.isMaintainer
              ? {
                  component_id: componentId || null,
                  affected_version_id: affectedVersionId || null,
                  target_version_id: targetVersionId || null,
                  milestone_id: milestoneId || null,
                  epic_issue_id: epicIssueId || null,
                  assignee_user_id: assigneeUserId || null,
                  story_points: storyPoints ? Number(storyPoints) : null,
                  due_date: dueDate || null,
                  label_ids: selectedLabelIds,
                  is_confidential: isConfidential,
                }
              : {
                  is_confidential: false,
                }),
            sync_to_github: workspace.viewer.isMaintainer && isConfidential ? false : syncToGitHub,
            custom_fields: normalizedCustomFields,
          }),
        },
      );

      const json = await response.json();
      if (!response.ok || !json.ok) {
        setErrorMessage(json.error?.message ?? "Failed to create repository issue.");
        return;
      }

      router.push(`${baseHref}/issues/${json.data.issue.issue_number}`);
      router.refresh();
    } catch {
      setErrorMessage("Network error while submitting issue.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" onSubmit={handleSubmit}>
      <div className="space-y-5 rounded-md border border-border bg-surface p-5">
        {errorMessage && (
          <Alert variant="error" title="Could not create issue">
            {errorMessage}
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field htmlFor="issue-type" label="Issue Type" required>
            <Select
              id="issue-type"
              onChange={(e) => setIssueType(e.target.value as IssueType)}
              value={issueType}
            >
              {issueTypes.map((type) => (
                <option key={type} value={type}>
                  {issueTypeLabels[type]}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor="issue-severity" label="Severity" required>
            <Select id="issue-severity" onChange={(e) => setSeverity(e.target.value)} value={severity}>
              {issueSeverities.map((sev) => (
                <option key={sev} value={sev}>
                  {severityLabels[sev]}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor="issue-priority" label="Priority" required>
            <Select id="issue-priority" onChange={(e) => setPriority(e.target.value)} value={priority}>
              {issuePriorities.map((prio) => (
                <option key={prio} value={prio}>
                  {priorityLabels[prio]}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field htmlFor="issue-title" label="Summary Title" required>
          <Input
            id="issue-title"
            maxLength={500}
            minLength={3}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Concise summary of the bug, task, or feature"
            required
            value={title}
          />
        </Field>

        <Field hint="Supports Markdown formatting and @username mentions." htmlFor="issue-body" label="Description">
          <Textarea
            className="min-h-40 font-mono text-xs"
            id="issue-body"
            onChange={(e) => setBody(e.target.value)}
            placeholder="Describe context, motivation, acceptance criteria, or technical notes..."
            value={body}
          />
        </Field>

        {issueType === "bug" && (
          <fieldset className="space-y-4 rounded-md border border-border bg-background p-4">
            <legend className="px-1 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              Trac Bug Diagnostics
            </legend>
            <Field htmlFor="issue-env" label="Environment">
              <Input
                id="issue-env"
                onChange={(e) => setEnvironment(e.target.value)}
                placeholder="OS, Node/Browser version, branch, or commit SHA"
                value={environment}
              />
            </Field>
            <Field htmlFor="issue-repro" label="Steps to Reproduce">
              <Textarea
                id="issue-repro"
                onChange={(e) => setReproductionSteps(e.target.value)}
                placeholder="1. Navigate to...\n2. Click..."
                value={reproductionSteps}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field htmlFor="issue-expected" label="Expected Behavior">
                <Textarea
                  id="issue-expected"
                  onChange={(e) => setExpectedBehavior(e.target.value)}
                  value={expectedBehavior}
                />
              </Field>
              <Field htmlFor="issue-actual" label="Actual Behavior">
                <Textarea
                  id="issue-actual"
                  onChange={(e) => setActualBehavior(e.target.value)}
                  value={actualBehavior}
                />
              </Field>
            </div>
          </fieldset>
        )}

        {visibleCustomFields.length > 0 && (
          <fieldset className="space-y-4 rounded-md border border-border bg-background p-4">
            <legend className="px-1 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              Custom Fields
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {visibleCustomFields.map((cf) => (
                <Field
                  htmlFor={`cf-${cf.field_key}`}
                  key={cf.id}
                  label={cf.label}
                  required={cf.is_required}
                >
                  {cf.field_type === "select" ? (
                    <Select
                      id={`cf-${cf.field_key}`}
                      onChange={(e) =>
                        setCustomValues((prev) => ({ ...prev, [cf.field_key]: e.target.value }))
                      }
                      required={cf.is_required}
                      value={String(customValues[cf.field_key] ?? "")}
                    >
                      <option value="">Select...</option>
                      {cf.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </Select>
                  ) : cf.field_type === "multi_select" ? (
                    <div
                      aria-label={cf.label}
                      className="flex flex-wrap gap-2 rounded border border-border bg-background p-2"
                      id={`cf-${cf.field_key}`}
                      role="group"
                    >
                      {cf.options.map((opt) => {
                        const selectedList = Array.isArray(customValues[cf.field_key])
                          ? (customValues[cf.field_key] as string[])
                          : [];
                        const checked = selectedList.includes(opt);
                        return (
                          <label
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border px-2 py-1 text-xs text-foreground"
                            key={opt}
                          >
                            <input
                              checked={checked}
                              onChange={(e) => {
                                setCustomValues((prev) => {
                                  const current = Array.isArray(prev[cf.field_key])
                                    ? (prev[cf.field_key] as string[])
                                    : [];
                                  const next = e.target.checked
                                    ? [...new Set([...current, opt])]
                                    : current.filter((item) => item !== opt);
                                  return { ...prev, [cf.field_key]: next };
                                });
                              }}
                              type="checkbox"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : cf.field_type === "boolean" ? (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                      <input
                        checked={Boolean(customValues[cf.field_key])}
                        id={`cf-${cf.field_key}`}
                        onChange={(e) =>
                          setCustomValues((prev) => ({ ...prev, [cf.field_key]: e.target.checked }))
                        }
                        type="checkbox"
                      />
                      <span>Enabled</span>
                    </label>
                  ) : (
                    <Input
                      id={`cf-${cf.field_key}`}
                      onChange={(e) =>
                        setCustomValues((prev) => ({ ...prev, [cf.field_key]: e.target.value }))
                      }
                      required={cf.is_required}
                      type={cf.field_type === "number" ? "number" : cf.field_type === "date" ? "date" : "text"}
                      value={String(customValues[cf.field_key] ?? "")}
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>
        )}
      </div>

      {/* Django-style Triage & GitHub Sync Sidebar */}
      <aside className="space-y-4">
        {workspace.viewer.isMaintainer && (
          <div className="space-y-4 rounded-md border border-border bg-surface p-4">
            <h2 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
              Triage & Classification
            </h2>

            <Field htmlFor="issue-assignee" label="Assignee">
              <Select
                id="issue-assignee"
                onChange={(e) => setAssigneeUserId(e.target.value)}
                value={assigneeUserId}
              >
                <option value="">Unassigned</option>
                {workspace.members.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.display_name} ({member.role})
                  </option>
                ))}
              </Select>
            </Field>

            <Field htmlFor="issue-milestone" label="Milestone">
              <Select
                id="issue-milestone"
                onChange={(e) => setMilestoneId(e.target.value)}
                value={milestoneId}
              >
                <option value="">No milestone</option>
                {workspace.milestones.map((ms) => (
                  <option key={ms.id} value={ms.id}>
                    {ms.title} ({ms.state})
                  </option>
                ))}
              </Select>
            </Field>

            <Field htmlFor="issue-component" label="Component / Subsystem">
              <Select id="issue-component" onChange={(e) => setComponentId(e.target.value)} value={componentId}>
                <option value="">None</option>
                {workspace.components.map((comp) => (
                  <option key={comp.id} value={comp.id}>
                    {comp.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field htmlFor="issue-affected-version" label="Affected Version">
              <Select
                id="issue-affected-version"
                onChange={(e) => setAffectedVersionId(e.target.value)}
                value={affectedVersionId}
              >
                <option value="">Unspecified</option>
                {workspace.versions.map((ver) => (
                  <option key={ver.id} value={ver.id}>
                    {ver.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field htmlFor="issue-target-version" label="Target Version">
              <Select
                id="issue-target-version"
                onChange={(e) => setTargetVersionId(e.target.value)}
                value={targetVersionId}
              >
                <option value="">Unspecified</option>
                {workspace.versions.map((ver) => (
                  <option key={ver.id} value={ver.id}>
                    {ver.name}
                  </option>
                ))}
              </Select>
            </Field>

            {existingEpics.length > 0 && (
              <Field htmlFor="issue-epic" label="Parent Epic">
                <Select id="issue-epic" onChange={(e) => setEpicIssueId(e.target.value)} value={epicIssueId}>
                  <option value="">No parent epic</option>
                  {existingEpics.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      #{ep.issue_number} {ep.title}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field htmlFor="issue-points" label="Points">
                <Input
                  id="issue-points"
                  max={100}
                  min={0}
                  onChange={(e) => setStoryPoints(e.target.value)}
                  placeholder="0"
                  type="number"
                  value={storyPoints}
                />
              </Field>
              <Field htmlFor="issue-due" label="Due Date">
                <Input id="issue-due" onChange={(e) => setDueDate(e.target.value)} type="date" value={dueDate} />
              </Field>
            </div>

            {workspace.labels.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-foreground">Labels</p>
                <div className="flex flex-wrap gap-1.5">
                  {workspace.labels.map((lbl) => {
                    const selected = selectedLabelIds.includes(lbl.id);
                    return (
                      <button
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                          selected
                            ? "border-accent-fg bg-accent/15 text-foreground"
                            : "border-border bg-background text-muted hover:text-foreground"
                        }`}
                        key={lbl.id}
                        onClick={() => toggleLabel(lbl.id)}
                        type="button"
                      >
                        {lbl.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="space-y-3 rounded-md border border-border bg-surface p-4">
          <h2 className="border-b border-border pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
            GitHub Synchronization
          </h2>

          {workspace.viewer.isMaintainer && (
            <Checkbox
              checked={isConfidential}
              hint="Confidential issues remain local to project maintainers and never push to GitHub."
              label="Confidential issue (local only)"
              onChange={(e) => {
                setIsConfidential(e.target.checked);
                if (e.target.checked) setSyncToGitHub(false);
              }}
            />
          )}

          {!isConfidential && (
            <Checkbox
              checked={syncToGitHub}
              disabled={!workspace.repository.sync_enabled || !workspace.viewer.githubAuth?.authorized}
              hint={
                workspace.viewer.githubAuth?.authorized
                  ? `Attributed to GitHub user @${workspace.viewer.githubAuth.authorizedGitHubUsername}.`
                  : "Authorize GitHub App writes above to push public issues to GitHub immediately."
              }
              label="Create directly on GitHub"
              onChange={(e) => setSyncToGitHub(e.target.checked)}
            />
          )}

          <Button className="w-full" loading={submitting} type="submit" variant="primary">
            Submit Issue
          </Button>
        </div>
      </aside>
    </form>
  );
}
