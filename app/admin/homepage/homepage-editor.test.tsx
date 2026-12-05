// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomepageEditor } from "@/app/admin/homepage/homepage-editor";
import { parsedDefaultHomepageContent } from "@/lib/homepage-content-schema";

vi.mock("@/app/admin/homepage/actions", () => ({
  saveHomepageContentAction: vi.fn().mockResolvedValue({}),
}));

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

describe("HomepageEditor", () => {
  it("preserves saved featured_event_ids priority order and lets admins reorder them", () => {
    const { container } = render(
      <HomepageEditor
        availableEvents={[
          {
            id: UUID_1,
            title: "Earlier Event",
            slug: "earlier-event",
            startsAt: "2027-01-10T10:00:00.000Z",
          },
          {
            id: UUID_2,
            title: "Middle Event",
            slug: "middle-event",
            startsAt: "2027-01-15T10:00:00.000Z",
          },
          {
            id: UUID_3,
            title: "Priority Event",
            slug: "priority-event",
            startsAt: "2027-01-20T10:00:00.000Z",
          },
        ]}
        content={{
          ...parsedDefaultHomepageContent,
          featured_event_ids: [UUID_3, UUID_1],
        }}
        previewHref="/admin/homepage/preview/rev-1"
      />,
    );

    const getSubmittedIds = () =>
      Array.from(
        container.querySelectorAll<HTMLInputElement>(
          'input[type="hidden"][name="featured_event_ids"]',
        ),
      ).map((input) => input.value);

    // Preserves saved order [UUID_3, UUID_1] rather than chronological [UUID_1, UUID_3]
    expect(getSubmittedIds()).toEqual([UUID_3, UUID_1]);

    // Move Earlier Event up to #1
    fireEvent.click(screen.getByRole("button", { name: "Move Earlier Event up" }));
    expect(getSubmittedIds()).toEqual([UUID_1, UUID_3]);

    // Toggling Middle Event appends it to the end without scrambling existing order
    fireEvent.click(screen.getByRole("checkbox", { name: /Middle Event/i }));
    expect(getSubmittedIds()).toEqual([UUID_1, UUID_3, UUID_2]);
  });
});
