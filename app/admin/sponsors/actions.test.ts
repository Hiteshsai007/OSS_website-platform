import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidatePath, rpc, requireSponsorManager } = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  rpc: vi.fn(),
  requireSponsorManager: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/auth/require-sponsor-manager", () => ({ requireSponsorManager }));

import {
  addSponsorCommunicationAction,
  saveSponsorTierAction,
  setSponsorPublicApprovalAction,
} from "@/app/admin/sponsors/actions";

describe("admin sponsor actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSponsorManager.mockResolvedValue({
      supabase: { rpc },
      canManage: true,
      canApprove: true,
    });
    rpc.mockResolvedValue({ error: null });
  });

  it("creates a sponsor tier and revalidates sponsor paths", async () => {
    const formData = new FormData();
    formData.set("name", "Silver Partner");
    formData.set("slug", "silver-partner");
    formData.set("description", "Community tier");
    formData.set("benefits", "Logo on sponsors page");
    formData.set("amountLabel", "$1,000 / year");
    formData.set("displayOrder", "2");
    formData.set("isActive", "on");
    formData.set("isApproved", "on");

    const result = await saveSponsorTierAction(null, {}, formData);

    expect(result).toEqual({ success: "Sponsor tier created." });
    expect(rpc).toHaveBeenCalledWith("upsert_sponsor_tier", expect.objectContaining({
      target_name: "Silver Partner",
      target_slug: "silver-partner",
      target_is_approved: true,
    }));
    expect(revalidatePath).toHaveBeenCalledWith("/admin/sponsors");
    expect(revalidatePath).toHaveBeenCalledWith("/sponsors");
  });

  it("blocks public approval when caller lacks sponsors.approve", async () => {
    requireSponsorManager.mockResolvedValue({
      supabase: { rpc },
      canManage: true,
      canApprove: false,
    });

    const result = await setSponsorPublicApprovalAction(
      "00000000-0000-0000-0000-000000000001",
      true,
      {},
    );

    expect(result).toEqual({
      error: "You do not have permission to approve public sponsor listings.",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("logs a sponsor communication entry", async () => {
    const formData = new FormData();
    formData.set("entryType", "call");
    formData.set("summary", "Confirmed sponsorship benefits for spring semester.");
    formData.set("followUpOn", "2027-02-01");

    const result = await addSponsorCommunicationAction(
      "00000000-0000-0000-0000-000000000001",
      {},
      formData,
    );

    expect(result).toEqual({ success: "Communication entry logged." });
    expect(rpc).toHaveBeenCalledWith("add_sponsor_communication", {
      target_sponsor_id: "00000000-0000-0000-0000-000000000001",
      target_entry_type: "call",
      target_summary: "Confirmed sponsorship benefits for spring semester.",
      target_follow_up_on: "2027-02-01",
    });
  });
});
