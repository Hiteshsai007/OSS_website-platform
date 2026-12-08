import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PrivacyPage from "./page";

vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({
    title,
    description,
    eyebrow,
    children,
  }: {
    title: string;
    description: string;
    eyebrow?: string;
    children?: ReactNode;
  }) => (
    <main>
      {eyebrow ? <p>{eyebrow}</p> : null}
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </main>
  ),
}));

vi.mock("@/components/auth/guest-only", () => ({
  GuestOnly: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

afterEach(() => {
  cleanup();
});

describe("PrivacyPage", () => {
  it("renders approved DPDP data-processing terms, processor disclosures, retention rules, and rights links", () => {
    render(<PrivacyPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Privacy & DPDP Notice" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /Data Fiduciary & lawful purpose/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /Categories of personal data we process/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /Category-based retention schedule & institutional exceptions/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /Your Data Principal rights & grievance redressal/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getAllByRole("link", { name: /Privacy Center/i })[0]).toHaveAttribute(
      "href",
      "/dashboard/privacy",
    );
    expect(screen.getByRole("link", { name: /Contact club maintainers/i })).toHaveAttribute(
      "href",
      "/contact",
    );
    expect(screen.getByRole("link", { name: /Return to registration/i })).toHaveAttribute(
      "href",
      "/register",
    );
  });
});
