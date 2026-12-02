import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/form-controls";
import { SectionHeader } from "@/components/ui/section-header";

describe("UI primitives", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders Button with accessible busy state when loading", () => {
    render(
      <Button loading type="submit">
        Saving...
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Saving..." });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  it("renders Alert with role=alert for errors and role=status for success", () => {
    render(
      <>
        <Alert title="Failed" variant="error">
          Something went wrong.
        </Alert>
        <Alert variant="success">Saved successfully.</Alert>
      </>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(screen.getByRole("status")).toHaveTextContent("Saved successfully.");
  });

  it("associates Field label, hint, and error message with Input", () => {
    render(
      <Field error="Email is required" hint="Use your club email" htmlFor="email-input" label="Email" required>
        <Input aria-describedby="email-input-hint email-input-error" aria-invalid="true" id="email-input" />
      </Field>,
    );

    const input = screen.getByLabelText(/Email/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Use your club email")).toHaveAttribute("id", "email-input-hint");
    expect(screen.getByText("Email is required")).toHaveAttribute("id", "email-input-error");
  });

  it("renders StatusBadge, SectionHeader, and EmptyState cleanly", () => {
    render(
      <>
        <StatusBadge tone="success">Active</StatusBadge>
        <SectionHeader actionHref="/projects" actionLabel="View all" eyebrow="Catalog" title="Featured projects" />
        <EmptyState actionHref="/join" actionLabel="Join" description="Nothing yet." title="Empty" />
      </>,
    );

    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Featured projects" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/projects");
    expect(screen.getByRole("heading", { name: "Empty" })).toBeInTheDocument();
  });
});
