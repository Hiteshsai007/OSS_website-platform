"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sendMembershipInvitation } from "@/lib/email/membership-invitation";
import { requireMembershipManager } from "@/lib/auth/require-membership-manager";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export type MembershipActionState = {
  error?: string;
  success?: string;
};

const emailSchema = z.string().trim().email().max(320);
const uuidSchema = z.string().uuid();
const dateSchema = z.string().refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value;
}, "Choose a valid expiration date.");

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function getInvitationOrigin(): string {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrl) {
    throw new Error("Invitation email delivery requires NEXT_PUBLIC_SITE_URL.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(siteUrl);
  } catch {
    throw new Error("NEXT_PUBLIC_SITE_URL must be a valid site URL.");
  }

  const isLocalHttp = parsedUrl.protocol === "http:"
    && ["localhost", "127.0.0.1"].includes(parsedUrl.hostname);
  if ((parsedUrl.protocol !== "https:" && !isLocalHttp)
      || parsedUrl.pathname !== "/"
      || parsedUrl.username
      || parsedUrl.password
      || parsedUrl.search
      || parsedUrl.hash) {
    throw new Error("NEXT_PUBLIC_SITE_URL must use HTTPS and contain only the site origin.");
  }

  return parsedUrl.origin;
}

export async function createMembershipInvitationAction(
  _previousState: MembershipActionState,
  formData: FormData,
): Promise<MembershipActionState> {
  const parsedEmail = emailSchema.safeParse(formString(formData, "email"));
  if (!parsedEmail.success) {
    return { error: "Enter a valid email address." };
  }

  const supabase = await requireMembershipManager();
  let siteOrigin: string;
  try {
    siteOrigin = getInvitationOrigin();
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invitation email configuration is invalid." };
  }

  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
    return { error: "Invitation email delivery is not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL." };
  }

  const normalizedEmail = parsedEmail.data.toLowerCase();
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: invitationId, error: createError } = await supabase.rpc("create_membership_invitation", {
    target_email: normalizedEmail,
    target_token_hash: tokenHash,
    target_expires_at: expiresAt,
  });

  if (createError) {
    if (createError.code === "42501") {
      return { error: "Membership-management permission is required." };
    }
    if (createError.code === "22023") {
      return { error: createError.message };
    }
    throw new Error(`Unable to create membership invitation: ${createError.message}`);
  }
  if (typeof invitationId !== "string") {
    throw new Error("Membership invitation creation did not return an invitation identifier.");
  }

  const invitationUrl = new URL("/membership/accept", siteOrigin);
  invitationUrl.searchParams.set("token", token);
  try {
    await sendMembershipInvitation(normalizedEmail, invitationUrl.toString());
  } catch (error) {
    const { error: revokeError } = await supabase.rpc("revoke_membership_invitation", {
      target_invitation_id: invitationId,
    });
    revalidatePath("/admin/memberships");

    if (revokeError) {
      console.error("Could not revoke an undelivered membership invitation:", {
        invitationId,
        code: revokeError.code,
      });
      throw new Error("Invitation delivery failed and its pending invitation could not be revoked. Contact an administrator.");
    }

    return {
      error: error instanceof Error
        ? `${error.message} The invitation was revoked; check the email configuration and try again.`
        : "Invitation email delivery failed. The invitation was revoked; try again.",
    };
  }

  revalidatePath("/admin/memberships");
  return { success: `Invitation sent to ${normalizedEmail}. It expires in seven days.` };
}

export async function reviewMembershipRequestAction(
  membershipId: string,
  _previousState: MembershipActionState,
  formData: FormData,
): Promise<MembershipActionState> {
  if (!uuidSchema.safeParse(membershipId).success) {
    return { error: "Invalid membership request." };
  }

  const decision = formString(formData, "decision");
  if (decision !== "approve" && decision !== "reject") {
    return { error: "Choose approve or reject." };
  }

  const expirationValue = formString(formData, "expiration_date");
  let expirationDate: string | null = null;
  if (decision === "approve") {
    const parsedDate = dateSchema.safeParse(expirationValue);
    if (!parsedDate.success) {
      return { error: parsedDate.error.issues[0]?.message ?? "Choose a valid expiration date." };
    }
    expirationDate = parsedDate.data;
  } else if (expirationValue) {
    return { error: "An expiration date is only required when approving a request." };
  }

  const supabase = await requireMembershipManager();
  const { data, error } = await supabase.rpc("review_membership_request", {
    target_membership_id: membershipId,
    target_decision: decision,
    target_expiration_date: expirationDate,
  });

  if (error) {
    if (error.code === "42501") {
      return { error: error.message };
    }
    if (error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to review membership request: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Membership request review did not complete successfully.");
  }

  revalidatePath("/admin/memberships");
  revalidatePath("/dashboard/membership");
  revalidatePath("/dashboard");
  redirect(`/admin/memberships?updated=${decision === "approve" ? "approved" : "rejected"}`);
}

export async function revokeMembershipInvitationAction(
  invitationId: string,
  _previousState: MembershipActionState,
  _formData: FormData,
): Promise<MembershipActionState> {
  void _previousState;
  void _formData;

  if (!uuidSchema.safeParse(invitationId).success) {
    return { error: "Invalid invitation." };
  }

  const supabase = await requireMembershipManager();
  const { error } = await supabase.rpc("revoke_membership_invitation", {
    target_invitation_id: invitationId,
  });

  if (error) {
    if (error.code === "42501" || error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to revoke membership invitation: ${error.message}`);
  }

  revalidatePath("/admin/memberships");
  redirect("/admin/memberships?updated=revoked");
}

export async function updateMembershipLifecycleSettingsAction(
  _previousState: MembershipActionState,
  formData: FormData,
): Promise<MembershipActionState> {
  const graceInput = formString(formData, "grace_period_days").trim();
  const graceDays = Number(graceInput);
  if (!/^\d+$/.test(graceInput) || !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 180) {
    return { error: "Set a grace period between 0 and 180 days." };
  }

  const reminderInput = formString(formData, "expiry_reminder_days").trim();
  const reminderDays = reminderInput
    ? reminderInput.split(",").map((value) => Number(value.trim()))
    : [];
  if (
    reminderDays.length > 5
    || reminderDays.some((days) => !Number.isInteger(days) || days < 1 || days > 180)
    || new Set(reminderDays).size !== reminderDays.length
  ) {
    return { error: "Enter up to five unique reminder offsets between 1 and 180 days, separated by commas." };
  }

  const renewalModel = formString(formData, "renewal_model").trim();
  if (renewalModel !== "rolling" && renewalModel !== "academic_period") {
    return { error: "Choose rolling or academic-period renewal." };
  }
  const termInput = formString(formData, "default_term_months").trim();
  const termMonths = Number(termInput);
  if (!/^\d+$/.test(termInput) || !Number.isInteger(termMonths) || termMonths < 1 || termMonths > 60) {
    return { error: "Set a default membership term between 1 and 60 months." };
  }
  const monthInput = formString(formData, "academic_period_expires_month").trim();
  const dayInput = formString(formData, "academic_period_expires_day").trim();
  const academicMonth = monthInput ? Number(monthInput) : null;
  const academicDay = dayInput ? Number(dayInput) : null;
  if (renewalModel === "academic_period" && (academicMonth === null || academicDay === null)) {
    return { error: "Set the academic period expiry month and day." };
  }
  if (
    (academicMonth !== null && (!Number.isInteger(academicMonth) || academicMonth < 1 || academicMonth > 12))
    || (academicDay !== null && (!Number.isInteger(academicDay) || academicDay < 1 || academicDay > 31))
  ) {
    return { error: "Set an academic period expiry month between 1 and 12 and a day between 1 and 31." };
  }

  const supabase = await requireMembershipManager();
  const { data, error } = await supabase.rpc("update_membership_lifecycle_settings", {
    target_grace_period_days: graceDays,
    target_expiry_reminder_days: reminderDays,
    target_renewal_model: renewalModel,
    target_default_term_months: termMonths,
    target_academic_period_expires_month: renewalModel === "academic_period" ? academicMonth : null,
    target_academic_period_expires_day: renewalModel === "academic_period" ? academicDay : null,
  });
  if (error) {
    if (error.code === "42501" || error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to update membership lifecycle settings: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Membership lifecycle settings were not saved.");
  }

  revalidatePath("/admin/memberships");
  return { success: "Membership lifecycle policy saved." };
}

export async function reviewMembershipRenewalAction(
  requestId: string,
  _previousState: MembershipActionState,
  formData: FormData,
): Promise<MembershipActionState> {
  if (!uuidSchema.safeParse(requestId).success) {
    return { error: "Invalid renewal request." };
  }
  const decision = formString(formData, "decision");
  if (decision !== "approve" && decision !== "reject") {
    return { error: "Choose approve or reject." };
  }

  const expirationValue = formString(formData, "expiration_date");
  let expirationDate: string | null = null;
  if (decision === "approve" && expirationValue.trim() !== "") {
    const parsedDate = dateSchema.safeParse(expirationValue);
    if (!parsedDate.success) {
      return { error: parsedDate.error.issues[0]?.message ?? "Choose a valid expiration date." };
    }
    expirationDate = parsedDate.data;
  } else if (decision !== "approve" && expirationValue) {
    return { error: "An expiration date is only used when approving a renewal." };
  }

  const reviewerNote = formString(formData, "reviewer_note").trim();
  if (reviewerNote.length > 2000) {
    return { error: "Reviewer notes must be 2,000 characters or fewer." };
  }

  const supabase = await requireMembershipManager();
  const { data, error } = await supabase.rpc("review_membership_renewal", {
    target_request_id: requestId,
    target_decision: decision,
    target_expiration_date: expirationDate,
    target_reviewer_note: reviewerNote,
  });
  if (error) {
    if (error.code === "42501" || error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to review membership renewal: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Membership renewal review did not complete successfully.");
  }

  revalidatePath("/admin/memberships");
  revalidatePath("/dashboard/membership");
  redirect("/admin/memberships?updated=renewal-reviewed");
}

export async function setManagedMembershipStatusAction(
  membershipId: string,
  _previousState: MembershipActionState,
  formData: FormData,
): Promise<MembershipActionState> {
  if (!uuidSchema.safeParse(membershipId).success) {
    return { error: "Invalid membership record." };
  }
  const status = formString(formData, "status");
  if (!["suspended", "revoked", "alumni"].includes(status)) {
    return { error: "Choose a valid membership status." };
  }
  const reason = formString(formData, "reason").trim();
  if (reason.length === 0 || reason.length > 1000) {
    return { error: "Provide a reason of 1,000 characters or fewer." };
  }

  const supabase = await requireMembershipManager();
  const { data, error } = await supabase.rpc("set_managed_membership_status", {
    target_membership_id: membershipId,
    target_status: status,
    target_reason: reason,
  });
  if (error) {
    if (error.code === "42501" || error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to change membership status: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Membership status was not changed.");
  }

  revalidatePath("/admin/memberships");
  revalidatePath("/dashboard/membership");
  return { success: "Membership status updated; existing leadership and custom permissions were revoked." };
}

export async function requestMembershipRenewalAction(
  _previousState: MembershipActionState,
  formData: FormData,
): Promise<MembershipActionState> {
  const message = formString(formData, "member_message").trim();
  if (message.length > 1000) {
    return { error: "Your message must be 1,000 characters or fewer." };
  }

  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("request_membership_renewal", {
    target_member_message: message,
  });
  if (error) {
    if (error.code === "42501" || error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to request membership renewal: ${error.message}`);
  }
  if (typeof data !== "string") {
    throw new Error("Membership renewal request did not return an identifier.");
  }

  revalidatePath("/admin/memberships");
  revalidatePath("/dashboard/membership");
  return { success: "Your renewal request was sent to membership administrators." };
}
