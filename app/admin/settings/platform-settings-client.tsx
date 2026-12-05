"use client";

import Link from "next/link";
import { useActionState, useState, type MouseEvent } from "react";
import { History, Lock, Settings2, ShieldCheck, Sliders, Wrench } from "lucide-react";
import {
  updatePlatformSettingAction,
  type PlatformSettingActionState,
} from "@/app/admin/settings/actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { scoreSourceTypes } from "@/lib/contributions/scoring-methodology";
import type {
  PlatformSettingHistoryItem,
  PlatformSettingRecord,
  SettingsPaginationMeta,
} from "@/lib/platform-settings";
import {
  DEFAULT_PLATFORM_SETTINGS,
  SCORING_CATEGORY_LABELS,
  type AdaptiveCaptchaPolicy,
  type CommunityEditWindowPolicy,
  type MaintenanceNoticePolicy,
  type PlatformSettingKey,
  type PublicRegistrationPolicy,
  type ScoringDailyCapsPolicy,
  type ScoringWeightsPolicy,
} from "@/lib/validation/platform-settings";

const initialActionState: PlatformSettingActionState = {
  status: "idle",
  message: null,
};

function formatIsoTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function SettingHeader({
  title,
  settingKey,
  record,
}: {
  title: string;
  settingKey: PlatformSettingKey;
  record?: PlatformSettingRecord;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <Badge tone={record?.isPublic === false ? "warning" : "neutral"}>
            {record?.isPublic === false ? "Internal only" : "Public policy"}
          </Badge>
          {record ? <Badge tone="accent">v{record.version}</Badge> : null}
        </div>
        <p className="mt-1 font-mono text-xs text-muted">{settingKey}</p>
        {record?.description ? (
          <p className="mt-1.5 text-sm text-muted">{record.description}</p>
        ) : null}
      </div>
      {record ? (
        <div className="text-right text-xs text-muted">
          <p>Updated by {record.updatedByName}</p>
          <p className="font-mono">{formatIsoTimestamp(record.updatedAt)}</p>
        </div>
      ) : null}
    </div>
  );
}

function SettingReasonFooter({
  settingKey,
  version,
  pending,
  state,
}: {
  settingKey: PlatformSettingKey;
  version: number;
  pending: boolean;
  state: PlatformSettingActionState;
}) {
  const [confirming, setConfirming] = useState(false);
  const reasonId = `reason-${settingKey.replace(/\./g, "-")}`;
  const effectiveVersion = Math.max(version, state.newVersion ?? 0);

  function handleRequestConfirm(event: MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    if (form && !form.reportValidity()) {
      return;
    }
    setConfirming(true);
  }

  return (
    <div className="mt-4 space-y-3 border-t border-border pt-4">
      <input name="settingKey" type="hidden" value={settingKey} />
      <input name="expectedVersion" type="hidden" value={effectiveVersion} />
      <div>
        <label className="block text-xs font-medium text-foreground" htmlFor={reasonId}>
          Audit change reason (required, 5–500 characters)
        </label>
        <input
          className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
          id={reasonId}
          maxLength={500}
          minLength={5}
          name="changeReason"
          placeholder="Document why this platform policy is changing..."
          required
          type="text"
        />
      </div>
      {state.status !== "idle" && state.message ? (
        <Alert variant={state.status === "success" ? "success" : "error"}>
          {state.message}
        </Alert>
      ) : null}
      {confirming ? (
        <div
          className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground"
          role="region"
          aria-label={`Confirm change to ${settingKey}`}
        >
          <p className="font-medium">
            Confirm live update to <span className="font-mono">{settingKey}</span> (v
            {effectiveVersion})?
          </p>
          <p className="mt-1 text-muted">
            This policy takes effect immediately and is permanently recorded in the audit history.
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button
              disabled={pending}
              onClick={() => setConfirming(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() => setConfirming(false)}
              size="sm"
              type="submit"
              variant="primary"
            >
              {pending ? "Saving…" : "Confirm & save"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end">
          <Button
            disabled={pending}
            onClick={handleRequestConfirm}
            size="sm"
            type="button"
            variant="primary"
          >
            {pending ? "Saving…" : "Save setting"}
          </Button>
        </div>
      )}
    </div>
  );
}

function CommunityEditWindowForm({ record }: { record?: PlatformSettingRecord }) {
  const [state, formAction, pending] = useActionState(
    updatePlatformSettingAction,
    initialActionState,
  );
  const value = (record?.value ??
    DEFAULT_PLATFORM_SETTINGS["community.edit_window_policy"]) as CommunityEditWindowPolicy;
  const version = record?.version ?? 1;

  return (
    <Card className="p-5">
      <SettingHeader
        record={record}
        settingKey="community.edit_window_policy"
        title="Community Post & Comment Edit Window"
      />
      <form action={formAction} className="mt-4 space-y-4" key={version}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              className="block text-xs font-medium text-foreground"
              htmlFor="community-default-minutes"
            >
              Default editing window (minutes, 5–10,080)
            </label>
            <input
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground"
              defaultValue={value.default_minutes}
              id="community-default-minutes"
              max={10080}
              min={5}
              name="default_minutes"
              required
              type="number"
            />
          </div>
          <div className="flex items-end pb-1.5">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                className="size-4 rounded border-border accent-accent"
                defaultChecked={value.apply_as_cap}
                name="apply_as_cap"
                type="checkbox"
                value="true"
              />
              <span>Enforce as global maximum ceiling across existing channels</span>
            </label>
          </div>
        </div>
        <SettingReasonFooter
          pending={pending}
          settingKey="community.edit_window_policy"
          state={state}
          version={version}
        />
      </form>
    </Card>
  );
}

function ScoringMatrixForm({
  settingKey,
  title,
  maxPerField,
  unitLabel,
  record,
}: {
  settingKey: "scoring.weights" | "scoring.daily_caps";
  title: string;
  maxPerField: number;
  unitLabel: string;
  record?: PlatformSettingRecord;
}) {
  const [state, formAction, pending] = useActionState(
    updatePlatformSettingAction,
    initialActionState,
  );
  const value = (record?.value ??
    DEFAULT_PLATFORM_SETTINGS[settingKey]) as ScoringWeightsPolicy | ScoringDailyCapsPolicy;
  const version = record?.version ?? 1;

  return (
    <Card className="p-5">
      <SettingHeader record={record} settingKey={settingKey} title={title} />
      <form action={formAction} className="mt-4 space-y-4" key={version}>
        <p className="text-xs text-muted">
          Only verified contribution categories may be weighted. Raw commit counts are strictly
          excluded by database policy.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {scoreSourceTypes.map((sourceType) => {
            const inputId = `${settingKey}-${sourceType}`;
            return (
              <div key={sourceType}>
                <label className="block text-xs font-medium text-foreground" htmlFor={inputId}>
                  {SCORING_CATEGORY_LABELS[sourceType]} ({unitLabel})
                </label>
                <input
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground"
                  defaultValue={value[sourceType]}
                  id={inputId}
                  max={maxPerField}
                  min={1}
                  name={sourceType}
                  required
                  type="number"
                />
              </div>
            );
          })}
        </div>
        <SettingReasonFooter
          pending={pending}
          settingKey={settingKey}
          state={state}
          version={version}
        />
      </form>
    </Card>
  );
}

function AdaptiveCaptchaForm({ record }: { record?: PlatformSettingRecord }) {
  const [state, formAction, pending] = useActionState(
    updatePlatformSettingAction,
    initialActionState,
  );
  const value = (record?.value ??
    DEFAULT_PLATFORM_SETTINGS["security.adaptive_captcha"]) as AdaptiveCaptchaPolicy;
  const version = record?.version ?? 1;

  return (
    <Card className="p-5">
      <SettingHeader
        record={record}
        settingKey="security.adaptive_captcha"
        title="Adaptive Cloudflare Turnstile Policy"
      />
      <form action={formAction} className="mt-4 space-y-4" key={version}>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-foreground" htmlFor="captcha-mode">
              Enforcement mode
            </label>
            <select
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
              defaultValue={value.mode}
              id="captcha-mode"
              name="mode"
            >
              <option value="always">Always require Turnstile</option>
              <option value="adaptive">Adaptive (trigger at risk threshold)</option>
              <option value="disabled">Disabled (rate limits remain active)</option>
            </select>
          </div>
          <div>
            <label
              className="block text-xs font-medium text-foreground"
              htmlFor="captcha-threshold"
            >
              Risk attempt threshold (1–20)
            </label>
            <input
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground"
              defaultValue={value.failure_threshold}
              id="captcha-threshold"
              max={20}
              min={1}
              name="failure_threshold"
              required
              type="number"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-foreground" htmlFor="captcha-window">
              Observation window (minutes, 1–120)
            </label>
            <input
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground"
              defaultValue={value.window_minutes}
              id="captcha-window"
              max={120}
              min={1}
              name="window_minutes"
              required
              type="number"
            />
          </div>
        </div>
        <SettingReasonFooter
          pending={pending}
          settingKey="security.adaptive_captcha"
          state={state}
          version={version}
        />
      </form>
    </Card>
  );
}

function PublicRegistrationForm({ record }: { record?: PlatformSettingRecord }) {
  const [state, formAction, pending] = useActionState(
    updatePlatformSettingAction,
    initialActionState,
  );
  const value = (record?.value ??
    DEFAULT_PLATFORM_SETTINGS["operations.public_registration"]) as PublicRegistrationPolicy;
  const version = record?.version ?? 1;

  return (
    <Card className="p-5">
      <SettingHeader
        record={record}
        settingKey="operations.public_registration"
        title="Public Account Registration"
      />
      <form action={formAction} className="mt-4 space-y-4" key={version}>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            className="size-4 rounded border-border accent-accent"
            defaultChecked={value.enabled}
            name="enabled"
            type="checkbox"
            value="true"
          />
          <span>Allow new public account sign-ups at /register and /api/auth/register</span>
        </label>
        <div>
          <label
            className="block text-xs font-medium text-foreground"
            htmlFor="registration-disabled-message"
          >
            Message displayed when registration is paused
          </label>
          <textarea
            className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
            defaultValue={value.disabled_message}
            id="registration-disabled-message"
            maxLength={300}
            name="disabled_message"
            required
            rows={2}
          />
        </div>
        <SettingReasonFooter
          pending={pending}
          settingKey="operations.public_registration"
          state={state}
          version={version}
        />
      </form>
    </Card>
  );
}

function MaintenanceNoticeForm({ record }: { record?: PlatformSettingRecord }) {
  const [state, formAction, pending] = useActionState(
    updatePlatformSettingAction,
    initialActionState,
  );
  const value = (record?.value ??
    DEFAULT_PLATFORM_SETTINGS["operations.maintenance_notice"]) as MaintenanceNoticePolicy;
  const version = record?.version ?? 1;

  return (
    <Card className="p-5">
      <SettingHeader
        record={record}
        settingKey="operations.maintenance_notice"
        title="Site-Wide Maintenance & Status Banner"
      />
      <form action={formAction} className="mt-4 space-y-4" key={version}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              className="size-4 rounded border-border accent-accent"
              defaultChecked={value.enabled}
              name="enabled"
              type="checkbox"
              value="true"
            />
            <span>Display site-wide maintenance notice banner</span>
          </label>
          <div>
            <label
              className="mr-2 text-xs font-medium text-foreground"
              htmlFor="maintenance-severity"
            >
              Severity
            </label>
            <select
              className="rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground"
              defaultValue={value.severity}
              id="maintenance-severity"
              name="severity"
            >
              <option value="info">Info</option>
              <option value="warning">Warning</option>
            </select>
          </div>
        </div>
        <div>
          <label
            className="block text-xs font-medium text-foreground"
            htmlFor="maintenance-message"
          >
            Banner message (required when enabled, max 300 chars)
          </label>
          <textarea
            className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
            defaultValue={value.message}
            id="maintenance-message"
            maxLength={300}
            name="message"
            placeholder="Scheduled Supabase maintenance window tonight 23:00–23:30 IST."
            rows={2}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-foreground" htmlFor="maintenance-link">
            Optional details URL (https://... or relative /path)
          </label>
          <input
            className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground"
            defaultValue={value.link_url ?? ""}
            id="maintenance-link"
            maxLength={500}
            name="link_url"
            placeholder="/announcements"
            type="text"
          />
        </div>
        <SettingReasonFooter
          pending={pending}
          settingKey="operations.maintenance_notice"
          state={state}
          version={version}
        />
      </form>
    </Card>
  );
}

export function PlatformSettingsAdminClient({
  settings,
  history,
  historyPagination,
}: {
  settings: PlatformSettingRecord[];
  history: PlatformSettingHistoryItem[];
  historyPagination: SettingsPaginationMeta;
}) {
  const byKey = new Map<PlatformSettingKey, PlatformSettingRecord>(
    settings.map((item) => [item.key, item]),
  );

  return (
    <div className="space-y-10">
      <div className="grid gap-3 rounded-xl border border-border bg-surface p-4 text-xs text-muted sm:grid-cols-3">
        <div className="flex items-center gap-2">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-accent-fg" />
          <span>President-only authority with AAL2 MFA enforcement</span>
        </div>
        <div className="flex items-center gap-2">
          <Lock aria-hidden="true" className="size-4 shrink-0 text-accent-fg" />
          <span>Optimistic version locks prevent conflicting edits</span>
        </div>
        <div className="flex items-center gap-2">
          <History aria-hidden="true" className="size-4 shrink-0 text-accent-fg" />
          <span>Immutable change history &amp; audit_logs recorded on every save</span>
        </div>
      </div>

      {/* Operations */}
      <section aria-labelledby="settings-operations-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Wrench aria-hidden="true" className="size-4 text-accent-fg" />
          <h2 className="text-lg font-semibold text-foreground" id="settings-operations-heading">
            Operations &amp; Access Controls
          </h2>
        </div>
        <div className="grid gap-5">
          <PublicRegistrationForm record={byKey.get("operations.public_registration")} />
          <MaintenanceNoticeForm record={byKey.get("operations.maintenance_notice")} />
        </div>
      </section>

      {/* Community */}
      <section aria-labelledby="settings-community-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Settings2 aria-hidden="true" className="size-4 text-accent-fg" />
          <h2 className="text-lg font-semibold text-foreground" id="settings-community-heading">
            Community Governance
          </h2>
        </div>
        <CommunityEditWindowForm record={byKey.get("community.edit_window_policy")} />
      </section>

      {/* Contribution Scoring */}
      <section aria-labelledby="settings-scoring-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Sliders aria-hidden="true" className="size-4 text-accent-fg" />
          <h2 className="text-lg font-semibold text-foreground" id="settings-scoring-heading">
            Contribution Scoring Parameters
          </h2>
        </div>
        <div className="grid gap-5">
          <ScoringMatrixForm
            maxPerField={100}
            record={byKey.get("scoring.weights")}
            settingKey="scoring.weights"
            title="Verified Contribution Weights"
            unitLabel="pts"
          />
          <ScoringMatrixForm
            maxPerField={50}
            record={byKey.get("scoring.daily_caps")}
            settingKey="scoring.daily_caps"
            title="Daily UTC Category Velocity Caps"
            unitLabel="max/day"
          />
        </div>
      </section>

      {/* Security */}
      <section aria-labelledby="settings-security-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Lock aria-hidden="true" className="size-4 text-accent-fg" />
          <h2 className="text-lg font-semibold text-foreground" id="settings-security-heading">
            Abuse Protection &amp; Security Thresholds
          </h2>
        </div>
        <AdaptiveCaptchaForm record={byKey.get("security.adaptive_captcha")} />
      </section>

      {/* Change History */}
      <section aria-labelledby="settings-history-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History aria-hidden="true" className="size-4 text-accent-fg" />
            <h2 className="text-lg font-semibold text-foreground" id="settings-history-heading">
              Audited Change History
            </h2>
          </div>
          <span className="text-xs text-muted">
            {historyPagination.totalCount} recorded change
            {historyPagination.totalCount === 1 ? "" : "s"}
          </span>
        </div>

        {history.length === 0 ? (
          <Card className="p-6 text-sm text-muted">
            No platform setting changes have been recorded yet. Default PRD policies are active.
          </Card>
        ) : (
          <div className="space-y-3">
            {history.map((entry) => (
              <Card className="p-4" key={entry.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {entry.settingKey}
                    </span>
                    <Badge tone="accent">
                      v{entry.previousVersion} → v{entry.newVersion}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted">
                    <span>{entry.changedByName}</span>
                    <span className="mx-1.5">·</span>
                    <span className="font-mono">{formatIsoTimestamp(entry.changedAt)}</span>
                  </div>
                </div>
                <p className="mt-2 text-sm text-foreground">{entry.changeReason}</p>
                <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                  <div className="rounded border border-border bg-background p-2.5">
                    <p className="font-semibold text-muted">Previous</p>
                    <pre className="mt-1 overflow-x-auto font-mono text-[11px] text-muted">
                      {JSON.stringify(entry.previousValue, null, 2)}
                    </pre>
                  </div>
                  <div className="rounded border border-border bg-background p-2.5">
                    <p className="font-semibold text-accent-fg">Updated</p>
                    <pre className="mt-1 overflow-x-auto font-mono text-[11px] text-foreground">
                      {JSON.stringify(entry.newValue, null, 2)}
                    </pre>
                  </div>
                </div>
              </Card>
            ))}

            {historyPagination.totalPages > 1 ? (
              <div className="flex items-center justify-between pt-2 text-xs text-muted">
                <span>
                  Page {historyPagination.page} of {historyPagination.totalPages}
                </span>
                <div className="flex gap-2">
                  {historyPagination.page > 1 ? (
                    <Link
                      className="rounded border border-border bg-surface px-3 py-1.5 font-medium text-foreground hover:bg-surface-elevated"
                      href={`/admin/settings?page=${historyPagination.page - 1}`}
                    >
                      Previous
                    </Link>
                  ) : null}
                  {historyPagination.page < historyPagination.totalPages ? (
                    <Link
                      className="rounded border border-border bg-surface px-3 py-1.5 font-medium text-foreground hover:bg-surface-elevated"
                      href={`/admin/settings?page=${historyPagination.page + 1}`}
                    >
                      Next
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
