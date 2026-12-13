"use client";

import { useState, useActionState, type ChangeEvent } from "react";
import {
  submitRecruitmentApplicationAction,
  type RecruitmentActionState,
} from "@/app/recruitment/actions";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/form-controls";
import type { RecruitmentFormField } from "@/lib/recruitment-schema";

const initialState: RecruitmentActionState = {};

const emptyFields = {
  applicant_name: "",
  applicant_type: "svit_student",
  student_id: "",
  branch: "",
  academic_year: "",
  semester: "",
  phone: "",
  github_url: "",
  linkedin_url: "",
  skills: "",
  interests: "",
  projects: "",
  experience: "",
  reason_for_joining: "",
  intended_contribution: "",
  preferred_team: "",
  availability: "",
};

export function RecruitmentApplicationForm({
  cycleId,
  applicantEmail,
  customFields = [],
}: {
  cycleId: string;
  applicantEmail: string;
  customFields?: RecruitmentFormField[];
}) {
  const [state, formAction, pending] = useActionState(submitRecruitmentApplicationAction, initialState);
  const [fields, setFields] = useState(emptyFields);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Controlled fields survive an errored server action — React resets
  // uncontrolled form inputs (including the file input) after every action,
  // which used to discard the entire application whenever CAPTCHA
  // verification failed (CodeRabbit PR #130 review).
  const setField = (key: keyof typeof emptyFields) => (value: string) => {
    setFields((previous) => ({ ...previous, [key]: value }));
  };

  const setCustomValue = (key: string) => (value: string) => {
    setCustomValues((previous) => ({ ...previous, [key]: value }));
  };

  const handleResumeChange = (event: ChangeEvent<HTMLInputElement>) => {
    setResumeFile(event.target.files?.[0] ?? null);
  };

  // Each submission consumes the Turnstile token server-side. The action has
  // already captured the token from the form data at dispatch time, so issue a
  // fresh challenge immediately for the next attempt (mirrors auth-form.tsx).
  // The same is true for the resume: React empties the file input after the
  // action, so re-attach the retained File before the next dispatch.
  const handleFormAction = (formData: FormData) => {
    if (resumeFile && formData.get("resume") instanceof File && (formData.get("resume") as File).size === 0) {
      formData.set("resume", resumeFile, resumeFile.name);
    }
    formAction(formData);
    setTurnstileToken(null);
    setTurnstileResetKey((key) => key + 1);
  };

  return (
    <form action={handleFormAction} className="mt-6 space-y-6">
      <input name="cycle_id" type="hidden" value={cycleId} />
      <input name="turnstile_token" type="hidden" value={turnstileToken ?? ""} />
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}

      <Card className="grid gap-5 bg-background sm:grid-cols-2">
        <p className="text-sm leading-6 text-muted sm:col-span-2">
          Your verified account email will be attached to this private application:{" "}
          <span className="font-medium text-foreground">{applicantEmail}</span>
        </p>
        <Field label="Full name" maxLength={120} name="applicant_name" onChange={setField("applicant_name")} required value={fields.applicant_name} />
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Applicant type</span>
          <Select
            name="applicant_type"
            onChange={(event) => setField("applicant_type")(event.target.value)}
            value={fields.applicant_type}
          >
            <option value="svit_student">SVIT student</option>
            <option value="external">External applicant</option>
          </Select>
        </label>
        <Field label="USN / student ID" maxLength={60} name="student_id" onChange={setField("student_id")} value={fields.student_id} />
        <Field label="Branch" maxLength={120} name="branch" onChange={setField("branch")} value={fields.branch} />
        <Field label="Academic year" maxLength={40} name="academic_year" onChange={setField("academic_year")} placeholder="For example, third year" value={fields.academic_year} />
        <Field label="Semester" maxLength={40} name="semester" onChange={setField("semester")} placeholder="For example, fifth semester" value={fields.semester} />
        <Field label="Phone number" maxLength={30} name="phone" onChange={setField("phone")} required type="tel" value={fields.phone} />
        <Field label="GitHub profile URL" maxLength={2048} name="github_url" onChange={setField("github_url")} type="url" value={fields.github_url} />
        <Field label="LinkedIn profile URL" maxLength={2048} name="linkedin_url" onChange={setField("linkedin_url")} type="url" value={fields.linkedin_url} />
        <label className="block space-y-1.5 sm:col-span-2">
          <span className="block text-sm font-medium">Skills</span>
          <Textarea maxLength={2000} name="skills" onChange={(event) => setField("skills")(event.target.value)} required value={fields.skills} />
        </label>
        <label className="block space-y-1.5 sm:col-span-2">
          <span className="block text-sm font-medium">Interests</span>
          <Textarea maxLength={2000} name="interests" onChange={(event) => setField("interests")(event.target.value)} required value={fields.interests} />
        </label>
        <p className="text-sm text-muted sm:col-span-2">No prior project or work experience? You can write “None yet” in those fields.</p>
        <TextAreaField label="Projects" maxLength={4000} name="projects" onChange={setField("projects")} value={fields.projects} />
        <TextAreaField label="Experience" maxLength={4000} name="experience" onChange={setField("experience")} value={fields.experience} />
        <TextAreaField label="Why do you want to join?" maxLength={4000} name="reason_for_joining" onChange={setField("reason_for_joining")} value={fields.reason_for_joining} />
        <TextAreaField label="How do you plan to contribute?" maxLength={4000} name="intended_contribution" onChange={setField("intended_contribution")} value={fields.intended_contribution} />
        <Field
          label="Preferred team"
          maxLength={120}
          name="preferred_team"
          onChange={setField("preferred_team")}
          placeholder="For example, web development"
          required
          value={fields.preferred_team}
        />
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Availability</span>
          <Textarea maxLength={2000} name="availability" onChange={(event) => setField("availability")(event.target.value)} required value={fields.availability} />
        </label>
        {customFields.length > 0 && customFields.map((field) => (
          field.field_type === "textarea" ? (
            <label className="block space-y-1.5 sm:col-span-2" key={field.field_key}>
              <span className="block text-sm font-medium">{field.label}{field.required ? "" : " (optional)"}</span>
              <Textarea
                maxLength={2000}
                name={`custom_${field.field_key}`}
                onChange={(event) => setCustomValue(field.field_key)(event.target.value)}
                required={field.required}
                value={customValues[field.field_key] ?? ""}
              />
            </label>
          ) : (
            <Field
              key={field.field_key}
              label={`${field.label}${field.required ? "" : " (optional)"}`}
              maxLength={300}
              name={`custom_${field.field_key}`}
              onChange={setCustomValue(field.field_key)}
              required={field.required}
              value={customValues[field.field_key] ?? ""}
            />
          )
        ))}
        <label className="block space-y-1.5 sm:col-span-2">
          <span className="block text-sm font-medium">Resume (optional PDF, up to 5 MB)</span>
          <input
            accept="application/pdf,.pdf"
            className="block w-full rounded-md border border-control-border bg-surface p-2 text-sm text-muted file:mr-3 file:rounded-md file:border-0 file:bg-background file:px-3 file:py-2 file:text-sm file:font-semibold file:text-foreground"
            name="resume"
            onChange={handleResumeChange}
            type="file"
          />
          {resumeFile ? (
            <span className="flex items-center gap-2 text-xs text-muted">
              <span>
                Selected: <span className="font-medium text-foreground">{resumeFile.name}</span>
                {" — "}kept if the submission needs to be retried.
              </span>
              <button
                className="rounded-md border border-control-border px-2 py-1 text-xs font-medium text-foreground hover:border-foreground/60"
                onClick={() => setResumeFile(null)}
                type="button"
              >
                Remove
              </button>
            </span>
          ) : (
            <span className="block text-xs text-muted">
              Resumes are stored privately and are visible only to you and authorized recruitment staff.
            </span>
          )}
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
  onChange,
  value,
  ...attributes
}: {
  label: string;
  name: string;
  onChange: (value: string) => void;
  value: string;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <Input
        name={name}
        onChange={(event) => onChange(event.target.value)}
        value={value}
        {...attributes}
      />
    </label>
  );
}

function TextAreaField({
  label,
  name,
  maxLength,
  onChange,
  value,
}: {
  label: string;
  name: string;
  maxLength: number;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <Textarea
        maxLength={maxLength}
        name={name}
        onChange={(event) => onChange(event.target.value)}
        required
        value={value}
      />
    </label>
  );
}
