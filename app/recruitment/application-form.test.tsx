import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const submitRecruitmentApplicationAction = vi.hoisted(() => vi.fn());
vi.mock("@/app/recruitment/actions", () => ({
  submitRecruitmentApplicationAction,
}));

import { RecruitmentApplicationForm } from "./application-form";

const BASE_PROPS = {
  cycleId: "22000000-0000-0000-0000-000000000001",
  applicantEmail: "applicant@example.test",
};

async function settleAction() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText("Full name"), {
    target: { value: "Ada Lovelace" },
  });
  fireEvent.change(screen.getByLabelText("Phone number"), {
    target: { value: "+91 98765 43210" },
  });
  fireEvent.change(screen.getByLabelText("Skills"), {
    target: { value: "TypeScript, React" },
  });
  fireEvent.change(screen.getByLabelText("Interests"), {
    target: { value: "Developer tooling" },
  });
  fireEvent.change(screen.getByLabelText("Projects"), {
    target: { value: "Analytical Engine notes" },
  });
  fireEvent.change(screen.getByLabelText("Experience"), {
    target: { value: "Student project experience" },
  });
  fireEvent.change(screen.getByLabelText("Why do you want to join?"), {
    target: { value: "I want to learn and contribute to open source." },
  });
  fireEvent.change(screen.getByLabelText("How do you plan to contribute?"), {
    target: { value: "I can contribute to frontend features and documentation." },
  });
  fireEvent.change(screen.getByLabelText("Preferred team"), {
    target: { value: "Web development" },
  });
  fireEvent.change(screen.getByLabelText("Availability"), {
    target: { value: "Weekday evenings" },
  });
}

describe("RecruitmentApplicationForm", () => {
  beforeEach(() => {
    submitRecruitmentApplicationAction.mockReset();
    submitRecruitmentApplicationAction.mockResolvedValue({
      error: "Bot verification failed. Please retry.",
    });
  });

  it("keeps the whole application when the server action fails", async () => {
    const { container } = render(<RecruitmentApplicationForm {...BASE_PROPS} />);
    fillRequiredFields();

    fireEvent.submit(container.querySelector("form")!);
    await settleAction();

    expect(screen.getByText("Bot verification failed. Please retry.")).toBeTruthy();
    expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("Ada Lovelace");
    expect((screen.getByLabelText("Phone number") as HTMLInputElement).value).toBe(
      "+91 98765 43210",
    );
    expect((screen.getByLabelText("Why do you want to join?") as HTMLTextAreaElement).value).toBe(
      "I want to learn and contribute to open source.",
    );
    expect((screen.getByLabelText("Availability") as HTMLTextAreaElement).value).toBe(
      "Weekday evenings",
    );
  });

  it("keeps the selected resume and re-attaches it when retrying", async () => {
    let captured: FormData | null = null;
    submitRecruitmentApplicationAction.mockImplementation(
      async (_previous: unknown, formData: FormData) => {
        captured = formData;
        return { error: "Bot verification failed. Please retry." };
      },
    );

    const { container } = render(<RecruitmentApplicationForm {...BASE_PROPS} />);
    fillRequiredFields();

    const resume = new File(["%PDF-1.4 test resume"], "resume.pdf", {
      type: "application/pdf",
    });
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [resume] } });
    expect(screen.getByText(/Selected:/).textContent).toContain("resume.pdf");

    const form = container.querySelector("form")!;
    fireEvent.submit(form);
    await settleAction();

    // React empties the file input after the action, but the retained name is
    // still shown and the file survives for the retry.
    expect(screen.getByText(/Selected:/).textContent).toContain("resume.pdf");

    fireEvent.submit(form);
    await settleAction();

    expect(captured).not.toBeNull();
    const submittedResume = (captured as unknown as FormData).get("resume");
    expect(submittedResume).toBeInstanceOf(File);
    expect((submittedResume as File).name).toBe("resume.pdf");
    expect((submittedResume as File).size).toBeGreaterThan(0);
    expect((captured as unknown as FormData).get("applicant_name")).toBe("Ada Lovelace");
    expect((captured as unknown as FormData).get("cycle_id")).toBe(BASE_PROPS.cycleId);
  });

  it("lets the applicant drop the retained resume before retrying", async () => {
    const { container } = render(<RecruitmentApplicationForm {...BASE_PROPS} />);
    fillRequiredFields();

    const resume = new File(["%PDF-1.4 test resume"], "resume.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [resume] },
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByText(/Selected:/)).toBeNull();
  });
});

describe("RecruitmentApplicationForm custom questions", () => {
  beforeEach(() => {
    submitRecruitmentApplicationAction.mockReset();
    submitRecruitmentApplicationAction.mockResolvedValue({});
  });

  it("renders the configured questions and submits their answers", async () => {
    render(
      <RecruitmentApplicationForm
        {...BASE_PROPS}
        customFields={[
          {
            field_key: "portfolio_link",
            label: "Portfolio link",
            field_type: "text",
            required: true,
            position: 1,
          },
          {
            field_key: "open_source_goal",
            label: "Open source goal",
            field_type: "textarea",
            required: false,
            position: 2,
          },
        ]}
      />,
    );
    expect(screen.getByLabelText("Portfolio link")).toBeInTheDocument();
    expect(screen.getByLabelText("Open source goal (optional)")).toBeInTheDocument();

    fillRequiredFields();
    fireEvent.change(screen.getByLabelText("Portfolio link"), {
      target: { value: "https://github.com/ada" },
    });
    fireEvent.change(screen.getByLabelText("Open source goal (optional)"), {
      target: { value: "Build tooling." },
    });

    const { container } = render(<></>);
    void container;
    const form = document.querySelector("form")!;
    fireEvent.submit(form);
    await settleAction();

    const [, formData] = submitRecruitmentApplicationAction.mock.calls[0];
    expect(formData.get("custom_portfolio_link")).toBe("https://github.com/ada");
    expect(formData.get("custom_open_source_goal")).toBe("Build tooling.");
  });
});
