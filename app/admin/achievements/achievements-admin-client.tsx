"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type {
  AchievementDefinition,
  LeaderboardSnapshot,
  UserAchievementRecord,
} from "@/lib/contributions/recognition";
import {
  achievementAwardSources,
  achievementBadgeIcons,
  achievementBadgeTones,
  achievementCategories,
  achievementVisibilities,
  automatedRuleMetrics,
} from "@/lib/contributions/scoring-methodology";
import {
  awardManualAchievementAction,
  recalculateLeaderboardNowAction,
  revokeUserAchievementAction,
  saveAchievementDefinitionAction,
  type AchievementAdminActionState,
} from "./actions";

const initialState: AchievementAdminActionState = {};

export interface AdminUserOption {
  id: string;
  label: string;
}

export interface AdminAwardListItem extends UserAchievementRecord {
  achievementTitle: string;
  recipientLabel: string;
}

function EditDefinitionRow({ definition }: { definition: AchievementDefinition }) {
  const [expanded, setExpanded] = useState(false);
  const [awardSourceSelection, setAwardSourceSelection] = useState<"manual" | "automated">(
    definition.award_source,
  );
  const updateAction = saveAchievementDefinitionAction.bind(null, definition.id);
  const [state, formAction, pending] = useActionState(updateAction, initialState);
  const currentRuleMetric = definition.rule_key ? definition.rule_key.split(":")[0] : "merged_pr_count";

  return (
    <li className="rounded-lg border border-border bg-background/60 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="font-semibold text-foreground">{definition.title}</span>{" "}
          <span className="font-mono text-xs text-muted">({definition.slug})</span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge tone={definition.is_active ? "success" : "warning"}>
              {definition.is_active ? "active" : "inactive"}
            </Badge>
            <Badge tone="neutral">{definition.award_source}</Badge>
            <Badge tone="neutral">{definition.category}</Badge>
            {definition.rule_key ? <Badge tone="accent">{definition.rule_key}</Badge> : null}
          </div>
          <p className="mt-2 text-xs text-muted">{definition.criteria_summary}</p>
        </div>
        <Button
          onClick={() => setExpanded((prev) => !prev)}
          size="sm"
          type="button"
          variant="outline"
        >
          {expanded ? "Close editor" : "Edit / toggle status"}
        </Button>
      </div>

      {expanded ? (
        <form action={formAction} className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <Field htmlFor={`edit-title-${definition.id}`} label="Title">
            <Input
              defaultValue={definition.title}
              id={`edit-title-${definition.id}`}
              name="title"
              required
            />
          </Field>

          <Field htmlFor={`edit-slug-${definition.id}`} label="Slug">
            <Input
              defaultValue={definition.slug}
              id={`edit-slug-${definition.id}`}
              name="slug"
              required
            />
          </Field>

          <Field htmlFor={`edit-cat-${definition.id}`} label="Category">
            <Select defaultValue={definition.category} id={`edit-cat-${definition.id}`} name="category">
              {achievementCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor={`edit-src-${definition.id}`} label="Award source">
            <Select
              id={`edit-src-${definition.id}`}
              name="awardSource"
              onChange={(e) =>
                setAwardSourceSelection(e.target.value as "manual" | "automated")
              }
              value={awardSourceSelection}
            >
              {achievementAwardSources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </Select>
          </Field>

          {awardSourceSelection === "automated" ? (
            <>
              <Field htmlFor={`edit-metric-${definition.id}`} label="Automated metric">
                <Select
                  defaultValue={currentRuleMetric}
                  id={`edit-metric-${definition.id}`}
                  name="ruleMetric"
                >
                  {automatedRuleMetrics.map((metric) => (
                    <option key={metric} value={metric}>
                      {metric}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field htmlFor={`edit-threshold-${definition.id}`} label="Threshold">
                <Input
                  defaultValue={definition.rule_threshold ?? 1}
                  id={`edit-threshold-${definition.id}`}
                  min={1}
                  name="ruleThreshold"
                  required
                  type="number"
                />
              </Field>
            </>
          ) : null}

          <Field htmlFor={`edit-icon-${definition.id}`} label="Badge icon">
            <Select defaultValue={definition.badge_icon} id={`edit-icon-${definition.id}`} name="badgeIcon">
              {achievementBadgeIcons.map((icon) => (
                <option key={icon} value={icon}>
                  {icon}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor={`edit-tone-${definition.id}`} label="Badge tone">
            <Select defaultValue={definition.badge_tone} id={`edit-tone-${definition.id}`} name="badgeTone">
              {achievementBadgeTones.map((tone) => (
                <option key={tone} value={tone}>
                  {tone}
                </option>
              ))}
            </Select>
          </Field>

          <Field htmlFor={`edit-vis-${definition.id}`} label="Default visibility">
            <Select
              defaultValue={definition.default_visibility}
              id={`edit-vis-${definition.id}`}
              name="defaultVisibility"
            >
              {achievementVisibilities.map((vis) => (
                <option key={vis} value={vis}>
                  {vis}
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex items-center gap-2 pt-6">
            <input
              defaultChecked={definition.is_active}
              id={`edit-active-${definition.id}`}
              name="isActive"
              type="checkbox"
            />
            <label className="text-sm text-foreground" htmlFor={`edit-active-${definition.id}`}>
              Active (uncheck to deactivate rule)
            </label>
          </div>

          <div className="sm:col-span-2">
            <Field htmlFor={`edit-desc-${definition.id}`} label="Description">
              <Textarea
                defaultValue={definition.description}
                id={`edit-desc-${definition.id}`}
                name="description"
                required
                rows={2}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field htmlFor={`edit-crit-${definition.id}`} label="Public criteria summary">
              <Textarea
                defaultValue={definition.criteria_summary}
                id={`edit-crit-${definition.id}`}
                name="criteriaSummary"
                required
                rows={2}
              />
            </Field>
          </div>

          <div className="sm:col-span-2 flex items-center gap-3">
            <Button loading={pending} size="sm" type="submit">
              Save changes
            </Button>
          </div>

          {state.error ? (
            <div className="sm:col-span-2">
              <Alert variant="error">{state.error}</Alert>
            </div>
          ) : null}
          {state.success ? (
            <div className="sm:col-span-2">
              <Alert variant="success">{state.success}</Alert>
            </div>
          ) : null}
        </form>
      ) : null}
    </li>
  );
}

export function AchievementsAdminClient({
  canManageAchievements,
  canManageLeaderboard,
  definitions,
  awards,
  snapshots,
  users,
  userQ,
  awardQ,
  awardPage,
  totalAwardPages,
  totalAwards,
  totalUsersMatched,
}: {
  canManageAchievements: boolean;
  canManageLeaderboard: boolean;
  definitions: AchievementDefinition[];
  awards: AdminAwardListItem[];
  snapshots: LeaderboardSnapshot[];
  users: AdminUserOption[];
  userQ: string;
  awardQ: string;
  awardPage: number;
  totalAwardPages: number;
  totalAwards: number;
  totalUsersMatched: number;
}) {
  const [awardSourceSelection, setAwardSourceSelection] = useState<"manual" | "automated">("manual");
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>("");
  const createDefAction = saveAchievementDefinitionAction.bind(null, null);

  const [recalcState, recalcAction, recalcPending] = useActionState(
    recalculateLeaderboardNowAction,
    initialState,
  );
  const [defState, defAction, defPending] = useActionState(createDefAction, initialState);
  const [awardState, awardAction, awardPending] = useActionState(
    awardManualAchievementAction,
    initialState,
  );
  const [revokeState, revokeAction, revokePending] = useActionState(
    revokeUserAchievementAction,
    initialState,
  );

  const manualDefinitions = definitions.filter(
    (d) => d.award_source === "manual" && d.is_active,
  );

  const buildPageHref = (nextPage: number) => {
    const query = new URLSearchParams();
    if (userQ) query.set("userQ", userQ);
    if (awardQ) query.set("awardQ", awardQ);
    if (nextPage > 1) query.set("awardPage", String(nextPage));
    const qs = query.toString();
    return qs ? `/admin/achievements?${qs}` : "/admin/achievements";
  };

  return (
    <div className="mt-8 space-y-8">
      {/* 1. Leaderboard Recalculation Controls */}
      {canManageLeaderboard ? (
        <Card className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                Verified score recalculation &amp; snapshots
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-muted">
                Ingest newly verified GitHub PRs, peer reviews, approved requests, tasks, and event
                records, publish fresh all-time/monthly/yearly snapshots, and evaluate automated
                achievement rules. Requires MFA (AAL2).
              </p>
            </div>
            <form action={recalcAction}>
              <Button loading={recalcPending} type="submit">
                Recalculate &amp; publish snapshots
              </Button>
            </form>
          </div>
          {recalcState.error ? (
            <Alert className="mt-4" variant="error">
              {recalcState.error}
            </Alert>
          ) : null}
          {recalcState.success ? (
            <Alert className="mt-4" variant="success">
              {recalcState.success}
            </Alert>
          ) : null}

          {snapshots.length > 0 ? (
            <div className="mt-5 overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-background/60 uppercase tracking-wider text-muted">
                    <th className="px-3 py-2">Period</th>
                    <th className="px-3 py-2">Key</th>
                    <th className="px-3 py-2 text-right">Scored</th>
                    <th className="px-3 py-2 text-right">Public</th>
                    <th className="px-3 py-2">Generated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {snapshots.map((snap) => (
                    <tr key={snap.id}>
                      <td className="px-3 py-2 font-medium text-foreground">{snap.period_label}</td>
                      <td className="px-3 py-2 font-mono text-muted">
                        {snap.period_type}:{snap.period_key}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {snap.total_scored_contributors}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{snap.public_contributors}</td>
                      <td className="px-3 py-2 font-mono text-muted">
                        {new Date(snap.generated_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* 2. Award Manual Achievement */}
      {canManageAchievements ? (
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">Award manual achievement</h2>
          <p className="mt-1 text-sm text-muted">
            Issue a verified leadership achievement with issuer attribution, recognition note, and
            optional HTTPS evidence URL. Effective visibility never exceeds the recipient&apos;s
            profile visibility.
          </p>

          {/* Server-side contributor search */}
          <form
            action="/admin/achievements"
            className="mt-4 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-background/50 p-3"
            method="GET"
          >
            {awardQ ? <input name="awardQ" type="hidden" value={awardQ} /> : null}
            <div className="min-w-[220px] flex-1">
              <Field
                htmlFor="user-search"
                label={`Search active contributors (showing ${users.length} of ${totalUsersMatched})`}
              >
                <Input
                  defaultValue={userQ}
                  id="user-search"
                  name="userQ"
                  placeholder="Filter by display name or username..."
                />
              </Field>
            </div>
            <Button size="sm" type="submit" variant="outline">
              Search contributors
            </Button>
            {userQ ? (
              <Link
                className="inline-flex h-9 items-center px-2 text-xs font-medium text-muted hover:text-foreground"
                href={awardQ ? `/admin/achievements?awardQ=${encodeURIComponent(awardQ)}` : "/admin/achievements"}
              >
                Clear
              </Link>
            ) : null}
          </form>

          {manualDefinitions.length === 0 ? (
            <p className="mt-4 text-sm text-muted">
              Create at least one active manual achievement definition below before awarding.
            </p>
          ) : (
            <form action={awardAction} className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field htmlFor="award-definition" label="Manual achievement">
                <Select id="award-definition" name="achievementId" required>
                  {manualDefinitions.map((def) => (
                    <option key={def.id} value={def.id}>
                      {def.title}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field htmlFor="award-user-select" label="Select matched contributor">
                <Select
                  id="award-user-select"
                  onChange={(e) => setSelectedRecipientId(e.target.value)}
                  value={selectedRecipientId}
                >
                  <option value="">Choose from search results...</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field
                htmlFor="award-user-id"
                label="Recipient user ID (auto-filled or paste any active UUID)"
              >
                <Input
                  id="award-user-id"
                  name="targetUserId"
                  onChange={(e) => setSelectedRecipientId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  required
                  value={selectedRecipientId}
                />
              </Field>

              <Field htmlFor="award-visibility" label="Initial visibility">
                <Select defaultValue="public" id="award-visibility" name="visibility">
                  {achievementVisibilities.map((vis) => (
                    <option key={vis} value={vis}>
                      {vis}
                    </option>
                  ))}
                </Select>
              </Field>

              <div className="sm:col-span-2">
                <Field htmlFor="award-evidence" label="Evidence URL (optional https://)">
                  <Input
                    id="award-evidence"
                    name="evidenceUrl"
                    placeholder="https://github.com/..."
                    type="url"
                  />
                </Field>
              </div>

              <div className="sm:col-span-2">
                <Field htmlFor="award-description" label="Recognition note">
                  <Textarea
                    id="award-description"
                    name="description"
                    placeholder="Explain the verified contribution or mentorship being recognized."
                    required
                    rows={3}
                  />
                </Field>
              </div>

              <div className="sm:col-span-2">
                <Button loading={awardPending} type="submit">
                  Issue achievement
                </Button>
              </div>
            </form>
          )}

          {awardState.error ? (
            <Alert className="mt-4" variant="error">
              {awardState.error}
            </Alert>
          ) : null}
          {awardState.success ? (
            <Alert className="mt-4" variant="success">
              {awardState.success}
            </Alert>
          ) : null}
        </Card>
      ) : null}

      {/* 3. Manage Existing Achievement Definitions (Edit / Deactivate) */}
      {canManageAchievements ? (
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">
            Manage achievement definitions ({definitions.length})
          </h2>
          <p className="mt-1 text-sm text-muted">
            Edit automated thresholds, update descriptions, or deactivate definitions to stop
            future issuance while preserving existing history.
          </p>
          {definitions.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No achievement definitions exist yet.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {definitions.map((def) => (
                <EditDefinitionRow definition={def} key={def.id} />
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {/* 4. Create Achievement Definition */}
      {canManageAchievements ? (
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">Create achievement definition</h2>
          <p className="mt-1 text-sm text-muted">
            Define transparent automated milestone rules or manual leadership recognitions.
          </p>

          <form action={defAction} className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field htmlFor="def-title" label="Title">
              <Input id="def-title" name="title" placeholder="e.g. Documentation Champion" required />
            </Field>

            <Field htmlFor="def-slug" label="Slug">
              <Input
                id="def-slug"
                name="slug"
                placeholder="e.g. documentation-champion"
                required
              />
            </Field>

            <Field htmlFor="def-category" label="Category">
              <Select defaultValue="community" id="def-category" name="category">
                {achievementCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
            </Field>

            <Field htmlFor="def-source" label="Award source">
              <Select
                id="def-source"
                name="awardSource"
                onChange={(e) =>
                  setAwardSourceSelection(e.target.value as "manual" | "automated")
                }
                value={awardSourceSelection}
              >
                {achievementAwardSources.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </Select>
            </Field>

            {awardSourceSelection === "automated" ? (
              <>
                <Field htmlFor="def-metric" label="Automated metric">
                  <Select defaultValue="merged_pr_count" id="def-metric" name="ruleMetric">
                    {automatedRuleMetrics.map((metric) => (
                      <option key={metric} value={metric}>
                        {metric}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field htmlFor="def-threshold" label="Threshold">
                  <Input
                    defaultValue={5}
                    id="def-threshold"
                    min={1}
                    name="ruleThreshold"
                    required
                    type="number"
                  />
                </Field>
              </>
            ) : null}

            <Field htmlFor="def-icon" label="Badge icon">
              <Select defaultValue="award" id="def-icon" name="badgeIcon">
                {achievementBadgeIcons.map((icon) => (
                  <option key={icon} value={icon}>
                    {icon}
                  </option>
                ))}
              </Select>
            </Field>

            <Field htmlFor="def-tone" label="Badge tone">
              <Select defaultValue="accent" id="def-tone" name="badgeTone">
                {achievementBadgeTones.map((tone) => (
                  <option key={tone} value={tone}>
                    {tone}
                  </option>
                ))}
              </Select>
            </Field>

            <Field htmlFor="def-visibility" label="Default visibility">
              <Select defaultValue="public" id="def-visibility" name="defaultVisibility">
                {achievementVisibilities.map((vis) => (
                  <option key={vis} value={vis}>
                    {vis}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="flex items-center gap-2 pt-6">
              <input defaultChecked id="def-active" name="isActive" type="checkbox" />
              <label className="text-sm text-foreground" htmlFor="def-active">
                Active in public catalog
              </label>
            </div>

            <div className="sm:col-span-2">
              <Field htmlFor="def-description" label="Description">
                <Textarea id="def-description" name="description" required rows={2} />
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Field htmlFor="def-criteria" label="Public criteria summary">
                <Textarea id="def-criteria" name="criteriaSummary" required rows={2} />
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Button loading={defPending} type="submit">
                Create definition
              </Button>
            </div>
          </form>

          {defState.error ? (
            <Alert className="mt-4" variant="error">
              {defState.error}
            </Alert>
          ) : null}
          {defState.success ? (
            <Alert className="mt-4" variant="success">
              {defState.success}
            </Alert>
          ) : null}
        </Card>
      ) : null}

      {/* 5. Issued Awards Search, Pagination & Audited Revocation */}
      {canManageAchievements ? (
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-foreground">
              Issued achievements ({totalAwards} total · page {awardPage} of {totalAwardPages})
            </h2>
          </div>

          <form
            action="/admin/achievements"
            className="mt-4 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-background/50 p-3"
            method="GET"
          >
            {userQ ? <input name="userQ" type="hidden" value={userQ} /> : null}
            <div className="min-w-[220px] flex-1">
              <Field htmlFor="award-search" label="Search awards by note, issuer, or status">
                <Input
                  defaultValue={awardQ}
                  id="award-search"
                  name="awardQ"
                  placeholder="e.g. mentorship, revoked, active..."
                />
              </Field>
            </div>
            <Button size="sm" type="submit" variant="outline">
              Search awards
            </Button>
            {awardQ ? (
              <Link
                className="inline-flex h-9 items-center px-2 text-xs font-medium text-muted hover:text-foreground"
                href={userQ ? `/admin/achievements?userQ=${encodeURIComponent(userQ)}` : "/admin/achievements"}
              >
                Clear
              </Link>
            ) : null}
          </form>

          {revokeState.error ? (
            <Alert className="mt-4" variant="error">
              {revokeState.error}
            </Alert>
          ) : null}
          {revokeState.success ? (
            <Alert className="mt-4" variant="success">
              {revokeState.success}
            </Alert>
          ) : null}

          {awards.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No issued achievements matched your filter.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {awards.map((award) => (
                <li
                  className="rounded-lg border border-border bg-background/60 p-4 text-sm"
                  key={award.id}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-semibold text-foreground">
                        {award.achievementTitle}
                      </span>{" "}
                      <span className="text-muted">→ {award.recipientLabel}</span>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Badge tone={award.status === "active" ? "success" : "danger"}>
                          {award.status}
                        </Badge>
                        <Badge tone="neutral">{award.award_source}</Badge>
                        <Badge tone="neutral">{award.visibility}</Badge>
                        <span className="font-mono text-[11px] text-muted">{award.id}</span>
                      </div>
                    </div>
                    <time className="font-mono text-xs text-muted" dateTime={award.awarded_at}>
                      {new Date(award.awarded_at).toLocaleDateString()}
                    </time>
                  </div>
                  <p className="mt-2 text-xs text-muted">{award.description}</p>
                  {award.status === "revoked" && award.revocation_reason ? (
                    <p className="mt-1 text-xs text-danger-fg">
                      Revoked: {award.revocation_reason}
                    </p>
                  ) : null}

                  {award.status === "active" ? (
                    <form action={revokeAction} className="mt-3 flex flex-wrap items-center gap-2">
                      <input name="awardId" type="hidden" value={award.id} />
                      <Input
                        aria-label={`Revocation reason for ${award.achievementTitle}`}
                        className="h-8 max-w-sm text-xs"
                        name="reason"
                        placeholder="Mandatory revocation reason..."
                        required
                      />
                      <Button loading={revokePending} size="sm" type="submit" variant="outline">
                        Revoke
                      </Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {/* Pagination controls */}
          {totalAwardPages > 1 ? (
            <div className="mt-4 flex items-center justify-between border-t border-border pt-4 text-xs">
              {awardPage > 1 ? (
                <Link
                  className="font-medium text-accent-fg hover:underline"
                  href={buildPageHref(awardPage - 1)}
                >
                  ← Previous page
                </Link>
              ) : (
                <span className="text-muted">← Previous page</span>
              )}
              <span className="font-mono text-muted">
                Page {awardPage} of {totalAwardPages}
              </span>
              {awardPage < totalAwardPages ? (
                <Link
                  className="font-medium text-accent-fg hover:underline"
                  href={buildPageHref(awardPage + 1)}
                >
                  Next page →
                </Link>
              ) : (
                <span className="text-muted">Next page →</span>
              )}
            </div>
          ) : null}

          {/* Direct Award ID Revocation Fallback */}
          <form
            action={revokeAction}
            className="mt-5 grid gap-3 border-t border-border pt-5 sm:grid-cols-3"
          >
            <Field htmlFor="direct-revoke-id" label="Revoke by Award ID">
              <Input
                id="direct-revoke-id"
                name="awardId"
                placeholder="Award UUID..."
                required
              />
            </Field>
            <Field htmlFor="direct-revoke-reason" label="Mandatory reason">
              <Input
                id="direct-revoke-reason"
                name="reason"
                placeholder="Revocation reason..."
                required
              />
            </Field>
            <div className="flex items-end">
              <Button loading={revokePending} size="sm" type="submit" variant="outline">
                Revoke award ID
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
