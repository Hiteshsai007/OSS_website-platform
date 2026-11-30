"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireContactManager } from "@/lib/auth/require-contact-manager";

export type ContactManagementActionState = {
  error?: string;
  success?: string;
};

export async function updateContactInquiryStatusAction(
  inquiryId: string,
  status: "open" | "closed",
  _previousState: ContactManagementActionState,
): Promise<ContactManagementActionState> {
  void _previousState;

  if (!z.string().uuid().safeParse(inquiryId).success) {
    return { error: "Invalid inquiry identifier." };
  }
  if (status !== "open" && status !== "closed") {
    return { error: "Invalid inquiry status." };
  }

  const supabase = await requireContactManager();
  const { data, error } = await supabase.rpc("update_contact_inquiry_status", {
    target_inquiry_id: inquiryId,
    target_status: status,
  });
  if (error) {
    if (error.code === "22023") {
      return { error: error.message };
    }
    if (error.code === "42501") {
      throw new Error(`Contact inquiry status update was rejected: ${error.message}`);
    }
    throw new Error(`Unable to update contact inquiry: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Contact inquiry status update did not complete.");
  }

  revalidatePath("/admin/contact");
  return { success: status === "closed" ? "Inquiry closed." : "Inquiry reopened." };
}
