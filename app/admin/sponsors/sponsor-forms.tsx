"use client";

import { useActionState } from "react";
import {
  addSponsorCommunicationAction,
  saveSponsorAction,
  saveSponsorTierAction,
  setSponsorTierApprovalAction,
  setSponsorPublicApprovalAction,
  updateSponsorPipelineAction,
  type SponsorActionState,
} from "@/app/admin/sponsors/actions";
import {
  sponsorCommunicationTypes,
  sponsorPipelineStatuses,
  sponsorshipStatuses,
  type AdminSponsor,
  type AdminSponsorTier,
  type SponsorCommunicationRow,
} from "@/lib/sponsor-schema";

const initialState: SponsorActionState = {};
const inputClass =
  "mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm";
const textAreaClass =
  "mt-2 min-h-20 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm";

function StatusNotice({ state }: { state: SponsorActionState }) {
  return (
    <>
      {state.error ? (
        <p className="text-sm text-red-400 sm:col-span-2">{state.error}</p>
      ) : null}
      {state.success ? (
        <p className="text-sm text-[#56d364] sm:col-span-2">{state.success}</p>
      ) : null}
    </>
  );
}

export function CreateSponsorTierForm({ canApprove }: { canApprove: boolean }) {
  return <SponsorTierForm canApprove={canApprove} />;
}

export function EditSponsorTierForm({ tier, canApprove }: { tier: AdminSponsorTier; canApprove: boolean }) {
  return <SponsorTierForm canApprove={canApprove} tier={tier} />;
}

function SponsorTierForm({ canApprove, tier }: { canApprove: boolean; tier?: AdminSponsorTier }) {
  const action = saveSponsorTierAction.bind(null, tier?.tier_id ?? null);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form
      action={formAction}
      className="mt-4 grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 sm:grid-cols-2"
    >
      <label className="block text-sm font-medium">
        Tier name
        <input className={inputClass} defaultValue={tier?.name} maxLength={80} minLength={2} name="name" required />
      </label>
      <label className="block text-sm font-medium">
        Slug
        <input
          className={inputClass}
          defaultValue={tier?.slug}
          name="slug"
          pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
          placeholder="gold-partner"
          required
        />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Description
        <input className={inputClass} defaultValue={tier?.description} maxLength={500} name="description" />
      </label>
      <label className="block text-sm font-medium">
        Optional amount label
        <input className={inputClass} defaultValue={tier?.amount_label} maxLength={60} name="amountLabel" placeholder="$2,500 / year" />
      </label>
      <label className="block text-sm font-medium">
        Display order
        <input className={inputClass} defaultValue={tier?.display_order ?? 0} min={0} name="displayOrder" type="number" />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Benefits (one per line)
        <textarea className={textAreaClass} defaultValue={tier?.benefits.join("\n")} name="benefits" />
      </label>
      <div className="flex flex-wrap gap-5 text-sm sm:col-span-2">
        <label className="inline-flex items-center gap-2">
          <input defaultChecked={tier?.is_active ?? true} name="isActive" type="checkbox" />
          Active
        </label>
        <label className="inline-flex items-center gap-2">
          <input defaultChecked={tier?.featured ?? false} name="featured" type="checkbox" />
          Featured
        </label>
        <label className="inline-flex items-center gap-2">
          <input defaultChecked={tier?.is_custom ?? false} name="isCustom" type="checkbox" />
          Custom package
        </label>
        {canApprove ? (
          <label className="inline-flex items-center gap-2">
            <input name="isApproved" type="checkbox" />
            Approve for public directory
          </label>
        ) : null}
      </div>
      <StatusNotice state={state} />
      <div className="sm:col-span-2">
        <button
          className="rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving..." : tier ? "Save tier changes" : "Create tier"}
        </button>
      </div>
    </form>
  );
}

export function SponsorTierApprovalControl({ tier, canApprove }: { tier: AdminSponsorTier; canApprove: boolean }) {
  const action = setSponsorTierApprovalAction.bind(null, tier.tier_id, !tier.is_approved);
  const [state, formAction, pending] = useActionState(action, initialState);
  if (!canApprove) return null;
  return (
    <form action={formAction} className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
      <button className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-semibold disabled:opacity-60" disabled={pending} type="submit">
        {pending ? "Saving..." : tier.is_approved ? "Remove approval" : "Approve tier"}
      </button>
      <StatusNotice state={state} />
    </form>
  );
}

export function CreateSponsorForm({ tiers }: { tiers: AdminSponsorTier[] }) {
  const action = saveSponsorAction.bind(null, null);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form
      action={formAction}
      className="mt-4 grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 sm:grid-cols-2"
    >
      <label className="block text-sm font-medium">
        Organization name
        <input
          className={inputClass}
          maxLength={120}
          minLength={2}
          name="organizationName"
          required
        />
      </label>
      <label className="block text-sm font-medium">
        Slug
        <input
          className={inputClass}
          name="slug"
          pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
          placeholder="openinfra-corp"
          required
        />
      </label>
      <label className="block text-sm font-medium">
        Tier
        <select className={inputClass} defaultValue="" name="tierId">
          <option value="">Unassigned</option>
          {tiers.map((tier) => (
            <option key={tier.tier_id} value={tier.tier_id}>
              {tier.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Website URL
        <input className={inputClass} name="websiteUrl" placeholder="https://example.com" type="url" />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Logo URL
        <input className={inputClass} name="logoUrl" placeholder="https://example.com/logo.png" type="url" />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Public description
        <textarea className={textAreaClass} maxLength={1000} name="publicDescription" />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Approved benefits (one per line)
        <textarea className={textAreaClass} name="approvedBenefits" />
      </label>
      <label className="block text-sm font-medium">
        Private contact name
        <input className={inputClass} maxLength={120} name="privateContactName" />
      </label>
      <label className="block text-sm font-medium">
        Private contact email
        <input className={inputClass} maxLength={160} name="privateContactEmail" type="email" />
      </label>
      <label className="block text-sm font-medium">
        Private contact phone
        <input className={inputClass} maxLength={60} name="privateContactPhone" />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Internal notes (never public)
        <textarea className={textAreaClass} maxLength={2000} name="internalNotes" />
      </label>
      <StatusNotice state={state} />
      <div className="sm:col-span-2">
        <button
          className="rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving..." : "Add sponsor"}
        </button>
      </div>
    </form>
  );
}

export function SponsorAdminControls({
  sponsor,
  canManage,
  canApprove,
  communications,
}: {
  sponsor: AdminSponsor;
  canManage: boolean;
  canApprove: boolean;
  communications: SponsorCommunicationRow[];
}) {
  const pipelineAction = updateSponsorPipelineAction.bind(null, sponsor.sponsor_id);
  const [pipelineState, pipelineFormAction, pipelinePending] = useActionState(
    pipelineAction,
    initialState,
  );

  const approveAction = setSponsorPublicApprovalAction.bind(
    null,
    sponsor.sponsor_id,
    !sponsor.is_approved_public,
  );
  const [approveState, approveFormAction, approvePending] = useActionState(
    approveAction,
    initialState,
  );

  const commAction = addSponsorCommunicationAction.bind(null, sponsor.sponsor_id);
  const [commState, commFormAction, commPending] = useActionState(
    commAction,
    initialState,
  );

  return (
    <div className="mt-4 space-y-4 border-t border-[var(--border)] pt-4">
      {communications.length > 0 ? (
        <details className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
          <summary className="cursor-pointer text-xs font-semibold">Communication log ({communications.length})</summary>
          <ul className="mt-3 space-y-3">
            {communications.map((communication) => (
              <li className="border-t border-[var(--border)] pt-2 text-xs" key={communication.communication_id}>
                <p className="font-medium">{communication.entry_type} · {communication.author_name ?? "Unknown author"}</p>
                <p className="mt-1 text-[var(--muted)]">{communication.summary}</p>
                <p className="mt-1 text-[var(--muted)]">
                  {communication.follow_up_on ? `Follow up: ${communication.follow_up_on} · ` : ""}
                  {new Date(communication.created_at).toLocaleString()}
                </p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {canApprove ? (
        <form action={approveFormAction} className="flex flex-wrap items-center gap-3">
          <button
            className="rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--background)] disabled:opacity-60"
            disabled={approvePending}
            type="submit"
          >
            {sponsor.is_approved_public
              ? "Remove from public directory"
              : "Approve for public directory"}
          </button>
          {approveState.error ? (
            <span className="text-xs text-red-400">{approveState.error}</span>
          ) : null}
          {approveState.success ? (
            <span className="text-xs text-[#56d364]">{approveState.success}</span>
          ) : null}
        </form>
      ) : null}

      {canManage ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <form
            action={pipelineFormAction}
            className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 sm:grid-cols-2"
          >
            <label className="text-xs font-medium">
              Pipeline stage
              <select
                className={inputClass}
                defaultValue={sponsor.pipeline_status}
                name="pipelineStatus"
              >
                {sponsorPipelineStatuses.map((status) => (
                  <option key={status} value={status}>
                    {status.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Sponsorship status
              <select
                className={inputClass}
                defaultValue={sponsor.sponsorship_status}
                name="sponsorshipStatus"
              >
                {sponsorshipStatuses.map((status) => (
                  <option key={status} value={status}>
                    {status.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Renewal date
              <input
                className={inputClass}
                defaultValue={sponsor.renewal_on ?? ""}
                name="renewalOn"
                type="date"
              />
            </label>
            <label className="text-xs font-medium">
              Pipeline note
              <input className={inputClass} name="note" placeholder="Optional handover or status note" />
            </label>
            <StatusNotice state={pipelineState} />
            <div className="sm:col-span-2">
              <button
                className="rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                disabled={pipelinePending}
                type="submit"
              >
                {pipelinePending ? "Updating..." : "Update pipeline"}
              </button>
            </div>
          </form>

          <form
            action={commFormAction}
            className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 sm:grid-cols-2"
          >
            <label className="text-xs font-medium">
              Entry type
              <select className={inputClass} defaultValue="note" name="entryType">
                {sponsorCommunicationTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Follow-up reminder
              <input className={inputClass} name="followUpOn" type="date" />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Communication summary
              <input
                className={inputClass}
                minLength={3}
                name="summary"
                placeholder="Call notes, email summary, or handover context"
                required
              />
            </label>
            <StatusNotice state={commState} />
            <div className="sm:col-span-2">
              <button
                className="rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                disabled={commPending}
                type="submit"
              >
                {commPending ? "Logging..." : "Log communication"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
