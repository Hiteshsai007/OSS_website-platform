import { describe, expect, it } from "vitest";
import {
  APPROVED_CERTIFICATE_SIGNATORIES,
  DEFAULT_CERTIFICATE_SIGNATORY,
  OFFICIAL_CERTIFICATE_ACCENT_COLOR,
  OFFICIAL_CERTIFICATE_ISSUER,
  certificateTemplateInputSchema,
  certificateTemplateSnapshotSchema,
  hasApprovedSignatoryDetails,
} from "@/lib/certificate-schema";

const validTemplate = {
  title: "Certificate of Participation",
  issuer_name: OFFICIAL_CERTIFICATE_ISSUER,
  signatory_name: DEFAULT_CERTIFICATE_SIGNATORY.name,
  signatory_title: DEFAULT_CERTIFICATE_SIGNATORY.title,
  accent_color: OFFICIAL_CERTIFICATE_ACCENT_COLOR,
  eligibility_conditions: ["attendance", "registration_approval"],
  eligibility_parameters: {},
};

describe("certificateTemplateInputSchema", () => {
  it("accepts a template with combined supported eligibility conditions and official signatory", () => {
    expect(certificateTemplateInputSchema.parse(validTemplate)).toEqual(validTemplate);
  });

  it("requires both signatory_name and signatory_title when saving a template", () => {
    expect(
      certificateTemplateInputSchema.safeParse({
        ...validTemplate,
        signatory_name: "   ",
      }).success,
    ).toBe(false);
    expect(
      certificateTemplateInputSchema.safeParse({
        ...validTemplate,
        signatory_title: "",
      }).success,
    ).toBe(false);
  });

  it("keeps stored snapshot parsing tolerant of legacy empty signatory fields", () => {
    const legacySnapshot = certificateTemplateSnapshotSchema.parse({
      ...validTemplate,
      signatory_name: "",
      signatory_title: "",
    });
    expect(hasApprovedSignatoryDetails(legacySnapshot)).toBe(false);
    expect(hasApprovedSignatoryDetails(validTemplate)).toBe(true);
  });

  it("defaults legacy snapshots without eligibility_parameters to an empty configuration", () => {
    const legacyFields = Object.fromEntries(
      Object.entries(validTemplate).filter(([key]) => key !== "eligibility_parameters"),
    );
    const legacySnapshot = certificateTemplateSnapshotSchema.parse(legacyFields);
    expect(legacySnapshot.eligibility_parameters).toEqual({});
  });

  it("derives approved signatories from named Core Team officeholders and excludes unfilled slots", () => {
    expect(APPROVED_CERTIFICATE_SIGNATORIES.length).toBeGreaterThanOrEqual(7);
    expect(
      APPROVED_CERTIFICATE_SIGNATORIES.every(
        (entry) => entry.name.length > 0 && entry.title.includes("Open Source Software Club"),
      ),
    ).toBe(true);
    expect(
      APPROVED_CERTIFICATE_SIGNATORIES.some((entry) => entry.role === "Faculty Coordinator"),
    ).toBe(false);
  });

  it("requires at least one unique eligibility condition", () => {
    expect(
      certificateTemplateInputSchema.safeParse({
        ...validTemplate,
        eligibility_conditions: [],
      }).success,
    ).toBe(false);
    expect(
      certificateTemplateInputSchema.safeParse({
        ...validTemplate,
        eligibility_conditions: ["attendance", "attendance"],
      }).success,
    ).toBe(false);
  });

  it("rejects unsupported conditions and invalid accent colors", () => {
    expect(
      certificateTemplateInputSchema.safeParse({
        ...validTemplate,
        eligibility_conditions: ["assessment"],
      }).success,
    ).toBe(false);
    expect(
      certificateTemplateInputSchema.safeParse({
        ...validTemplate,
        accent_color: "red",
      }).success,
    ).toBe(false);
  });
});
