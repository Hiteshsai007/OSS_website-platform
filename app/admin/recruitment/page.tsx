import Link from "next/link";
import { z } from "zod";
import {
  CreateRecruitmentCycleForm,
  RecruitmentCycleStatusControl,
  RecruitmentEvaluationForm,
  FormFieldsEditorForm,
  PermitReapplicationForm,
  RecruitmentStatusControl,
  ReviewerAssignmentForm,
  RubricEditorForm,
} from "@/app/admin/recruitment/recruitment-forms";
import { requireRecruitmentManager } from "@/lib/auth/require-recruitment-manager";
import {
  recruitmentRecommendationLabels,
  recruitmentStatusSchema,
} from "@/lib/recruitment-schema";

export const instant = false;

const cycleSchema = z.object({
  cycle_id: z.string().uuid(),
  name: z.string(),
  opens_on: z.string(),
  closes_on: z.string(),
  status: z.enum(["draft", "open", "closed"]),
  application_count: z.number().int().nonnegative(),
  created_at: z.string(),
});

const reviewerSchema = z.object({
  user_id: z.string().uuid(),
  email: z.string().nullable(),
  display_name: z.string().nullable(),
  can_make_final_decision: z.boolean(),
});

const evaluationSchema = z.object({
  reviewer_id: z.string().uuid(),
  reviewer_name: z.string().nullable(),
  scores: z.record(z.string(), z.number()).default({}),
  recommendation: z.string().nullable().default(null),
  technical_score: z.number().int().min(1).max(5).nullable().default(null),
  problem_solving_score: z.number().int().min(1).max(5).nullable().default(null),
  communication_score: z.number().int().min(1).max(5).nullable().default(null),
  teamwork_score: z.number().int().min(1).max(5).nullable().default(null),
  initiative_score: z.number().int().min(1).max(5).nullable().default(null),
  availability_score: z.number().int().min(1).max(5).nullable().default(null),
  notes: z.string(),
  submitted_at: z.string(),
});

const rubricDimensionSchema = z.object({
  dimension_key: z.string(),
  label: z.string(),
  position: z.number().int(),
});

const formFieldSchema = z.object({
  field_key: z.string(),
  label: z.string(),
  field_type: z.enum(["text", "textarea"]),
  required: z.boolean(),
  position: z.number().int(),
});

const rankingRowSchema = z.object({
  application_id: z.string().uuid(),
  applicant_name: z.string(),
  status: z.string(),
  average_score: z.number().nullable(),
  evaluation_count: z.number().int(),
  recommendations: z.record(z.string(), z.number()).default({}),
});

const historySchema = z.object({
  event_type: z.enum([
    "application_submitted",
    "reviewer_assigned",
    "status_changed",
    "evaluation_submitted",
  ]),
  from_status: z.string().nullable(),
  to_status: z.string().nullable(),
  note: z.string(),
  created_at: z.string(),
});

const applicationSchema = z.object({
  application_id: z.string().uuid(),
  applicant_id: z.string().uuid(),
  applicant_name: z.string(),
  applicant_email: z.string(),
  applicant_type: z.enum(["svit_student", "external"]),
  student_id: z.string().nullable(),
  branch: z.string().nullable(),
  academic_year: z.string().nullable(),
  semester: z.string().nullable(),
  phone: z.string(),
  github_url: z.string().nullable(),
  linkedin_url: z.string().nullable(),
  skills: z.string(),
  interests: z.string(),
  projects: z.string(),
  experience: z.string(),
  reason_for_joining: z.string(),
  intended_contribution: z.string(),
  resume_path: z.string().nullable(),
  preferred_team: z.string(),
  availability: z.string(),
  custom_answers: z.record(z.string(), z.string()).default({}),
  status: recruitmentStatusSchema,
  assigned_reviewer_id: z.string().uuid().nullable(),
  assigned_reviewer_name: z.string().nullable(),
  interview_at: z.string().nullable(),
  interview_details: z.string().nullable(),
  created_at: z.string(),
  evaluations: z.array(evaluationSchema),
  history: z.array(historySchema),
});

type AdminRecruitmentPageProps = {
  searchParams: Promise<{ cycle?: string }>;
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

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default async function AdminRecruitmentPage({ searchParams }: AdminRecruitmentPageProps) {
  const [supabase, params] = await Promise.all([
    requireRecruitmentManager(),
    searchParams,
  ]);
  const [
    cyclesResult,
    reviewersResult,
    decisionPermissionResult,
    userResult,
    intakeResult,
  ] = await Promise.all([
    supabase.rpc("list_recruitment_cycles"),
    supabase.rpc("list_recruitment_reviewers"),
    supabase.rpc("has_permission", { required_permission: "recruitment.decide" }),
    supabase.auth.getUser(),
    supabase.rpc("get_membership_recruitment_intake"),
  ]);

  for (const [label, result] of [
    ["recruitment cycles", cyclesResult],
    ["reviewers", reviewersResult],
    ["decision permission", decisionPermissionResult],
    ["membership intake", intakeResult],
  ] as const) {
    if (result.error) {
      throw new Error(`Unable to load ${label}: ${result.error.message}`);
    }
  }
  if (userResult.error) {
    throw userResult.error;
  }
  if (!userResult.data.user) {
    throw new Error("The authorized recruitment manager could not be loaded.");
  }

  const cycles = z.array(cycleSchema).parse(cyclesResult.data ?? []);
  const reviewers = z.array(reviewerSchema).parse(reviewersResult.data ?? []);
  const intakeId = z.array(z.object({ cycle_id: z.string().uuid() })).parse(intakeResult.data ?? [])[0]?.cycle_id;
  const selectedCycle = cycles.find((cycle) => cycle.cycle_id === params.cycle) ?? cycles.find((cycle) => cycle.cycle_id === intakeId) ?? cycles[0] ?? null;
  let applications: z.infer<typeof applicationSchema>[] = [];
  let rubric: z.infer<typeof rubricDimensionSchema>[] = [];
  let ranking: z.infer<typeof rankingRowSchema>[] = [];
  let formFields: z.infer<typeof formFieldSchema>[] = [];
  if (selectedCycle) {
    const [applicationsResult, rubricResult, rankingResult, formFieldsResult] = await Promise.all([
      supabase.rpc("list_recruitment_applications", {
        target_cycle_id: selectedCycle.cycle_id,
      }),
      supabase.rpc("get_recruitment_rubric", { p_cycle_id: selectedCycle.cycle_id }),
      supabase.rpc("rank_recruitment_applications", { p_cycle_id: selectedCycle.cycle_id }),
      supabase.rpc("get_recruitment_form_fields", { p_cycle_id: selectedCycle.cycle_id }),
    ]);
    if (applicationsResult.error) {
      throw new Error(`Unable to load recruitment applications: ${applicationsResult.error.message}`);
    }
    if (rubricResult.error) {
      throw new Error(`Unable to load the recruitment rubric: ${rubricResult.error.message}`);
    }
    if (rankingResult.error) {
      throw new Error(`Unable to load the recruitment ranking: ${rankingResult.error.message}`);
    }
    if (formFieldsResult.error) {
      throw new Error(`Unable to load the application form questions: ${formFieldsResult.error.message}`);
    }
    applications = z.array(applicationSchema).parse(applicationsResult.data ?? []);
    rubric = z.array(rubricDimensionSchema).parse(rubricResult.data ?? []);
    ranking = z.array(rankingRowSchema).parse(rankingResult.data ?? []);
    formFields = z.array(formFieldSchema).parse(formFieldsResult.data ?? []);
  }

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
  const canMakeFinalDecision = decisionPermissionResult.data === true;

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">
        Back to administration
      </Link>
      <div className="mt-3">
        <h1 className="text-3xl font-semibold">Recruitment management</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
          Manage application windows, assign reviewers, schedule interviews, record evaluations, and make final decisions.
          Applications and resumes are visible only to authorized recruitment staff.
        </p>
      </div>

      <section className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Recruitment cycles</h2>
        <CreateRecruitmentCycleForm />
        {cycles.length === 0 ? (
          <p className="mt-5 text-sm text-[var(--muted)]">Create a cycle to start accepting applications.</p>
        ) : (
          <ul className="mt-5 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {cycles.map((cycle) => (
              <li className="flex flex-wrap items-center justify-between gap-4 p-4" key={cycle.cycle_id}>
                <div>
                  <Link
                    aria-current={selectedCycle?.cycle_id === cycle.cycle_id ? "page" : undefined}
                    className="font-semibold text-[#56d364] hover:underline"
                    href={`/admin/recruitment?cycle=${cycle.cycle_id}`}
                  >
                    {cycle.name}
                  </Link>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {cycle.cycle_id === intakeId ? "Always open" : `${formatDate(cycle.opens_on)} – ${formatDate(cycle.closes_on)}`}
                    {` · ${cycle.application_count} application${cycle.application_count === 1 ? "" : "s"}`}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs capitalize">
                    {cycle.cycle_id === intakeId ? "open" : cycle.status}
                  </span>
                  {cycle.cycle_id === intakeId ? null : cycle.status !== "closed" ? (
                    <RecruitmentCycleStatusControl cycleId={cycle.cycle_id} nextStatus="closed" />
                  ) : (
                    <RecruitmentCycleStatusControl cycleId={cycle.cycle_id} nextStatus="open" />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectedCycle && (
        <section className="mt-8 grid gap-5 lg:grid-cols-2" aria-labelledby="recruitment-rubric-heading">
          <div className="space-y-5">
            <h2 className="sr-only" id="recruitment-rubric-heading">Rubric and form configuration</h2>
            <RubricEditorForm cycleId={selectedCycle.cycle_id} rubric={rubric} />
            <FormFieldsEditorForm cycleId={selectedCycle.cycle_id} formFields={formFields} />
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="text-sm font-semibold">Applicant ranking</h3>
            <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
              Ordered by the average reviewer score; recommendation counts show each reviewer&apos;s explicit call.
            </p>
            {ranking.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--muted)]">No applications to rank yet.</p>
            ) : (
              <ol className="mt-3 space-y-2">
                {ranking.map((row, index) => (
                  <li className="rounded-lg border border-[var(--border)] p-3 text-xs" key={row.application_id}>
                    <p className="font-semibold">
                      {index + 1}. {row.applicant_name}
                      <span className="ml-2 font-normal text-[var(--muted)]">
                        {row.average_score === null ? "Not yet scored" : `Average ${row.average_score}/5`} · {row.evaluation_count} evaluation{row.evaluation_count === 1 ? "" : "s"}
                      </span>
                    </p>
                    {Object.keys(row.recommendations).length > 0 && (
                      <p className="mt-1 text-[var(--muted)]">
                        {Object.entries(row.recommendations)
                          .map(([key, count]) => `${recruitmentRecommendationLabels[key as keyof typeof recruitmentRecommendationLabels] ?? key}: ${count}`)
                          .join(" · ")}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      )}

      <section className="mt-8" aria-labelledby="recruitment-applications-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold" id="recruitment-applications-heading">
              Applications
            </h2>
            {selectedCycle && <p className="mt-1 text-sm text-[var(--muted)]">{selectedCycle.name}</p>}
          </div>
          {selectedCycle && (
            <p className="text-sm text-[var(--muted)]">
              {applications.length} application{applications.length === 1 ? "" : "s"}
            </p>
          )}
        </div>

        {!selectedCycle ? (
          <p className="mt-4 rounded-xl border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted)]">
            Create a recruitment cycle to begin.
          </p>
        ) : applicationsWithResumeLinks.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted)]">
            No applications have been submitted for this cycle.
          </p>
        ) : (
          <ul className="mt-5 space-y-5">
            {applicationsWithResumeLinks.map((application) => (
              <li key={application.application_id}>
                <RecruitmentApplicationCard
                  application={application}
                  canMakeFinalDecision={canMakeFinalDecision}
                  currentUserId={userResult.data.user.id}
                  formFields={formFields}
                  reviewers={reviewers}
                  rubric={rubric}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

type AdminApplication = z.infer<typeof applicationSchema> & { resumeUrl: string | null };

function RecruitmentApplicationCard({
  application,
  canMakeFinalDecision,
  currentUserId,
  formFields,
  reviewers,
  rubric,
}: {
  application: AdminApplication;
  canMakeFinalDecision: boolean;
  currentUserId: string;
  formFields: z.infer<typeof formFieldSchema>[];
  reviewers: z.infer<typeof reviewerSchema>[];
  rubric: z.infer<typeof rubricDimensionSchema>[];
}) {
  const evaluationCount = application.evaluations.length;
  const myEvaluation = application.evaluations.find((evaluation) => evaluation.reviewer_id === currentUserId);
  const canEvaluate = application.assigned_reviewer_id === currentUserId
    && ["shortlisted", "interview_scheduled", "interview_completed"].includes(application.status);
  const nextStatus: Partial<Record<z.infer<typeof recruitmentStatusSchema>, readonly [string, string]>> = {
    submitted: ["initial_screening", "Begin screening"],
    initial_screening: ["shortlisted", "Shortlist"],
  };
  const nextTransition = nextStatus[application.status];

  return (
    <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">{application.applicant_name}</h3>
          <p className="mt-1 text-sm text-[var(--muted)]">{application.applicant_email}</p>
          <p className="mt-1 text-xs capitalize text-[var(--muted)]">
            {application.applicant_type.replaceAll("_", " ")} · Applied {formatDate(application.created_at)}
          </p>
        </div>
        <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium">
          {statusLabels[application.status]}
        </span>
      </header>

      <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="Phone" value={application.phone} />
        {application.student_id && <Detail label="USN / student ID" value={application.student_id} />}
        {application.branch && <Detail label="Branch" value={application.branch} />}
        {application.academic_year && <Detail label="Academic year" value={application.academic_year} />}
        {application.semester && <Detail label="Semester" value={application.semester} />}
        <Detail label="Preferred team" value={application.preferred_team} />
        <Detail label="Availability" value={application.availability} />
        {formFields.map((field) => (
          <Detail
            key={field.field_key}
            label={field.label}
            value={application.custom_answers[field.field_key] || "—"}
          />
        ))}
        {application.github_url && <ProfileLink label="GitHub" href={application.github_url} />}
        {application.linkedin_url && <ProfileLink label="LinkedIn" href={application.linkedin_url} />}
      </dl>

      <div className="mt-5 grid gap-4 border-t border-[var(--border)] pt-5 sm:grid-cols-2">
        <Detail label="Skills" value={application.skills} />
        <Detail label="Interests" value={application.interests} />
        <Detail label="Projects" value={application.projects} />
        <Detail label="Experience" value={application.experience} />
        <Detail label="Reason for joining" value={application.reason_for_joining} />
        <Detail label="Intended contribution" value={application.intended_contribution} />
      </div>

      {application.resumeUrl && (
        <p className="mt-4">
          <a className="text-sm font-semibold text-[#56d364] hover:underline" href={application.resumeUrl} rel="noreferrer" target="_blank">
            View private resume
          </a>
        </p>
      )}

      {application.interview_at && (
        <div className="mt-4 rounded-lg border border-[var(--border)] p-4">
          <h4 className="text-sm font-semibold">Interview details</h4>
          <p className="mt-1 text-sm">{formatDateTime(application.interview_at)} UTC</p>
          {application.interview_details && (
            <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--muted)]">{application.interview_details}</p>
          )}
        </div>
      )}

      <section className="mt-5 border-t border-[var(--border)] pt-5">
        <h4 className="font-semibold">Reviewer assignment</h4>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Current reviewer: {application.assigned_reviewer_name || "Unassigned"}
        </p>
        <ReviewerAssignmentForm
          applicationId={application.application_id}
          reviewerId={application.assigned_reviewer_id}
          reviewers={reviewers}
        />
      </section>

      <section className="mt-5 border-t border-[var(--border)] pt-5">
        <h4 className="font-semibold">Workflow</h4>
        <div className="mt-3 flex flex-wrap items-start gap-3">
          {nextTransition && (
            <RecruitmentStatusControl
              applicationId={application.application_id}
              label={nextTransition[1]}
              status={nextTransition[0]}
            />
          )}
          {application.status === "shortlisted" && (
            <RecruitmentStatusControl
              applicationId={application.application_id}
              interviewScheduled
              label="Schedule interview"
              status="interview_scheduled"
            />
          )}
          {application.status === "interview_scheduled" && evaluationCount > 0 && (
            <RecruitmentStatusControl
              applicationId={application.application_id}
              label="Mark interview complete"
              status="interview_completed"
            />
          )}
          {canMakeFinalDecision && !["selected", "rejected"].includes(application.status) && (
            <RecruitmentStatusControl
              applicationId={application.application_id}
              label="Reject application"
              status="rejected"
            />
          )}
          {["shortlisted", "interview_completed"].includes(application.status) && canMakeFinalDecision && (
            <RecruitmentStatusControl
              applicationId={application.application_id}
              label="Approve membership"
              status="selected"
            />
          )}
        </div>
        {application.status === "rejected" && canMakeFinalDecision && <div className="mt-3"><PermitReapplicationForm applicationId={application.application_id} /></div>}
        {application.status === "interview_scheduled" && evaluationCount === 0 && (
          <p className="mt-3 text-xs text-[var(--muted)]">
            The assigned reviewer must submit an evaluation before the interview can be marked complete.
          </p>
        )}
      </section>

      {canEvaluate && (
        <section className="mt-5 border-t border-[var(--border)] pt-5">
          <RecruitmentEvaluationForm
            applicationId={application.application_id}
            evaluation={myEvaluation}
            rubric={rubric}
          />
        </section>
      )}

      <section className="mt-5 border-t border-[var(--border)] pt-5">
        <h4 className="font-semibold">Evaluation records</h4>
        {application.evaluations.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted)]">No evaluations have been submitted.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {application.evaluations.map((evaluation) => (
              <li className="rounded-lg border border-[var(--border)] p-4" key={evaluation.reviewer_id}>
                <p className="text-sm font-semibold">{evaluation.reviewer_name || "Reviewer"}</p>
                {evaluation.recommendation && (
                  <p className="mt-1 text-xs font-medium text-[#56d364]">
                    {recruitmentRecommendationLabels[evaluation.recommendation as keyof typeof recruitmentRecommendationLabels] ?? evaluation.recommendation}
                  </p>
                )}
                <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
                  {Object.keys(evaluation.scores).length > 0
                    ? Object.entries(evaluation.scores)
                        .map(([key, value]) => {
                          const label = rubric.find((dimension) => dimension.dimension_key === key)?.label ?? key;
                          return `${label} ${value}/5`;
                        })
                        .join(" · ")
                    : `Technical ${evaluation.technical_score}/5 · Problem-solving ${evaluation.problem_solving_score}/5 · Communication ${evaluation.communication_score}/5 · Teamwork ${evaluation.teamwork_score}/5 · Initiative ${evaluation.initiative_score}/5 · Availability ${evaluation.availability_score}/5`}
                </p>
                {evaluation.notes && <p className="mt-2 whitespace-pre-wrap text-sm">{evaluation.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="mt-5 border-t border-[var(--border)] pt-5">
        <summary className="cursor-pointer text-sm font-semibold">Application history ({application.history.length})</summary>
        <ol className="mt-3 space-y-3">
          {application.history.map((entry, index) => (
            <li className="border-l-2 border-[var(--border)] pl-3" key={`${entry.event_type}-${entry.created_at}-${index}`}>
              <p className="text-xs font-medium capitalize">{entry.event_type.replaceAll("_", " ")}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">{formatDateTime(entry.created_at)} UTC</p>
              {entry.from_status && entry.to_status && entry.from_status !== entry.to_status && (
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {entry.from_status.replaceAll("_", " ")} → {entry.to_status.replaceAll("_", " ")}
                </p>
              )}
              {entry.note && <p className="mt-1 whitespace-pre-wrap text-sm">{entry.note}</p>}
            </li>
          ))}
        </ol>
      </details>
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-[var(--muted)]">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap text-sm leading-6">{value}</dd>
    </div>
  );
}

function ProfileLink({ label, href }: { label: string; href: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-[var(--muted)]">{label}</dt>
      <dd className="mt-1 text-sm">
        <a className="text-[#56d364] hover:underline" href={href} rel="noreferrer" target="_blank">
          {href}
        </a>
      </dd>
    </div>
  );
}
