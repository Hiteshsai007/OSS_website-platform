"use server";

import { contactInquirySchema } from "@/lib/contact-inquiry-schema";
import { ContactInquiryEmailError, sendContactInquiryNotification } from "@/lib/email/contact-inquiry";
import { issueFormSubmissionGrant, verifyFormCaptcha } from "@/lib/security/form-protection";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ContactInquiryFieldErrors = Partial<
  Record<"name" | "email" | "subject" | "message", string[]>
>;

export type ContactInquiryActionState = {
  error?: string;
  fieldErrors?: ContactInquiryFieldErrors;
  success?: string;
};

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function submitContactInquiryAction(
  _previousState: ContactInquiryActionState,
  formData: FormData,
): Promise<ContactInquiryActionState> {
  if (formString(formData, "website")) {
    return { error: "We could not accept this request. Please try again." };
  }

  const captcha = await verifyFormCaptcha({
    turnstileToken: formString(formData, "turnstile_token"),
  });
  if (!captcha.ok) {
    return { error: captcha.reason };
  }

  if (!(await issueFormSubmissionGrant("contact"))) {
    return { error: "Security verification is unavailable right now. Please try again." };
  }

  const parsed = contactInquirySchema.safeParse({
    name: formString(formData, "name"),
    email: formString(formData, "email"),
    subject: formString(formData, "subject"),
    message: formString(formData, "message"),
  });
  if (!parsed.success) {
    return {
      error: "Check the highlighted fields and try again.",
      fieldErrors: parsed.error.flatten()
        .fieldErrors as ContactInquiryFieldErrors,
    };
  }

  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL || !process.env.CONTACT_INQUIRY_RECIPIENT) {
    return { error: "The contact form is not configured yet. For website issues, use the public GitHub issue tracker." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { error: "The contact form is unavailable because database configuration is missing." };
  }

  const { data: inquiryId, error } = await supabase.rpc("submit_contact_inquiry", {
    target_name: parsed.data.name,
    target_email: parsed.data.email,
    target_subject: parsed.data.subject,
    target_message: parsed.data.message,
  });
  if (error) {
    if (error.code === "22023") {
      return { error: error.message };
    }
    if (error.code === "42501") {
      throw new Error(`Contact inquiry was rejected: ${error.message}`);
    }
    throw new Error(`Unable to save contact inquiry: ${error.message}`);
  }
  if (typeof inquiryId !== "string") {
    throw new Error("Contact inquiry submission did not return an identifier.");
  }

  try {
    await sendContactInquiryNotification(parsed.data);
  } catch (notificationError) {
    if (notificationError instanceof ContactInquiryEmailError) {
      return {
        error: "Your inquiry was saved, but its email notification could not be delivered. The club can still review it; please do not submit it again.",
      };
    }
    throw notificationError;
  }

  return { success: "Your inquiry has been sent to the club." };
}
