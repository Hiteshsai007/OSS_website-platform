import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Event } from "@/lib/event-schema";
import { EventEditor } from "./event-editor";

vi.mock("@/app/admin/events/actions", () => ({
  createEventAction: vi.fn(),
  updateEventAction: vi.fn(),
}));

const event: Event = {
  id: "22400000-0000-4000-8000-000000000001",
  slug: "open-source-workshop",
  title: "Open Source Workshop",
  summary: "Contribute to an open source project.",
  description: "",
  starts_at: "2026-12-10T04:30:00Z",
  ends_at: "2026-12-10T06:30:00Z",
  location: "",
  format: "in_person",
  eligibility: "public",
  status: "draft",
  capacity: null,
  waitlist_enabled: false,
  approval_required: true,
  registration_opens_at: "2026-12-01T04:30:00Z",
  registration_closes_at: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

afterEach(cleanup);

describe("EventEditor approval setting", () => {
  it("defaults to no approval for a new event", () => {
    render(<EventEditor />);

    expect(screen.getByRole("checkbox", { name: /require organizer approval/i })).not.toBeChecked();
  });

  it("preselects an existing approval setting and removes it from the form when unchecked", () => {
    render(<EventEditor event={event} />);

    const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: /require organizer approval/i });
    const form = checkbox.form!;
    expect(checkbox).toBeChecked();
    expect(new FormData(form).get("approval_required")).toBe("on");

    fireEvent.click(checkbox);

    expect(checkbox).not.toBeChecked();
    expect(new FormData(form).has("approval_required")).toBe(false);
  });
});
