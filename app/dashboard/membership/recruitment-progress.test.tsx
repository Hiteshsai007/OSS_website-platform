import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecruitmentProgress, type RecruitmentProgressApplication } from "./recruitment-progress";
import { RecruitmentRefresh } from "./recruitment-refresh";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowserClient: () => null }));

const application: RecruitmentProgressApplication = {
  cycle_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cycle_name: "Recruitment",
  status: "shortlisted", submitted_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z",
  interview_at: null, interview_details: null, visited_statuses: ["submitted", "initial_screening", "shortlisted"],
};

describe("membership application progress", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("links to the existing application page when there is no application", () => {
    render(<RecruitmentProgress application={null} />);
    expect(screen.getByRole("link", { name: "View application page" })).toHaveAttribute("href", "/recruitment");
  });

  it("shows completed, current and upcoming stages", () => {
    render(<RecruitmentProgress application={application} />);
    expect(screen.getByText("Current stage:")).toHaveTextContent("Shortlisted");
    const list = screen.getByRole("list", { name: "Application stages" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Application submittedCompleted");
    expect(rows[1]).toHaveTextContent("Under reviewCompleted");
    expect(rows[2]).toHaveTextContent("ShortlistedCurrent");
    expect(rows[3]).toHaveTextContent("Interview scheduledUpcoming");
  });

  it("does not invent completed review stages after rejection", () => {
    render(<RecruitmentProgress application={{ ...application, status: "rejected", visited_statuses: ["submitted", "rejected"] }} />);
    const list = screen.getByRole("list", { name: "Application stages" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Completed");
    expect(rows[1]).toHaveTextContent("Not reached");
    expect(rows[6]).toHaveTextContent("RejectedCurrent");
  });

  it("does not claim a selected applicant already has active membership", () => {
    render(<RecruitmentProgress application={{ ...application, status: "selected" }} />);
    expect(screen.getByText(/membership is not currently active/)).toBeInTheDocument();
  });

  it("marks skipped interviews as not required when membership is approved", () => {
    render(<RecruitmentProgress membershipActive application={{ ...application, status: "selected", visited_statuses: ["submitted", "initial_screening", "shortlisted", "selected"] }} />);
    expect(screen.getByText("Current stage:")).toHaveTextContent("Approved");
    const rows = within(screen.getByRole("list", { name: "Application stages" })).getAllByRole("listitem");
    expect(rows[3]).toHaveTextContent("Interview scheduledNot required");
    expect(rows[5]).toHaveTextContent("ApprovedCurrent");
  });

  it("uses actual history when showing stages reached before rejection", () => {
    render(<RecruitmentProgress application={{ ...application, status: "rejected", visited_statuses: ["submitted", "initial_screening", "rejected"] }} />);
    const rows = within(screen.getByRole("list", { name: "Application stages" })).getAllByRole("listitem");
    expect(rows[1]).toHaveTextContent("Under reviewCompleted");
    expect(rows[2]).toHaveTextContent("ShortlistedNot reached");
  });

  it("refreshes while visible and stops when hidden or unmounted", () => {
    vi.useFakeTimers();
    refresh.mockClear();
    let visible: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible);
    const { unmount } = render(<RecruitmentRefresh userId="user-1" />);
    act(() => { vi.advanceTimersByTime(15_000); });
    expect(refresh).toHaveBeenCalledTimes(1);
    visible = "hidden";
    act(() => { vi.advanceTimersByTime(15_000); });
    expect(refresh).toHaveBeenCalledTimes(1);
    visible = "visible";
    fireEvent(document, new Event("visibilitychange"));
    expect(refresh).toHaveBeenCalledTimes(2);
    unmount();
    act(() => { vi.advanceTimersByTime(15_000); });
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
