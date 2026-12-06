import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import Stepper, { Step } from "@/components/motion/Stepper";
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

const openCycleSchema = z.object({
  cycle_id: z.string().uuid(),
  name: z.string(),
  opens_on: z.string(),
  closes_on: z.string(),
});

const applicationSchema = z.object({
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

const statusStepIndex: Record<keyof typeof statusLabels, number> = {
  submitted: 1,
  initial_screening: 2,
  shortlisted: 3,
  interview_scheduled: 4,
  interview_completed: 5,
  selected: 6,
  rejected: 6,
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
        description="Submit your application during an open recruitment cycle and follow updates from the recruitment team."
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
        description="Submit your application during an open recruitment cycle and follow updates from the recruitment team."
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
    supabase.rpc("get_open_recruitment_cycle"),
    supabase.rpc("get_my_recruitment_applications"),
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

  const cycle = z.array(openCycleSchema).parse(cycleResult.data ?? [])[0] ?? null;
  const applications = z.array(applicationSchema).parse(applicationsResult.data ?? []);
  const existingApplication = cycle
    ? applications.find((application) => application.cycle_id === cycle.cycle_id)
    : undefined;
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
      description="Submit your application during an open recruitment cycle and follow updates from the recruitment team."
      eyebrow="Membership"
      title="OSS Club recruitment"
    >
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
              <li className="rounded-xl border border-border bg-background p-4" key={application.cycle_id}>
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
                <div className="mt-4">
                  <Stepper
                    accentColor={application.status === "rejected" ? "#f85149" : "#2da44e"}
                    disableStepIndicators
                    frame={false}
                    indicator="bars"
                    showFooter={false}
                    step={statusStepIndex[application.status]}
                    width="100%"
                  >
                    <Step title="Submitted">
                      <p className="text-xs text-muted">Application received for review.</p>
                    </Step>
                    <Step title="Initial screening">
                      <p className="text-xs text-muted">Your application is undergoing initial screening.</p>
                    </Step>
                    <Step title="Shortlisted">
                      <p className="text-xs text-muted">You have been shortlisted for the next stage.</p>
                    </Step>
                    <Step title="Interview scheduled">
                      <p className="text-xs text-muted">Interview details have been scheduled below.</p>
                    </Step>
                    <Step title="Interview completed">
                      <p className="text-xs text-muted">Your interview has been completed and is under final review.</p>
                    </Step>
                    <Step title="Decision">
                      <p className="text-xs text-muted">
                        {application.status === "rejected"
                          ? "Thank you for applying. This application was not selected for this cycle."
                          : application.status === "selected"
                            ? "Congratulations — you have been selected for this cycle. Welcome to the club!"
                            : "Final selection decision is complete."}
                      </p>
                    </Step>
                  </Stepper>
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
        {!cycle ? (
          <p className="mt-3 text-sm leading-6 text-muted">
            There is no open recruitment cycle right now. Check back later for the next application window.
          </p>
        ) : existingApplication ? (
          <p className="mt-3 text-sm leading-6 text-muted">
            Your application for <span className="font-medium text-foreground">{cycle.name}</span> has already been received.
          </p>
        ) : (
          <>
            <p className="mt-2 font-mono text-xs text-muted">
              {cycle.name} · Open through {formatDate(cycle.closes_on)}
            </p>
            <RecruitmentApplicationForm
              applicantEmail={user.email}
              cycleId={cycle.cycle_id}
            />
          </>
        )}
        <Link className="mt-6 inline-flex text-sm font-semibold text-accent-fg hover:underline" href="/join">
          Back to joining information
        </Link>
      </Card>
    </PageShell>
  );
}
