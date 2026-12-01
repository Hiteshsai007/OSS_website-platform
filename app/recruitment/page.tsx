import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { RecruitmentApplicationForm } from "@/app/recruitment/application-form";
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
        title="OSS Club recruitment"
        description="Submit your application during an open recruitment cycle and follow updates from the recruitment team."
      >
        <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="text-xl font-semibold">Sign in to apply</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Recruitment applications require a verified account so your application and status updates remain private.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link className="rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636]" href={`/login?returnTo=${returnTo}`}>
              Sign in
            </Link>
            <Link className="rounded-md border border-[var(--border)] px-4 py-2.5 text-sm font-semibold hover:bg-[var(--background)]" href={`/register?returnTo=${returnTo}`}>
              Create an account
            </Link>
          </div>
        </section>
      </PageShell>
    );
  }

  if (!user.email_confirmed_at) {
    return (
      <PageShell
        title="OSS Club recruitment"
        description="Submit your application during an open recruitment cycle and follow updates from the recruitment team."
      >
        <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h2 className="text-xl font-semibold">Verify your email to apply</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Applications use your verified account email for private status updates.
          </p>
          <Link className="mt-5 inline-flex rounded-md bg-[#1f6f3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#238636]" href="/verify-email?returnTo=%2Frecruitment">
            Verify email
          </Link>
        </section>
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
      title="OSS Club recruitment"
      description="Submit your application during an open recruitment cycle and follow updates from the recruitment team."
    >
      {params.submitted === "1" && (
        <p className="mt-6 rounded-md border border-[#56d364]/40 bg-[#56d364]/10 px-4 py-3 text-sm text-[#56d364]" role="status">
          Your application was submitted.
        </p>
      )}

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
        <h2 className="text-xl font-semibold">Applications</h2>
        {applications.length === 0 ? (
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            You have not submitted an application yet. Applications are private and can only be viewed by you and authorized recruitment staff.
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {applicationsWithResumeLinks.map((application) => (
              <li className="rounded-lg border border-[var(--border)] p-4" key={application.cycle_id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{application.cycle_name}</h3>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Submitted {formatDate(application.submitted_at)}
                    </p>
                  </div>
                  <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium">
                    {statusLabels[application.status]}
                  </span>
                </div>
                {application.interview_at && (
                  <div className="mt-3 rounded-md bg-[var(--background)] p-3 text-sm">
                    <p className="font-medium">
                      Interview: {new Intl.DateTimeFormat("en", {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "UTC",
                      }).format(new Date(application.interview_at))}
                      {" UTC"}
                    </p>
                    {application.interview_details && (
                      <p className="mt-1 whitespace-pre-wrap text-[var(--muted)]">{application.interview_details}</p>
                    )}
                  </div>
                )}
                {application.resumeUrl && (
                  <a className="mt-3 inline-flex text-sm font-semibold text-[#56d364] hover:underline" href={application.resumeUrl} rel="noreferrer" target="_blank">
                    View your private resume
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
        <h2 className="text-xl font-semibold">Apply to join</h2>
        {!cycle ? (
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            There is no open recruitment cycle right now. Check back later for the next application window.
          </p>
        ) : existingApplication ? (
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            Your application for <span className="font-medium text-[var(--foreground)]">{cycle.name}</span> has already been received.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-[var(--muted)]">
              {cycle.name} · Open through {formatDate(cycle.closes_on)}
            </p>
            <RecruitmentApplicationForm
              applicantEmail={user.email}
              cycleId={cycle.cycle_id}
            />
          </>
        )}
        <Link className="mt-6 inline-flex text-sm font-semibold text-[#56d364] hover:underline" href="/join">
          Back to joining information
        </Link>
      </section>
    </PageShell>
  );
}
