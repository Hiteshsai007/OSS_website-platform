import { beforeEach, describe, expect, it, vi } from "vitest";

const { updateTag, revalidatePath, rpc, requireHomepageManager } = vi.hoisted(() => ({
  updateTag: vi.fn(),
  revalidatePath: vi.fn(),
  rpc: vi.fn(),
  requireHomepageManager: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag, revalidatePath }));
vi.mock("@/lib/auth/require-homepage-manager", () => ({ requireHomepageManager }));

import {
  deleteFaqAction,
  deleteSocialLinkAction,
  saveFaqAction,
  saveSocialLinkAction,
} from "@/app/admin/content/actions";

function faqFormData(overrides: Record<string, string> = {}) {
  const formData = new FormData();
  formData.set("question", overrides.question ?? "How do I join?");
  formData.set("answer", overrides.answer ?? "Sign up and come to a meeting.");
  formData.set("position", overrides.position ?? "1");
  if (overrides.published !== "off") {
    formData.set("published", "on");
  }
  return formData;
}

function socialFormData(overrides: Record<string, string> = {}) {
  const formData = new FormData();
  formData.set("platform", overrides.platform ?? "github");
  formData.set("url", overrides.url ?? "https://github.com/Open-Source-Software-Club");
  formData.set("position", overrides.position ?? "1");
  if (overrides.active !== "off") {
    formData.set("active", "on");
  }
  return formData;
}

describe("admin content actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireHomepageManager.mockResolvedValue({ rpc });
    rpc.mockResolvedValue({ error: null });
  });

  it("creates a FAQ through the guarded RPC and revalidates both pages", async () => {
    const state = await saveFaqAction(null, {}, faqFormData());

    expect(rpc).toHaveBeenCalledWith("upsert_faq", {
      target_faq_id: null,
      target_question: "How do I join?",
      target_answer: "Sign up and come to a meeting.",
      target_position: 1,
      target_published: true,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/content");
    expect(revalidatePath).toHaveBeenCalledWith("/faq");
    expect(state).toEqual({ success: "FAQ created." });
  });

  it("passes the FAQ id through when editing and surfaces validation errors", async () => {
    const id = "f1000000-0000-0000-0000-000000000001";
    const okState = await saveFaqAction(id, {}, faqFormData({ published: "off" }));
    expect(rpc).toHaveBeenCalledWith("upsert_faq", expect.objectContaining({ target_faq_id: id, target_published: false }));
    expect(okState).toEqual({ success: "FAQ updated." });

    rpc.mockClear();
    const badState = await saveFaqAction(null, {}, faqFormData({ question: "x" }));
    expect(rpc).not.toHaveBeenCalled();
    expect(badState.error).toMatch(/question/i);
  });

  it("saves social links, pushes the footer cache tag, and validates input", async () => {
    const state = await saveSocialLinkAction({}, socialFormData());
    expect(rpc).toHaveBeenCalledWith("upsert_social_link", {
      target_platform: "github",
      target_url: "https://github.com/Open-Source-Software-Club",
      target_position: 1,
      target_active: true,
    });
    expect(updateTag).toHaveBeenCalledWith("public-social-links");
    expect(state).toEqual({ success: "Social link saved." });

    rpc.mockClear();
    updateTag.mockClear();
    const badState = await saveSocialLinkAction({}, socialFormData({ url: "http://x.com/example" }));
    expect(rpc).not.toHaveBeenCalled();
    expect(updateTag).not.toHaveBeenCalled();
    expect(badState.error).toMatch(/https/i);
  });

  it("deletes FAQs and social links with cache invalidation for the footer", async () => {
    const faqState = await deleteFaqAction("f1000000-0000-0000-0000-000000000001", {});
    expect(rpc).toHaveBeenCalledWith("delete_faq", {
      target_faq_id: "f1000000-0000-0000-0000-000000000001",
    });
    expect(faqState).toEqual({ success: "FAQ deleted." });

    const linkState = await deleteSocialLinkAction("a1000000-0000-0000-0000-000000000001", {});
    expect(rpc).toHaveBeenCalledWith("delete_social_link", {
      target_link_id: "a1000000-0000-0000-0000-000000000001",
    });
    expect(updateTag).toHaveBeenCalledWith("public-social-links");
    expect(linkState).toEqual({ success: "Social link removed." });
  });
});
