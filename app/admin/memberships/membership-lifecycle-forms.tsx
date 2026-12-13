"use client";

import { useActionState } from "react";
import {
  reviewMembershipRenewalAction,
  setManagedMembershipStatusAction,
  updateMembershipLifecycleSettingsAction,
  type MembershipActionState,
} from "@/app/admin/memberships/actions";

const initialState: MembershipActionState = {};
const fieldClassName = "min-h-11 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3";

export function MembershipLifecycleSettingsForm({
  gracePeriodDays,
  expiryReminderDays,
  renewalModel,
  defaultTermMonths,
  academicMonth,
  academicDay,
}: {
  gracePeriodDays: number | null;
  expiryReminderDays: number[];
  renewalModel: string;
  defaultTermMonths: number;
  academicMonth: number | null;
  academicDay: number | null;
}) {
  const [state, formAction, pending] = useActionState(updateMembershipLifecycleSettingsAction, initialState);

  return (
    <form action={formAction} className="mt-4 grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-medium">
        Grace period (days)
        <input
          className={`${fieldClassName} mt-2`}
          defaultValue={gracePeriodDays ?? ""}
          max={180}
          min={0}
          name="grace_period_days"
          required
          type="number"
        />
      </label>
      <label className="text-sm font-medium">
        Expiry reminders (days before, comma-separated)
        <input
          className={`${fieldClassName} mt-2`}
          defaultValue={expiryReminderDays.join(", ")}
          name="expiry_reminder_days"
          placeholder="For example: 30, 7"
          type="text"
        />
      </label>
      <label className="text-sm font-medium">
        Renewal model
        <select className={`${fieldClassName} mt-2`} defaultValue={renewalModel} name="renewal_model">
          <option value="rolling">Rolling term</option>
          <option value="academic_period">Academic period</option>
        </select>
      </label>
      <label className="text-sm font-medium">
        Default membership term (months)
        <input
          className={`${fieldClassName} mt-2`}
          defaultValue={defaultTermMonths}
          max={60}
          min={1}
          name="default_term_months"
          required
          type="number"
        />
      </label>
      <label className="text-sm font-medium">
        Academic period expiry month (1–12)
        <input
          className={`${fieldClassName} mt-2`}
          defaultValue={academicMonth ?? ""}
          max={12}
          min={1}
          name="academic_period_expires_month"
          type="number"
        />
      </label>
      <label className="text-sm font-medium">
        Academic period expiry day (1–31)
        <input
          className={`${fieldClassName} mt-2`}
          defaultValue={academicDay ?? ""}
          max={31}
          min={1}
          name="academic_period_expires_day"
          type="number"
        />
      </label>
      <div className="sm:col-span-2">
        <button
          className="min-h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving..." : "Save lifecycle policy"}
        </button>
        {state.error && <p className="mt-3 text-sm text-red-400" role="alert">{state.error}</p>}
        {state.success && <p className="mt-3 text-sm text-[#56d364]" role="status">{state.success}</p>}
      </div>
    </form>
  );
}
export function MembershipRenewalReview({ requestId }: { requestId: string }) {
  const action = reviewMembershipRenewalAction.bind(null, requestId);
  const [approveState, approveAction, approving] = useActionState(action, initialState);
  const [rejectState, rejectAction, rejecting] = useActionState(action, initialState);

  return (
    <div className="mt-4 space-y-3">
      <form action={approveAction} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <input name="decision" type="hidden" value="approve" />
        <label className="text-sm font-medium">
          New last active day (UTC)
          <input className={`${fieldClassName} mt-2`} name="expiration_date" required type="date" />
        </label>
        <button
          className="min-h-11 rounded-md bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
          disabled={approving || rejecting}
          type="submit"
        >
          {approving ? "Approving..." : "Approve renewal"}
        </button>
        <label className="text-sm font-medium sm:col-span-2">
          Reviewer note (optional)
          <textarea className={`${fieldClassName} mt-2 min-h-20 py-2`} maxLength={2000} name="reviewer_note" />
        </label>
      </form>
      {approveState.error && <p className="text-sm text-red-400" role="alert">{approveState.error}</p>}
      <form action={rejectAction} className="flex flex-wrap items-end gap-3">
        <input name="decision" type="hidden" value="reject" />
        <label className="min-w-60 flex-1 text-sm font-medium">
          Note for declined request (optional)
          <input className={`${fieldClassName} mt-2`} maxLength={2000} name="reviewer_note" type="text" />
        </label>
        <button
          className="min-h-11 rounded-md border border-[var(--border)] px-4 font-semibold hover:border-red-400 disabled:opacity-60"
          disabled={approving || rejecting}
          type="submit"
        >
          {rejecting ? "Declining..." : "Decline renewal"}
        </button>
      </form>
      {rejectState.error && <p className="text-sm text-red-400" role="alert">{rejectState.error}</p>}
    </div>
  );
}
export function ManagedMembershipStatusControl({
  membershipId,
  currentStatus,
}: {
  membershipId: string;
  currentStatus: string;
}) {
  const action = setManagedMembershipStatusAction.bind(null, membershipId);
  const [state, formAction, pending] = useActionState(action, initialState);
  const statuses = ["suspended", "revoked", "alumni"].filter((status) => status !== currentStatus);

  return (
    <form
      action={formAction}
      className="grid gap-2 sm:grid-cols-[10rem_1fr_auto]"
      onSubmit={(event) => {
        if (!window.confirm("Change this member's status and revoke their active leadership and custom permissions?")) {
          event.preventDefault();
        }
      }}
    >
      <label className="sr-only" htmlFor={`managed-membership-status-${membershipId}`}>New membership status</label>
      <select className={fieldClassName} defaultValue={statuses[0]} id={`managed-membership-status-${membershipId}`} name="status">
        {statuses.map((status) => (
          <option key={status} value={status}>
            {status === "alumni" ? "Mark alumni" : status.charAt(0).toUpperCase() + status.slice(1)}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor={`managed-membership-reason-${membershipId}`}>Reason for membership status change</label>
      <input
        className={fieldClassName}
        id={`managed-membership-reason-${membershipId}`}
        maxLength={1000}
        minLength={1}
        name="reason"
        placeholder="Required reason for audit"
        required
        type="text"
      />
      <button
        className="min-h-11 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-red-400 disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Saving..." : "Change status"}
      </button>
      {state.error && <p className="text-sm text-red-400 sm:col-span-3" role="alert">{state.error}</p>}
      {state.success && <p className="text-sm text-[#56d364] sm:col-span-3" role="status">{state.success}</p>}
    </form>
  );
}
