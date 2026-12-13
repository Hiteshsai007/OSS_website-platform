"use client";

import { useState, useActionState } from "react";
import {
  submitRecruitmentApplicationAction,
  type RecruitmentActionState,
} from "@/app/recruitment/actions";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/form-controls";

const initialState: RecruitmentActionState = {};

export function RecruitmentApplicationForm({
  cycleId,
  applicantEmail,
}: {
  cycleId: string;
  applicantEmail: string;
}) {
  const [state, formAction, pending] = useActionState(submitRecruitmentApplicationAction, initialState);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Each submission consumes the Turnstile token server-side. The action has
  // already captured the token from the form data at dispatch time, so issue a
  // fresh challenge immediately for the next attempt (mirrors auth-form.tsx).
  const handleFormAction = (formData: FormData) => {
    formAction(formData);
    setTurnstileToken(null);
    setTurnstileResetKey((key) => key + 1);
  };

  return (
    <form action={handleFormAction} className="mt-6 space-y-6" encType="multipart/form-data">
      <input name="cycle_id" type="hidden" value={cycleId} />
      <input name="turnstile_token" type="hidden" value={turnstileToken ?? ""} />
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}

      <Card className="grid gap-5 bg-background sm:grid-cols-2">
        <p className="text-sm leading-6 text-muted sm:col-span-2">
          Your verified account email will be attached to this private application:{" "}
          <span className="font-medium text-foreground">{applicantEmail}</span>
        </p>
        <Field label="Full name" maxLength={120} name="applicant_name" required />
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Applicant type</span>
          <Select defaultValue="svit_student" name="applicant_type">
            <option value="svit_student">SVIT student</option>
            <option value="external">External applicant</option>
          </Select>
        </label>
        <Field label="USN / student ID" maxLength={60} name="student_id" />
        <Field label="Branch" maxLength={120} name="branch" />
        <Field label="Academic year" maxLength={40} name="academic_year" placeholder="For example, third year" />
        <Field label="Semester" maxLength={40} name="semester" placeholder="For example, fifth semester" />
        <Field label="Phone number" maxLength={30} name="phone" required type="tel" />
        <Field label="GitHub profile URL" maxLength={2048} name="github_url" type="url" />
        <Field label="LinkedIn profile URL" maxLength={2048} name="linkedin_url" type="url" />
        <label className="block space-y-1.5 sm:col-span-2">
          <span className="block text-sm font-medium">Skills</span>
          <Textarea maxLength={2000} name="skills" required />
        </label>
        <label className="block space-y-1.5 sm:col-span-2">
          <span className="block text-sm font-medium">Interests</span>
          <Textarea maxLength={2000} name="interests" required />
        </label>
        <p className="text-sm text-muted sm:col-span-2">No prior project or work experience? You can write “None yet” in those fields.</p>
        <TextAreaField label="Projects" maxLength={4000} name="projects" />
        <TextAreaField label="Experience" maxLength={4000} name="experience" />
        <TextAreaField label="Why do you want to join?" maxLength={4000} name="reason_for_joining" />
        <TextAreaField label="How do you plan to contribute?" maxLength={4000} name="intended_contribution" />
        <Field
          label="Preferred team"
          maxLength={120}
          name="preferred_team"
          placeholder="For example, web development"
          required
        />
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Availability</span>
          <Textarea maxLength={2000} name="availability" required />
        </label>
        <label className="block space-y-1.5 sm:col-span-2">
          <span className="block text-sm font-medium">Resume (optional PDF, up to 5 MB)</span>
          <input
            accept="application/pdf,.pdf"
            className="block w-full rounded-md border border-control-border bg-surface p-2 text-sm text-muted file:mr-3 file:rounded-md file:border-0 file:bg-background file:px-3 file:py-2 file:text-sm file:font-semibold file:text-foreground"
            name="resume"
            type="file"
          />
          <span className="block text-xs text-muted">
            Resumes are stored privately and are visible only to you and authorized recruitment staff.
          </span>
        </label>
      </Card>

      <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileResetKey} />

      <Button loading={pending} type="submit" variant="primary">
        {pending ? "Submitting..." : "Submit application"}
      </Button>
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
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <Input name={name} {...attributes} />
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
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <Textarea maxLength={maxLength} name={name} required />
    </label>
  );
}
