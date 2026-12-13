import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: mocks.createClient }));
vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({
    title,
    description,
    children,
  }: {
    title: string;
    description: string;
    children?: ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </main>
  ),
}));
vi.mock("@/components/layout/dev-setup-banner", () => ({
  DevSetupBanner: () => null,
}));

import FaqPage from "./page";

describe("FAQ page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders published questions and answers", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { question: "How do I join?", answer: "Sign up and come to a meeting." },
        { question: "Do I need experience?", answer: "No. Beginners are welcome." },
      ],
      error: null,
    });
    mocks.createClient.mockResolvedValue({ rpc: mocks.rpc });

    render(await FaqPage());

    expect(screen.getByRole("heading", { level: 1, name: "Frequently asked questions" })).toBeInTheDocument();
    expect(screen.getByText("How do I join?")).toBeInTheDocument();
    expect(screen.getByText("Sign up and come to a meeting.")).toBeInTheDocument();
    expect(screen.getByText("No. Beginners are welcome.")).toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenCalledWith("list_public_faqs");
  });

  it("shows a helpful empty state when nothing is published", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.createClient.mockResolvedValue({ rpc: mocks.rpc });

    render(await FaqPage());

    expect(screen.getByText("No FAQs published yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask us a question" })).toHaveAttribute("href", "/contact");
  });
});
