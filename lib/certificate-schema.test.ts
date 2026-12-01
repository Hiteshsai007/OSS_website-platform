import { describe, expect, it } from "vitest";
import { certificateTemplateInputSchema } from "@/lib/certificate-schema";

const validTemplate = {
  title: "Certificate of Participation",
  issuer_name: "Open Source Software Club",
  signatory_name: "Club President",
  signatory_title: "President",
  accent_color: "#2da44e",
  eligibility_conditions: ["attendance", "registration_approval"],
};

describe("certificateTemplateInputSchema", () => {
  it("accepts a template with combined supported eligibility conditions", () => {
    expect(certificateTemplateInputSchema.parse(validTemplate)).toEqual(validTemplate);
  });

  it("requires at least one unique eligibility condition", () => {
    expect(certificateTemplateInputSchema.safeParse({
      ...validTemplate,
      eligibility_conditions: [],
    }).success).toBe(false);
    expect(certificateTemplateInputSchema.safeParse({
      ...validTemplate,
      eligibility_conditions: ["attendance", "attendance"],
    }).success).toBe(false);
  });

  it("rejects unsupported conditions and invalid accent colors", () => {
    expect(certificateTemplateInputSchema.safeParse({
      ...validTemplate,
      eligibility_conditions: ["assessment"],
    }).success).toBe(false);
    expect(certificateTemplateInputSchema.safeParse({
      ...validTemplate,
      accent_color: "red",
    }).success).toBe(false);
  });
});
