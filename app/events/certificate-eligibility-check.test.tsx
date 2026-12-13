import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CertificateEligibilityCheck } from "./certificate-eligibility-check";

describe("CertificateEligibilityCheck", () => {
  it("renders every requirement with its current state", () => {
    render(
      <CertificateEligibilityCheck
        rows={[
          {
            condition_code: "attendance",
            satisfied: true,
            message: "Attendance is recorded",
          },
          {
            condition_code: "feedback_submission",
            satisfied: false,
            message:
              "Participant has not submitted the event feedback required for this certificate",
          },
        ]}
      />,
    );

    expect(screen.getByText("Attendance is recorded")).toBeInTheDocument();
    expect(
      screen.getByText(/has not submitted the event feedback/),
    ).toBeInTheDocument();
    expect(screen.getByText("Met:")).toBeInTheDocument();
    expect(screen.getByText("Unmet:")).toBeInTheDocument();
  });

  it("renders nothing without rows", () => {
    const { container } = render(<CertificateEligibilityCheck rows={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
