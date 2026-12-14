import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const submitContactInquiryAction = vi.hoisted(() => vi.fn());
vi.mock("@/app/contact/actions", () => ({
  submitContactInquiryAction,
}));

import { ContactInquiryForm } from "./contact-inquiry-form";

async function settleAction() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

describe("ContactInquiryForm", () => {
  beforeEach(() => {
    submitContactInquiryAction.mockReset();
    submitContactInquiryAction.mockResolvedValue({
      error: "Bot verification failed. Please retry.",
    });
  });

  it("keeps every typed value when the server action fails", async () => {
    const { container } = render(<ContactInquiryForm />);

    fireEvent.change(screen.getByLabelText(/Name/), {
      target: { value: "Ada Lovelace" },
    });
    fireEvent.change(screen.getByLabelText(/Email/), {
      target: { value: "ada@example.test" },
    });
    fireEvent.change(screen.getByLabelText(/Subject/), {
      target: { value: "Question about membership" },
    });
    fireEvent.change(screen.getByLabelText(/Message/), {
      target: { value: "I would like to learn more about the club." },
    });

    fireEvent.submit(container.querySelector("form")!);
    await settleAction();

    expect(screen.getByText("Bot verification failed. Please retry.")).toBeTruthy();
    expect((screen.getByLabelText(/Name/) as HTMLInputElement).value).toBe("Ada Lovelace");
    expect((screen.getByLabelText(/Email/) as HTMLInputElement).value).toBe("ada@example.test");
    expect((screen.getByLabelText(/Subject/) as HTMLInputElement).value).toBe(
      "Question about membership",
    );
    expect((screen.getByLabelText(/Message/) as HTMLTextAreaElement).value).toBe(
      "I would like to learn more about the club.",
    );
  });

  it("announces per-field validation errors and marks the control invalid (WCAG 3.3.1)", async () => {
    submitContactInquiryAction.mockResolvedValue({
      error: "Check the highlighted fields and try again.",
      fieldErrors: { email: ["Enter a valid email address."] },
    });
    const { container } = render(<ContactInquiryForm />);

    fireEvent.submit(container.querySelector("form")!);
    await settleAction();

    const alert = screen.getByText("Enter a valid email address.");
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveAttribute("id", "contact-email-error");
    const email = screen.getByLabelText(/Email/) as HTMLInputElement;
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAttribute("aria-describedby", "contact-email-error");
  });

  it("clears the form after a successful submission when asked", async () => {
    submitContactInquiryAction.mockResolvedValue({
      success: "Thanks! Your message has been sent.",
    });
    render(<ContactInquiryForm />);

    fireEvent.change(screen.getByLabelText(/Name/), {
      target: { value: "Ada Lovelace" },
    });
    fireEvent.change(screen.getByLabelText(/Email/), {
      target: { value: "ada@example.test" },
    });
    fireEvent.change(screen.getByLabelText(/Subject/), {
      target: { value: "Question about membership" },
    });
    fireEvent.change(screen.getByLabelText(/Message/), {
      target: { value: "I would like to learn more about the club." },
    });

    const form = document.querySelector("form")!;
    fireEvent.submit(form);
    await settleAction();

    expect(screen.getByText("Thanks! Your message has been sent.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear form" }));
    expect((screen.getByLabelText(/Name/) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/Message/) as HTMLTextAreaElement).value).toBe("");
  });
});
