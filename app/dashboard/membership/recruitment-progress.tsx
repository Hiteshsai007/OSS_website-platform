import Link from "next/link";

export type RecruitmentStatus = "submitted" | "initial_screening" | "shortlisted" | "interview_scheduled" | "interview_completed" | "selected" | "rejected";

export interface RecruitmentProgressApplication {
  cycle_id: string;
  cycle_name: string;
  status: RecruitmentStatus;
  submitted_at: string;
  updated_at: string;
  interview_at: string | null;
  interview_details: string | null;
  visited_statuses: RecruitmentStatus[];
}

const labels: Record<RecruitmentStatus, string> = {
  submitted: "Application submitted",
  initial_screening: "Under review",
  shortlisted: "Shortlisted",
  interview_scheduled: "Interview scheduled",
  interview_completed: "Interview completed",
  selected: "Selected",
  rejected: "Rejected",
};

// Status history contains only applicant-visible stage names, never review notes.
const orderedStatuses: RecruitmentStatus[] = ["submitted", "initial_screening", "shortlisted", "interview_scheduled", "interview_completed", "selected"];

export function RecruitmentProgress({ application, membershipActive = false }: { application: RecruitmentProgressApplication | null; membershipActive?: boolean }) {
  if (!application) {
    return (
      <section aria-labelledby="application-heading" className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-lg font-semibold" id="application-heading">Membership application</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--muted)]">You have not submitted a recruitment application yet.</p>
        <Link className="mt-4 inline-flex text-sm font-semibold text-[#56d364] hover:underline" href="/recruitment">View application page</Link>
      </section>
    );
  }

  const rejected = application.status === "rejected";
  const skippedInterview = application.status === "selected" && !application.visited_statuses.includes("interview_scheduled");
  const selectedLabel = membershipActive ? "Approved" : "Selected";
  return (
    <section aria-labelledby="application-heading" className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="text-lg font-semibold" id="application-heading">Membership application</h2>
      <p aria-live="polite" className="mt-2 text-sm">Current stage: <strong>{application.status === "selected" ? selectedLabel : labels[application.status]}</strong></p>
      {application.status === "selected" && !membershipActive && <p className="mt-2 text-sm text-[var(--muted)]">Your application was selected, but your membership is not currently active. Contact an administrator if you need help.</p>}
      <p className="mt-2 text-xs text-[var(--muted)]">{application.cycle_name}</p>
      <ol className="mt-4 space-y-2" aria-label="Application stages">
        {orderedStatuses.map((status) => {
          const visited = application.visited_statuses.includes(status);
          const skipped = skippedInterview && (status === "interview_scheduled" || status === "interview_completed");
          const state = status === application.status ? "Current" : visited ? "Completed" : rejected ? "Not reached" : skipped ? "Not required" : "Upcoming";
          return <li className="flex flex-wrap justify-between gap-2 text-sm" key={status}>
            <span>{status === "selected" ? selectedLabel : labels[status]}</span><span className="text-[var(--muted)]">{state}</span>
          </li>;
        })}
        {rejected && <li className="flex flex-wrap justify-between gap-2 text-sm"><span>Rejected</span><span>Current</span></li>}
      </ol>
      {application.interview_at && <p className="mt-4 text-sm">Interview: {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(application.interview_at))} UTC</p>}
      {application.interview_details && <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--muted)]">{application.interview_details}</p>}
      <Link className="mt-4 inline-flex text-sm font-semibold text-[#56d364] hover:underline" href="/recruitment">View application details</Link>
    </section>
  );
}
