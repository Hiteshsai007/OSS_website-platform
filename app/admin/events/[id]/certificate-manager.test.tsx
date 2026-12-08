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
});
