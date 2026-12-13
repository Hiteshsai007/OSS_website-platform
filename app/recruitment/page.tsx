import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { RecruitmentRefresh } from "@/app/dashboard/membership/recruitment-refresh";
import { RecruitmentApplicationForm } from "@/app/recruitment/application-form";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Recruitment",
  description: "Apply to join the OSS Club and track your recruitment application.",
};

export const instant = false;

const intakeSchema = z.object({
  cycle_id: z.string().uuid(),
  can_apply: z.boolean(),
  reason: z.string().nullable(),
});

const formFieldSchema = z.object({
  field_key: z.string(),
  label: z.string(),
  field_type: z.enum(["text", "textarea"]),
  required: z.boolean(),
  position: z.number().int(),
});

const applicationSchema = z.object({
  application_id: z.string().uuid(),
  cycle_id: z.string().uuid(),
  cycle_name: z.string(),
  cycle_status: z.enum(["draft", "open", "closed"]),
  status: z.enum([
    "submitted",
    "initial_screening",
    "shortlisted",
    "interview_scheduled",
    "interview_completed",
    "selected",
    "rejected",
  ]),
  submitted_at: z.string(),
  updated_at: z.string(),
  interview_at: z.string().nullable(),
  interview_details: z.string().nullable(),
  resume_path: z.string().nullable(),
});

type RecruitmentPageProps = {
  searchParams: Promise<{ submitted?: string }>;
};

const statusLabels = {
  submitted: "Submitted",
  initial_screening: "Initial screening",
  shortlisted: "Shortlisted",
  interview_scheduled: "Interview scheduled",
  interview_completed: "Interview completed",
  selected: "Selected",
  rejected: "Not selected",
} as const;

const statusTones: Record<keyof typeof statusLabels, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  submitted: "neutral",
  initial_screening: "neutral",
  shortlisted: "accent",
  interview_scheduled: "warning",
  interview_completed: "accent",
  selected: "success",
  rejected: "danger",
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default async function RecruitmentPage({ searchParams }: RecruitmentPageProps) {
  const [supabase, params] = await Promise.all([
    createSupabaseServerClient(),
    searchParams,
  ]);
  if (!supabase) {
    throw new Error("Recruitment requires Supabase authentication to be configured.");
  }
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError && userError.name !== "AuthSessionMissingError") {
    throw userError;
  }
  const user = userData.user;

  if (!user) {
    const returnTo = encodeURIComponent("/recruitment");
    return (
      <PageShell
        description="Apply for club membership and follow updates from the recruitment team."
        eyebrow="Membership"
        title="OSS Club recruitment"
      >
        <Card className="mt-8">
          <h2 className="text-xl font-semibold">Sign in to apply</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Recruitment applications require a verified account so your application and status updates remain private.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link className={buttonClasses({ variant: "primary", size: "sm" })} href={`/login?returnTo=${returnTo}`}>
              Sign in
            </Link>
            <Link className={buttonClasses({ variant: "outline", size: "sm" })} href={`/register?returnTo=${returnTo}`}>
              Create an account
            </Link>
          </div>
        </Card>
      </PageShell>
    );
  }

  if (!user.email_confirmed_at) {
    return (
      <PageShell
        description="Apply for club membership and follow updates from the recruitment team."
        eyebrow="Membership"
        title="OSS Club recruitment"
      >
        <Card className="mt-8">
          <h2 className="text-xl font-semibold">Verify your email to apply</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Applications use your verified account email for private status updates.
          </p>
          <Link className={buttonClasses({ variant: "primary", size: "sm", className: "mt-5" })} href="/verify-email?returnTo=%2Frecruitment">
            Verify email
          </Link>
        </Card>
      </PageShell>
    );
  }

  const [
    cycleResult,
    applicationsResult,
  ] = await Promise.all([
    supabase.rpc("get_membership_recruitment_intake"),
    supabase.rpc("get_my_recruitment_application_history"),
  ]);

  if (!user.email) {
    throw new Error("The verified applicant email could not be loaded.");
  }
  if (cycleResult.error) {
    throw new Error(`Unable to load the open recruitment cycle: ${cycleResult.error.message}`);
  }
  if (applicationsResult.error) {
    throw new Error(`Unable to load your recruitment applications: ${applicationsResult.error.message}`);
  }

  const intake = z.array(intakeSchema).parse(cycleResult.data ?? [])[0] ?? null;
  const applications = z.array(applicationSchema).parse(applicationsResult.data ?? []);
  const formFieldsResult = intake
    ? await supabase.rpc("get_recruitment_form_fields", { p_cycle_id: intake.cycle_id })
    : null;
  if (formFieldsResult?.error) {
    throw new Error(`Unable to load the application form questions: ${formFieldsResult.error.message}`);
  }
  const customFields = z.array(formFieldSchema).parse(formFieldsResult?.data ?? []);
  const applicationsWithResumeLinks = await Promise.all(applications.map(async (application) => {
    if (!application.resume_path) {
      return { ...application, resumeUrl: null };
    }
    const { data, error } = await supabase.storage
      .from("recruitment-resumes")
      .createSignedUrl(application.resume_path, 300);
    if (error) {
      throw new Error(`Unable to create a private resume link: ${error.message}`);
    }
    return { ...application, resumeUrl: data.signedUrl };
  }));

  return (
    <PageShell
      description="Apply for club membership and follow updates from the recruitment team."
      eyebrow="Membership"
      title="OSS Club recruitment"
    >
      <RecruitmentRefresh userId={user.id} />
      {params.submitted === "1" && (
        <Alert className="mt-6" variant="success">
          Your application was submitted.
        </Alert>
      )}

      <Card className="mt-8 sm:p-7">
        <h2 className="text-xl font-semibold">Applications</h2>
        {applications.length === 0 ? (
          <p className="mt-3 text-sm leading-6 text-muted">
            You have not submitted an application yet. Applications are private and can only be viewed by you and authorized recruitment staff.
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {applicationsWithResumeLinks.map((application) => (
              <li className="rounded-xl border border-border bg-background p-4" key={application.application_id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{application.cycle_name}</h3>
                    <p className="mt-1 font-mono text-xs text-muted">
                      Submitted {formatDate(application.submitted_at)}
                    </p>
                  </div>
                  <StatusBadge tone={statusTones[application.status]}>
                    {statusLabels[application.status]}
                  </StatusBadge>
                </div>
                {application.interview_at && (
                  <div className="mt-3 rounded-md border border-border bg-surface p-3 text-sm">
                    <p className="font-medium">
                      Interview: {new Intl.DateTimeFormat("en", {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "UTC",
                      }).format(new Date(application.interview_at))}
                      {" UTC"}
                    </p>
                    {application.interview_details && (
                      <p className="mt-1 whitespace-pre-wrap text-muted">{application.interview_details}</p>
                    )}
                  </div>
                )}
                {application.resumeUrl && (
                  <a className="mt-3 inline-flex text-sm font-semibold text-accent-fg hover:underline" href={application.resumeUrl} rel="noreferrer" target="_blank">
                    View your private resume
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-8 sm:p-7">
        <h2 className="text-xl font-semibold">Apply to join</h2>
        {!intake ? (
          <p className="mt-3 text-sm leading-6 text-muted">Applications are temporarily unavailable. Please try again later.</p>
        ) : !intake.can_apply ? (
          <p className="mt-3 text-sm leading-6 text-muted">{intake.reason}</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted">Membership applications are open year-round.</p>
            <RecruitmentApplicationForm applicantEmail={user.email} customFields={customFields} cycleId={intake.cycle_id} />
          </>
        )}
        <Link className="mt-6 inline-flex text-sm font-semibold text-accent-fg hover:underline" href="/join">
          Back to joining information
        </Link>
      </Card>
    </PageShell>
  );
}
