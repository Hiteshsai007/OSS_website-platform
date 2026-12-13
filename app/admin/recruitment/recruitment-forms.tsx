"use client";

import { useActionState, useState } from "react";
import {
  assignRecruitmentReviewerAction,
  createRecruitmentCycleAction,
  replaceRecruitmentFormFieldsAction,
  replaceRecruitmentRubricAction,
  reviewRecruitmentApplicationAction,
  permitMembershipReapplicationAction,
  setRecruitmentCycleStatusAction,
  submitRecruitmentEvaluationAction,
  type RecruitmentAdminActionState,
} from "@/app/admin/recruitment/actions";
import {
  DEFAULT_RECRUITMENT_RUBRIC,
  recruitmentRecommendationLabels,
  recruitmentRecommendations,
} from "@/lib/recruitment-schema";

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
  interviewScheduled,
}: {
  applicationId: string;
  status: string;
  label: string;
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
      <label className="mb-3 block text-sm font-medium">
        Internal review note (optional)
        <textarea className={textAreaClass} maxLength={2000} name="note" />
      </label>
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
  rubric,
}: {
  applicationId: string;
  evaluation?: RecruitmentEvaluation;
  rubric: { dimension_key: string; label: string }[];
}) {
  const action = submitRecruitmentEvaluationAction.bind(null, applicationId);
  const [state, formAction, pending] = useActionState(action, initialState);
  const dimensions = rubric.length > 0 ? rubric : DEFAULT_RECRUITMENT_RUBRIC.map((entry) => ({
    dimension_key: entry.dimension_key,
    label: entry.label,
  }));

  return (
    <form action={formAction} className="mt-4 rounded-lg border border-[var(--border)] p-4">
      <h4 className="font-semibold">Reviewer evaluation</h4>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {dimensions.map(({ dimension_key: key, label }) => (
          <label className="text-xs font-medium" key={key}>
            {label} (1–5)
            <select
              className={inputClass}
              defaultValue={String(evaluation?.scores?.[key] ?? 3)}
              name={`score_${key}`}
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
        Recommendation
        <select
          className={inputClass}
          defaultValue={evaluation?.recommendation ?? ""}
          name="recommendation"
        >
          <option value="">No recommendation</option>
          {recruitmentRecommendations.map((value) => (
            <option key={value} value={value}>
              {recruitmentRecommendationLabels[value]}
            </option>
          ))}
        </select>
      </label>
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
  scores: Record<string, number>;
  recommendation: string | null;
  technical_score: number | null;
  problem_solving_score: number | null;
  communication_score: number | null;
  teamwork_score: number | null;
  initiative_score: number | null;
  availability_score: number | null;
  notes: string;
  submitted_at: string;
};

type RubricDimensionRow = { dimension_key: string; label: string };

export function RubricEditorForm({
  cycleId,
  rubric,
}: {
  cycleId: string;
  rubric: RubricDimensionRow[];
}) {
  const action = replaceRecruitmentRubricAction.bind(null, cycleId);
  const [state, formAction, pending] = useActionState(action, initialState);
  const [rows, setRows] = useState<RubricDimensionRow[]>(
    rubric.length > 0 ? rubric : [{ dimension_key: "", label: "" }],
  );

  return (
    <form action={formAction} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="text-sm font-semibold">Evaluation rubric</h3>
      <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
        Dimension keys are lowercase identifiers used to store scores; labels are shown to reviewers.
        Leave this list as-is to keep the six built-in dimensions.
      </p>
      <input name="dimensions" type="hidden" value={JSON.stringify(rows)} />
      <div className="mt-3 space-y-2">
        {rows.map((row, index) => (
          <div className="flex flex-wrap items-center gap-2" key={index}>
            <input
              aria-label={`Rubric dimension key ${index + 1}`}
              className="h-9 w-44 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
              maxLength={40}
              onChange={(event) => {
                const next = [...rows];
                next[index] = { ...next[index], dimension_key: event.target.value };
                setRows(next);
              }}
              placeholder="dimension_key"
              value={row.dimension_key}
            />
            <input
              aria-label={`Rubric dimension label ${index + 1}`}
              className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
              maxLength={120}
              onChange={(event) => {
                const next = [...rows];
                next[index] = { ...next[index], label: event.target.value };
                setRows(next);
              }}
              placeholder="Label shown to reviewers"
              value={row.label}
            />
            <button
              className="rounded-md border border-[var(--border)] px-2 py-1.5 text-xs hover:bg-[var(--background)]"
              onClick={() => setRows(rows.filter((_, rowIndex) => rowIndex !== index))}
              type="button"
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--background)]"
          disabled={rows.length >= 20}
          onClick={() => setRows([...rows, { dimension_key: "", label: "" }])}
          type="button"
        >
          Add dimension
        </button>
        <button
          className="rounded-md bg-[#1f6f3a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving..." : "Save rubric"}
        </button>
      </div>
      <ActionMessage state={state} className="mt-2" />
    </form>
  );
}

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

type FormFieldRow = { field_key: string; label: string; field_type: string; required: boolean };

export function FormFieldsEditorForm({
  cycleId,
  formFields,
}: {
  cycleId: string;
  formFields: FormFieldRow[];
}) {
  const action = replaceRecruitmentFormFieldsAction.bind(null, cycleId);
  const [state, formAction, pending] = useActionState(action, initialState);
  const [rows, setRows] = useState<FormFieldRow[]>(formFields);

  return (
    <form action={formAction} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="text-sm font-semibold">Application form questions</h3>
      <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
        Extra questions asked on this cycle&apos;s application form, on top of the standard fields.
        Save an empty list to remove them.
      </p>
      <input name="fields" type="hidden" value={JSON.stringify(rows)} />
      <div className="mt-3 space-y-2">
        {rows.map((row, index) => (
          <div className="flex flex-wrap items-center gap-2" key={index}>
            <input
              aria-label={`Question key ${index + 1}`}
              className="h-9 w-40 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
              maxLength={40}
              onChange={(event) => {
                const next = [...rows];
                next[index] = { ...next[index], field_key: event.target.value };
                setRows(next);
              }}
              placeholder="question_key"
              value={row.field_key}
            />
            <input
              aria-label={`Question label ${index + 1}`}
              className="h-9 min-w-40 flex-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
              maxLength={120}
              onChange={(event) => {
                const next = [...rows];
                next[index] = { ...next[index], label: event.target.value };
                setRows(next);
              }}
              placeholder="Label shown to applicants"
              value={row.label}
            />
            <select
              aria-label={`Question type ${index + 1}`}
              className="h-9 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
              onChange={(event) => {
                const next = [...rows];
                next[index] = { ...next[index], field_type: event.target.value };
                setRows(next);
              }}
              value={row.field_type}
            >
              <option value="text">Short text</option>
              <option value="textarea">Long text</option>
            </select>
            <label className="flex items-center gap-1 text-xs">
              <input
                checked={row.required}
                onChange={(event) => {
                  const next = [...rows];
                  next[index] = { ...next[index], required: event.target.checked };
                  setRows(next);
                }}
                type="checkbox"
              />
              Required
            </label>
            <button
              className="rounded-md border border-[var(--border)] px-2 py-1.5 text-xs hover:bg-[var(--background)]"
              onClick={() => setRows(rows.filter((_, rowIndex) => rowIndex !== index))}
              type="button"
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--background)]"
          disabled={rows.length >= 20}
          onClick={() => setRows([...rows, { field_key: "", label: "", field_type: "text", required: false }])}
          type="button"
        >
          Add question
        </button>
        <button
          className="rounded-md bg-[#1f6f3a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving..." : "Save questions"}
        </button>
      </div>
      <ActionMessage state={state} className="mt-2" />
    </form>
  );
}
