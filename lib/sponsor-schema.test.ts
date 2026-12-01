import { describe, expect, it } from "vitest";
import {
  parseBenefitsLines,
  sponsorFormSchema,
  sponsorPipelineSchema,
  sponsorTierFormSchema,
} from "@/lib/sponsor-schema";

describe("sponsor schemas", () => {
  it("validates a sponsor tier payload", () => {
    const parsed = sponsorTierFormSchema.safeParse({
      name: "Gold Partner",
      slug: "gold-partner",
      description: "Flagship annual sponsorship",
      benefits: ["Logo on website", "Workshop co-host"],
      amountLabel: "$2,500 / year",
      displayOrder: "1",
      featured: true,
      isActive: true,
      isCustom: false,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.displayOrder).toBe(1);
    }
  });

  it("rejects invalid slug in sponsor form", () => {
    const parsed = sponsorFormSchema.safeParse({
      tierId: null,
      organizationName: "OpenInfra Corp",
      slug: "Invalid Slug!",
    });

    expect(parsed.success).toBe(false);
  });

  it("validates pipeline statuses and benefit line parsing", () => {
    const parsed = sponsorPipelineSchema.safeParse({
      pipelineStatus: "negotiating",
      sponsorshipStatus: "prospective",
      renewalOn: "2027-01-15",
      assignedRepId: null,
      note: "Awaiting legal review",
    });

    expect(parsed.success).toBe(true);
    expect(parseBenefitsLines(" Logo \n\n Booth \r\n")).toEqual(["Logo", "Booth"]);
  });
});
