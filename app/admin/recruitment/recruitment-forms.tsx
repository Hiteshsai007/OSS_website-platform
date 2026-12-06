"use client";

import { useActionState } from "react";
import {
  assignRecruitmentReviewerAction,
  createRecruitmentCycleAction,
  reviewRecruitmentApplicationAction,
  permitMembershipReapplicationAction,
  setRecruitmentCycleStatusAction,
  submitRecruitmentEvaluationAction,
  type RecruitmentAdminActionState,
} from "@/app/admin/recruitment/actions";

const initialState: RecruitmentAdminActionState = {};
const inputClass = "mt-2 h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm";
const textAreaClass = "mt-2 min-h-20 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm";

export function CreateRecruitmentCycleForm() {
  const [state, formAction, pending] = useActionState(createRecruitmentCycleAction, initialState);

  return (
    <form action={formAction} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]">
      <label className="block text-sm font-medium">
        Cycle name
        <input className={inputClass} maxLength={120} name="name" required />
      </label>
      <label className="block text-sm font-medium">
        Opens on
        <input className={inputClass} name="opens_on" required type="date" />
      </label>
      <label className="block text-sm font-medium">
        Closes on
        <input className={inputClass} name="closes_on" required type="date" />
      </label>
      <button
        className="self-end rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Creating..." : "Create cycle"}
      </button>
      <ActionMessage state={state} className="sm:col-span-2 lg:col-span-4" />
    </form>
  );
}

export function RecruitmentCycleStatusControl({
  cycleId,
  nextStatus,
}: {
  cycleId: string;
  nextStatus: "open" | "closed";
}) {
  const action = setRecruitmentCycleStatusAction.bind(null, cycleId);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <div>
      <form action={formAction}>
        <input name="status" type="hidden" value={nextStatus} />
        <button
          className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:border-[#56d364] disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving..." : nextStatus === "open" ? "Open cycle" : "Close cycle"}
        </button>
      </form>
      <ActionMessage state={state} />
    </div>
  );
}

type ReviewerOption = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  can_make_final_decision: boolean;
};

export function ReviewerAssignmentForm({
  applicationId,
  reviewerId,
  reviewers,
}: {
  applicationId: string;
  reviewerId: string | null;
  reviewers: ReviewerOption[];
}) {
  const action = assignRecruitmentReviewerAction.bind(null, applicationId);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form action={formAction} className="mt-3 flex flex-wrap items-end gap-2">
      <label className="min-w-52 flex-1 text-xs font-medium">
        Assigned reviewer
        <select className={inputClass} defaultValue={reviewerId ?? ""} name="reviewer_id">
          <option value="">Unassigned</option>
          {reviewers.map((reviewer) => (
            <option key={reviewer.user_id} value={reviewer.user_id}>
              {reviewer.display_name || reviewer.email || "Recruitment reviewer"}
            </option>
          ))}
        </select>
      </label>
      <label className="min-w-52 flex-1 text-xs font-medium">
        Assignment note (optional)
        <input className={inputClass} maxLength={2000} name="note" />
      </label>
      <button
        className="rounded-md border border-[var(--border)] px-3 py-2.5 text-xs font-semibold hover:border-[#56d364] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Saving..." : "Save reviewer"}
      </button>
      <ActionMessage state={state} className="basis-full" />
    </form>
  );
}

export function RecruitmentStatusControl({
  applicationId,
  status,
  label,
  canMakeFinalDecision,
  interviewScheduled,
}: {
  applicationId: string;
  status: string;
  label: string;
  canMakeFinalDecision?: boolean;
  interviewScheduled?: boolean;
}) {
  const action = reviewRecruitmentApplicationAction.bind(null, applicationId);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form action={formAction}>
      <input name="status" type="hidden" value={status} />
      {interviewScheduled && (
        <fieldset className="mb-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Interview time (UTC)
            <input className={inputClass} name="interview_at" required type="datetime-local" />
          </label>
          <label className="text-sm font-medium">
            Interview details
            <input className={inputClass} maxLength={2000} name="interview_details" required />
          </label>
        </fieldset>
      )}
      {status === "selected" && (
        <label className="mb-3 block text-sm font-medium">
          Membership last active date
          <input className={inputClass} name="membership_expiration_date" required type="date" />
        </label>
      )}
      {canMakeFinalDecision && (
        <label className="mb-3 block text-sm font-medium">
          Decision note (optional)
          <textarea className={textAreaClass} maxLength={2000} name="note" />
        </label>
      )}
      <button
        className="rounded-md bg-[#1f6f3a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Saving..." : label}
      </button>
      <ActionMessage state={state} className="mt-2" />
    </form>
  );
}

export function RecruitmentEvaluationForm({
  applicationId,
  evaluation,
}: {
  applicationId: string;
  evaluation?: RecruitmentEvaluation;
}) {
  const action = submitRecruitmentEvaluationAction.bind(null, applicationId);
  const [state, formAction, pending] = useActionState(action, initialState);
  const fields = [
    ["technical_score", "Technical knowledge"],
    ["problem_solving_score", "Problem-solving"],
    ["communication_score", "Communication"],
    ["teamwork_score", "Teamwork"],
    ["initiative_score", "Initiative and learning"],
    ["availability_score", "Availability"],
  ] as const;

  return (
    <form action={formAction} className="mt-4 rounded-lg border border-[var(--border)] p-4">
      <h4 className="font-semibold">Reviewer evaluation</h4>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([name, label]) => (
          <label className="text-xs font-medium" key={name}>
            {label} (1–5)
            <select
              className={inputClass}
              defaultValue={String(evaluation?.[name] ?? 3)}
              name={name}
              required
            >
              {[1, 2, 3, 4, 5].map((score) => (
                <option key={score} value={score}>{score}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label className="mt-3 block text-sm font-medium">
        Notes
        <textarea className={textAreaClass} defaultValue={evaluation?.notes ?? ""} maxLength={2000} name="notes" />
      </label>
      <button
        className="mt-3 rounded-md bg-[#1f6f3a] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Saving..." : "Save evaluation"}
      </button>
      <ActionMessage state={state} className="mt-2" />
    </form>
  );
}

export type RecruitmentEvaluation = {
  reviewer_id: string;
  reviewer_name: string | null;
  technical_score: number;
  problem_solving_score: number;
  communication_score: number;
  teamwork_score: number;
  initiative_score: number;
  availability_score: number;
  notes: string;
  submitted_at: string;
};

function ActionMessage({
  state,
  className = "",
}: {
  state: RecruitmentAdminActionState;
  className?: string;
}) {
  if (!state.error && !state.success) return null;

  return (
    <p
      className={`${className} text-xs ${state.error ? "text-red-400" : "text-[#56d364]"}`}
      role={state.error ? "alert" : "status"}
    >
      {state.error ?? state.success}
    </p>
  );
}

export function PermitReapplicationForm({ applicationId }: { applicationId: string }) {
  const [state, formAction, pending] = useActionState(permitMembershipReapplicationAction.bind(null, applicationId), initialState);
  return <form action={formAction}>
    <button className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:border-[#56d364] disabled:opacity-60" disabled={pending} type="submit">
      {pending ? "Saving..." : "Allow one reapplication"}
    </button>
    <ActionMessage state={state} className="mt-2" />
  </form>;
}
