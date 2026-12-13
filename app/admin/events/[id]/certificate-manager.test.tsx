import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CertificateManager } from "./certificate-manager";
import {
  APPROVED_CERTIFICATE_SIGNATORIES,
  DEFAULT_CERTIFICATE_SIGNATORY,
  OFFICIAL_CERTIFICATE_ISSUER,
} from "@/lib/certificate-schema";

vi.mock("@/app/admin/events/actions", () => ({
  saveCertificateTemplateAction: vi.fn(),
  issueEventCertificateAction: vi.fn(),
  revokeEventCertificateAction: vi.fn(),
}));

const eventId = "22400000-0000-4000-8000-000000000001";

afterEach(() => {
  cleanup();
});

describe("CertificateManager", () => {
  it("defaults new templates to the approved OSS Club issuer and President signatory", () => {
    render(
      <CertificateManager
        certificates={[]}
        eventId={eventId}
        history={[]}
        registrations={[]}
        template={null}
      />,
    );

    expect(screen.getByLabelText("Issuing organization")).toHaveValue(
      OFFICIAL_CERTIFICATE_ISSUER,
    );
    expect(screen.getByLabelText("Signatory name")).toHaveValue(
      DEFAULT_CERTIFICATE_SIGNATORY.name,
    );
    expect(screen.getByLabelText("Signatory title")).toHaveValue(
      DEFAULT_CERTIFICATE_SIGNATORY.title,
    );
  });

  it("populates signatory name and title from official Core Team presets and supports custom overrides", () => {
    render(
      <CertificateManager
        certificates={[]}
        eventId={eventId}
        history={[]}
        registrations={[]}
        template={null}
      />,
    );

    const secretaryPreset = APPROVED_CERTIFICATE_SIGNATORIES.find(
      (entry) => entry.role === "Secretary",
    );
    expect(secretaryPreset).toBeDefined();

    const presetSelect = screen.getByLabelText(/Official club signatory preset/i);
    fireEvent.change(presetSelect, { target: { value: secretaryPreset!.id } });

    expect(screen.getByLabelText("Signatory name")).toHaveValue(secretaryPreset!.name);
    expect(screen.getByLabelText("Signatory title")).toHaveValue(secretaryPreset!.title);

    fireEvent.change(screen.getByLabelText("Signatory name"), {
      target: { value: "Dr. Guest Speaker" },
    });
    expect(presetSelect).toHaveValue("custom");
  });

  it("lists every unmet eligibility condition per participant", () => {
    render(
      <CertificateManager
        certificates={[]}
        eventId={eventId}
        history={[]}
        registrations={[
          {
            id: "32400000-0000-4000-8000-000000000001",
            displayName: "Ada",
            status: "attended",
            eligibilityReasons: [
              "Participant has not submitted the event feedback required for this certificate",
              "Participant participation duration has not been recorded for this certificate",
            ],
          },
        ]}
        template={null}
      />,
    );

    expect(
      screen.getByText(/Not eligible until every requirement is met/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/has not submitted the event feedback/)).toBeInTheDocument();
    expect(screen.getByText(/duration has not been recorded/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Issue certificate/i })).not.toBeInTheDocument();
  });
});
