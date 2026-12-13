import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  saveFaqAction: vi.fn(),
  deleteFaqAction: vi.fn(),
  saveSocialLinkAction: vi.fn(),
  deleteSocialLinkAction: vi.fn(),
}));
vi.mock("@/app/admin/content/actions", () => actions);

import { ContentManager } from "./content-forms";

async function settleAction() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

const sampleLink = {
  id: "a1000000-0000-4000-8000-000000000001",
  platform: "github" as const,
  url: "https://github.com/Open-Source-Software-Club",
  position: 1,
  active: true,
  created_at: "2026-12-13T00:00:00Z",
  updated_at: "2026-12-13T00:00:00Z",
};

describe("ContentManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actions.saveFaqAction.mockResolvedValue({ error: "temporary failure" });
    actions.deleteSocialLinkAction.mockResolvedValue({ success: "Social link removed." });
  });

  it("keeps the FAQ draft when a save returns an error", async () => {
    const { container } = render(<ContentManager faqs={[]} socialLinks={[]} />);

    fireEvent.change(screen.getByLabelText("Question"), {
      target: { value: "How do I join?" },
    });
    fireEvent.change(screen.getByLabelText("Answer"), {
      target: { value: "Sign up and come to a meeting." },
    });

    fireEvent.submit(container.querySelector("form")!);
    await settleAction();

    expect(screen.getByText("temporary failure")).toBeInTheDocument();
    expect(screen.getByLabelText("Question")).toHaveValue("How do I join?");
    expect(screen.getByLabelText("Answer")).toHaveValue("Sign up and come to a meeting.");
  });

  it("clears a removed social link from its row after the list refreshes", async () => {
    const { container, rerender } = render(
      <ContentManager faqs={[]} socialLinks={[sampleLink]} />,
    );
    const urlInput = container.querySelectorAll('input[name="url"]')[0] as HTMLInputElement;
    expect(urlInput).toHaveValue("https://github.com/Open-Source-Software-Club");

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await settleAction();
    expect(actions.deleteSocialLinkAction).toHaveBeenCalled();

    // The server action revalidates and the refetched list no longer has the row.
    rerender(<ContentManager faqs={[]} socialLinks={[]} />);
    const clearedInput = container.querySelectorAll('input[name="url"]')[0] as HTMLInputElement;
    expect(clearedInput).toHaveValue("");
  });
});
