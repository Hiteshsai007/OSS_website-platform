"use client";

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

export function AchievementsAdminClient({
  canManageAchievements,
  canManageLeaderboard,
  definitions,
  awards,
  snapshots,
  users,
}: {
  canManageAchievements: boolean;
  canManageLeaderboard: boolean;
  definitions: AchievementDefinition[];
  awards: AdminAwardListItem[];
  snapshots: LeaderboardSnapshot[];
  users: AdminUserOption[];
}) {
  const [awardSourceSelection, setAwardSourceSelection] = useState<"manual" | "automated">("manual");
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

              <Field htmlFor="award-user" label="Recipient contributor">
                <Select id="award-user" name="targetUserId" required>
                  <option value="">Select active contributor...</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </Select>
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

              <Field htmlFor="award-evidence" label="Evidence URL (optional https://)">
                <Input
                  id="award-evidence"
                  name="evidenceUrl"
                  placeholder="https://github.com/..."
                  type="url"
                />
              </Field>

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

      {/* 3. Create Achievement Definition */}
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

      {/* 4. Issued Awards & Audited Revocation */}
      {canManageAchievements ? (
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">
            Recent issued achievements ({awards.length})
          </h2>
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
            <p className="mt-4 text-sm text-muted">No achievements have been issued yet.</p>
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
        </Card>
      ) : null}
    </div>
  );
}
