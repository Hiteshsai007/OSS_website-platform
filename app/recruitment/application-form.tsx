"use client";

import { useActionState } from "react";
import {
  submitRecruitmentApplicationAction,
  type RecruitmentActionState,
} from "@/app/recruitment/actions";

const initialState: RecruitmentActionState = {};
const inputClass = "mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm";
const textAreaClass = "mt-2 min-h-24 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm";

export function RecruitmentApplicationForm({
  cycleId,
  applicantEmail,
}: {
  cycleId: string;
  applicantEmail: string;
}) {
  const [state, formAction, pending] = useActionState(submitRecruitmentApplicationAction, initialState);

  return (
    <form action={formAction} className="mt-6 space-y-6" encType="multipart/form-data">
      <input name="cycle_id" type="hidden" value={cycleId} />
      {state.error && (
        <p aria-live="polite" className="rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {state.error}
        </p>
      )}

      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <p className="text-sm leading-6 text-[var(--muted)] sm:col-span-2">
          Your verified account email will be attached to this private application: <span className="font-medium text-[var(--foreground)]">{applicantEmail}</span>
        </p>
        <Field label="Full name" name="applicant_name" required maxLength={120} />
        <label className="block">
          <span className="text-sm font-medium">Applicant type</span>
          <select className={inputClass} defaultValue="svit_student" name="applicant_type">
            <option value="svit_student">SVIT student</option>
            <option value="external">External applicant</option>
          </select>
        </label>
        <Field label="USN / student ID" name="student_id" maxLength={60} />
        <Field label="Branch" name="branch" maxLength={120} />
        <Field label="Academic year" name="academic_year" maxLength={40} placeholder="For example, third year" />
        <Field label="Semester" name="semester" maxLength={40} placeholder="For example, fifth semester" />
        <Field label="Phone number" name="phone" required maxLength={30} type="tel" />
        <Field label="GitHub profile URL" name="github_url" maxLength={2048} type="url" />
        <Field label="LinkedIn profile URL" name="linkedin_url" maxLength={2048} type="url" />
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Skills</span>
          <textarea className={textAreaClass} maxLength={2000} name="skills" required />
        </label>
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Interests</span>
          <textarea className={textAreaClass} maxLength={2000} name="interests" required />
        </label>
        <TextAreaField label="Projects" name="projects" maxLength={4000} />
        <TextAreaField label="Experience" name="experience" maxLength={4000} />
        <TextAreaField label="Why do you want to join?" name="reason_for_joining" maxLength={4000} />
        <TextAreaField label="How do you plan to contribute?" name="intended_contribution" maxLength={4000} />
        <Field
          label="Preferred team"
          name="preferred_team"
          required
          maxLength={120}
          placeholder="For example, web development"
        />
        <label className="block">
          <span className="text-sm font-medium">Availability</span>
          <textarea className={textAreaClass} maxLength={2000} name="availability" required />
        </label>
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Resume (optional PDF, up to 5 MB)</span>
          <input
            accept="application/pdf,.pdf"
            className="mt-2 block w-full text-sm text-[var(--muted)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--surface)] file:px-3 file:py-2 file:text-sm file:font-semibold file:text-[var(--foreground)]"
            name="resume"
            type="file"
          />
          <span className="mt-1 block text-xs text-[var(--muted)]">
            Resumes are stored privately and are visible only to you and authorized recruitment staff.
          </span>
        </label>
      </section>

      <button
        className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Submitting..." : "Submit application"}
      </button>
    </form>
  );
}

function Field({
  label,
  name,
  ...attributes
}: {
  label: string;
  name: string;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <input className={inputClass} name={name} {...attributes} />
    </label>
  );
}

function TextAreaField({
  label,
  name,
  maxLength,
}: {
  label: string;
  name: string;
  maxLength: number;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <textarea className={textAreaClass} maxLength={maxLength} name={name} required />
    </label>
  );
}
