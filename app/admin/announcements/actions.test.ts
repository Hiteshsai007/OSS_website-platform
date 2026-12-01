import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { requireAnnouncementManager } from "@/lib/auth/require-announcement-manager";
import {
  approveAnnouncementAction,
  publishAnnouncementAction,
  saveAnnouncementAction,
} from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/require-announcement-manager", () => ({
  requireAnnouncementManager: vi.fn(),
}));

const announcementId = "52000000-0000-4000-8000-000000000001";
const rpc = vi.fn();

beforeEach(() => {
  rpc.mockReset();
  vi.mocked(revalidatePath).mockReset();
  vi.mocked(requireAnnouncementManager).mockResolvedValue({
    supabase: { rpc } as unknown as Awaited<ReturnType<typeof requireAnnouncementManager>>["supabase"],
    canManage: true,
    canApprove: true,
  });
});

describe("saveAnnouncementAction", () => {
  it("validates input and calls save_announcement RPC", async () => {
    rpc.mockResolvedValue({ data: announcementId, error: null });
    const form = new FormData();
    form.set("title", "Hackathon Kickoff");
    form.set("summary", "Registration opens this week for all students.");
    form.set("body", "Bring your laptop and join a project team in the main auditorium.");
    form.set("audience", "public");
    form.set("sensitivity", "routine");
    form.set("expires_at", "");

    await expect(saveAnnouncementAction(null, {}, form)).resolves.toEqual({
      success: "Announcement draft saved.",
    });
    expect(rpc).toHaveBeenCalledWith("save_announcement", {
      target_announcement_id: null,
      target_title: "Hackathon Kickoff",
      target_summary: "Registration opens this week for all students.",
      target_body: "Bring your laptop and join a project team in the main auditorium.",
      target_audience: "public",
      target_sensitivity: "routine",
      target_expires_at: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/announcements");
  });
});

describe("publishAnnouncementAction", () => {
  it("reports pending_approval when sensitive announcement needs approval", async () => {
    rpc.mockResolvedValue({ data: "pending_approval", error: null });
    const form = new FormData();
    form.set("scheduled_at", "");

    await expect(publishAnnouncementAction(announcementId, {}, form)).resolves.toEqual({
      success: "Submitted for presidential approval.",
    });
  });
});

describe("approveAnnouncementAction", () => {
  it("blocks users without announcements.approve permission", async () => {
    vi.mocked(requireAnnouncementManager).mockResolvedValue({
      supabase: { rpc } as unknown as Awaited<ReturnType<typeof requireAnnouncementManager>>["supabase"],
      canManage: true,
      canApprove: false,
    });

    await expect(approveAnnouncementAction(announcementId, {}, new FormData())).resolves.toEqual({
      error: "Announcement approval permission is required.",
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});
