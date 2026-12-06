import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: vi.fn(), redirect: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth/require-verified-user", () => ({ requireVerifiedUser: mocks.client }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { updateOutreachConsentAction } from "./actions";

describe("outreach consent action", () => {
  beforeEach(() => vi.resetAllMocks());
  it("saves the authenticated user's explicit choices, ignoring a submitted user id", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    mocks.client.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "owner" } }, error: null }) }, from: vi.fn(() => ({ upsert })) });
    const form = new FormData();
    form.set("user_id", "someone-else");
    form.set("public_events", "on");
    await updateOutreachConsentAction(form);
    expect(upsert).toHaveBeenCalledWith({ user_id: "owner", public_events: true, public_announcements: false, membership_opportunities: false });
    expect(mocks.revalidate).toHaveBeenCalledWith("/dashboard/settings");
    expect(mocks.redirect).toHaveBeenCalledWith("/dashboard/settings?outreach=saved");
  });
  it("does not claim success when the database write fails", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: { message: "unavailable" } });
    mocks.client.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "owner" } }, error: null }) }, from: vi.fn(() => ({ upsert })) });
    await expect(updateOutreachConsentAction(new FormData())).rejects.toThrow("Unable to update outreach preferences");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
