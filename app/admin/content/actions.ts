"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireHomepageManager } from "@/lib/auth/require-homepage-manager";
import { faqFormSchema } from "@/lib/faq-schema";
import { socialLinkFormSchema } from "@/lib/social-link-schema";

export type ContentActionState = {
  error?: string;
  success?: string;
};

export async function saveFaqAction(
  faqId: string | null,
  _prevState: ContentActionState,
  formData: FormData,
): Promise<ContentActionState> {
  void _prevState;
  const supabase = await requireHomepageManager();

  const parsed = faqFormSchema.safeParse({
    question: formData.get("question"),
    answer: formData.get("answer"),
    position: formData.get("position") ?? 0,
    published: formData.get("published") === "on",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid FAQ details." };
  }

  const { error } = await supabase.rpc("upsert_faq", {
    target_faq_id: faqId,
    target_question: parsed.data.question,
    target_answer: parsed.data.answer,
    target_position: parsed.data.position,
    target_published: parsed.data.published,
  });
  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/content");
  revalidatePath("/faq");
  return { success: faqId ? "FAQ updated." : "FAQ created." };
}

export async function deleteFaqAction(
  faqId: string,
  _prevState: ContentActionState,
): Promise<ContentActionState> {
  void _prevState;
  const supabase = await requireHomepageManager();

  const { error } = await supabase.rpc("delete_faq", { target_faq_id: faqId });
  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/content");
  revalidatePath("/faq");
  return { success: "FAQ deleted." };
}

export async function saveSocialLinkAction(
  _prevState: ContentActionState,
  formData: FormData,
): Promise<ContentActionState> {
  void _prevState;
  const supabase = await requireHomepageManager();

  const parsed = socialLinkFormSchema.safeParse({
    platform: formData.get("platform"),
    url: formData.get("url"),
    position: formData.get("position") ?? 0,
    active: formData.get("active") === "on",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid social link details." };
  }

  const { error } = await supabase.rpc("upsert_social_link", {
    target_platform: parsed.data.platform,
    target_url: parsed.data.url,
    target_position: parsed.data.position,
    target_active: parsed.data.active,
  });
  if (error) {
    return { error: error.message };
  }

  // Footer links are cached for static pages; push the change immediately.
  updateTag("public-social-links");
  revalidatePath("/admin/content");
  return { success: "Social link saved." };
}

export async function deleteSocialLinkAction(
  linkId: string,
  _prevState: ContentActionState,
): Promise<ContentActionState> {
  void _prevState;
  const supabase = await requireHomepageManager();

  const { error } = await supabase.rpc("delete_social_link", { target_link_id: linkId });
  if (error) {
    return { error: error.message };
  }

  updateTag("public-social-links");
  revalidatePath("/admin/content");
  return { success: "Social link removed." };
}
