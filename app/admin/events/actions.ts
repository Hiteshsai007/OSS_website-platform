"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { eventEditorSchema } from "@/lib/event-schema";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import {
  certificateTemplateInputSchema,
  hasApprovedSignatoryDetails,
} from "@/lib/certificate-schema";

export type EventActionState = {
  error?: string;
  success?: string;
};

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseEventForm(formData: FormData) {
  return eventEditorSchema.safeParse({
    slug: formString(formData, "slug"),
    title: formString(formData, "title"),
    summary: formString(formData, "summary"),
    description: formString(formData, "description"),
    starts_at: formString(formData, "starts_at"),
    ends_at: formString(formData, "ends_at"),
    location: formString(formData, "location"),
    format: formString(formData, "format"),
    eligibility: formString(formData, "eligibility"),
    status: formString(formData, "status"),
    capacity: formString(formData, "capacity"),
    waitlist_enabled: formData.get("waitlist_enabled") === "on",
    approval_required: formData.get("approval_required") === "on",
    registration_opens_at: formString(formData, "registration_opens_at"),
    registration_closes_at: formString(formData, "registration_closes_at"),
  });
}

function expectedDatabaseError(error: { code: string }) {
  if (error.code === "23505") {
    return "An event already uses that URL slug.";
  }
  if (error.code === "23514" || error.code === "22023") {
    return "Some event details do not meet the event rules.";
  }
  if (error.code === "42501") {
    return "The database rejected this change. Verify your event-management access.";
  }
  return null;
}

export async function createEventAction(
  _previousState: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  const parsed = parseEventForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the event details and try again." };
  }

  const supabase = await requireEventManager();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("The authenticated user could not be loaded.");
  }

  const { data, error } = await supabase
    .from("events")
    .insert({ ...parsed.data, created_by: userData.user.id })
    .select("id")
    .single();

  if (error) {
    const expectedError = expectedDatabaseError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to create event: ${error.message}`);
  }

  revalidatePath("/events");
  revalidatePath("/admin/events");
  redirect(`/admin/events/${data.id}?saved=created`);
}

export async function updateEventAction(
  eventId: string,
  _previousState: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  if (!z.string().uuid().safeParse(eventId).success) {
    return { error: "Invalid event identifier." };
  }

  const parsed = parseEventForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the event details and try again." };
  }

  const supabase = await requireEventManager();
  const { data, error } = await supabase
    .from("events")
    .update(parsed.data)
    .eq("id", eventId)
    .select("id, slug")
    .maybeSingle();

  if (error) {
    const expectedError = expectedDatabaseError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to update event: ${error.message}`);
  }
  if (!data) {
    return { error: "Event was not found or is no longer available for editing." };
  }

  revalidatePath("/events");
  revalidatePath("/admin/events");
  revalidatePath(`/events/${data.slug}`);
  revalidatePath("/dashboard/events");
  revalidatePath("/dashboard/notifications");
  redirect(`/admin/events/${data.id}?saved=updated`);
}

export async function updateEventAttendanceAction(
  eventId: string,
  registrationId: string,
  _previousState: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  if (!z.string().uuid().safeParse(eventId).success || !z.string().uuid().safeParse(registrationId).success) {
    return { error: "Invalid event or registration identifier." };
  }

  const parsedStatus = z.enum(["attended", "absent"]).safeParse(formString(formData, "status"));
  if (!parsedStatus.success) {
    return { error: "Choose a valid attendance status." };
  }

  const supabase = await requireEventManager();
  const { error } = await supabase.rpc("mark_event_attendance", {
    target_event_id: eventId,
    target_registration_id: registrationId,
    target_status: parsedStatus.data,
  });

  if (error) {
    if (error.code === "42501") {
      return { error: "You do not have permission to update event attendance." };
    }
    if (error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to update event attendance: ${error.message}`);
  }

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/dashboard/events");
  return { success: "Attendance updated." };
}

export async function reviewEventRegistrationAction(
  eventId: string,
  registrationId: string,
  _previousState: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  if (!z.string().uuid().safeParse(eventId).success || !z.string().uuid().safeParse(registrationId).success) {
    return { error: "Invalid event or registration identifier." };
  }

  const parsedDecision = z.enum(["approve", "reject"]).safeParse(formString(formData, "decision"));
  if (!parsedDecision.success) {
    return { error: "Choose whether to approve or reject this registration." };
  }

  const supabase = await requireEventManager();
  const { data, error } = await supabase.rpc("review_event_registration", {
    target_event_id: eventId,
    target_registration_id: registrationId,
    target_decision: parsedDecision.data,
  });

  if (error) {
    if (error.code === "42501") {
      return { error: "You do not have permission to review event registrations." };
    }
    if (error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to review event registration: ${error.message}`);
  }

  const reviewedStatus = z.enum(["approved", "rejected"]).parse(data);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/dashboard/events");
  return { success: `Registration ${reviewedStatus}.` };
}

export async function saveCertificateTemplateAction(
  eventId: string,
  _previousState: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  if (!z.string().uuid().safeParse(eventId).success) {
    return { error: "Invalid event identifier." };
  }

  const minAttendedMinutesValue = formString(formData, "min_attended_minutes");
  let eligibilityParameters: { min_attended_minutes?: number } = {};
  if (minAttendedMinutesValue !== "") {
    const minAttendedMinutes = Number(minAttendedMinutesValue);
    if (!Number.isInteger(minAttendedMinutes) || minAttendedMinutes < 0 || minAttendedMinutes > 10080) {
      return { error: "Enter whole minutes between 0 and 10080 for the participation duration condition." };
    }
    eligibilityParameters = { min_attended_minutes: minAttendedMinutes };
  }

  const parsed = certificateTemplateInputSchema.safeParse({
    title: formString(formData, "title"),
    issuer_name: formString(formData, "issuer_name"),
    signatory_name: formString(formData, "signatory_name"),
    signatory_title: formString(formData, "signatory_title"),
    accent_color: formString(formData, "accent_color"),
    eligibility_conditions: formData.getAll("eligibility_conditions")
      .filter((value): value is string => typeof value === "string"),
    eligibility_parameters: eligibilityParameters,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the certificate template details." };
  }

  const supabase = await requireEventManager();
  const { error } = await supabase
    .from("certificate_templates")
    .upsert({
      event_id: eventId,
      ...parsed.data,
    }, { onConflict: "event_id" });

  if (error) {
    if (error.code === "42501") {
      return { error: "You do not have permission to change this certificate template." };
    }
    if (error.code === "23514" || error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to save certificate template: ${error.message}`);
  }

  revalidatePath(`/admin/events/${eventId}`);
  return { success: "Certificate template saved." };
}

export async function updateEventParticipationAction(
  eventId: string,
  registrationId: string,
  _previousState: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  void _previousState;

  if (!z.string().uuid().safeParse(eventId).success || !z.string().uuid().safeParse(registrationId).success) {
    return { error: "Invalid event or registration identifier." };
  }

  function parseMoment(name: string): { value: string | null } | { error: string } {
    const raw = formString(formData, name);
    if (raw === "") return { value: null };
    // datetime-local values are wall-clock UTC (the form labels say so and the
    // inputs are populated from UTC instants), so parse them as UTC explicitly
    // instead of relying on the server's local time zone.
    const moment = new Date(`${raw}Z`);
    if (Number.isNaN(moment.getTime())) return { error: "Enter a valid participation time." };
    return { value: moment.toISOString() };
  }

  const checkedIn = parseMoment("checked_in_at");
  if ("error" in checkedIn) return { error: checkedIn.error };
  const checkedOut = parseMoment("checked_out_at");
  if ("error" in checkedOut) return { error: checkedOut.error };

  const verifiedNow = formData.get("assessment_verified") === "on";
  const verifiedBefore = formData.get("assessment_verified_current") === "1";
  const assessmentChange: boolean | null =
    verifiedNow === verifiedBefore ? null : verifiedNow;

  const supabase = await requireEventManager();
  const { error } = await supabase.rpc("record_event_participation", {
    target_event_id: eventId,
    target_registration_id: registrationId,
    p_checked_in_at: checkedIn.value,
    p_checked_out_at: checkedOut.value,
    p_assessment_verified: assessmentChange,
  });

  if (error) {
    if (error.code === "42501") {
      return { error: "You do not have permission to update event participation." };
    }
    if (error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to update event participation: ${error.message}`);
  }

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/dashboard/events");
  return { success: "Participation updated." };
}

export async function issueEventCertificateAction(
  eventId: string,
  registrationId: string,
  _previousState: EventActionState,
  _formData: FormData,
): Promise<EventActionState> {
  void _previousState;
  void _formData;

  if (!z.string().uuid().safeParse(eventId).success || !z.string().uuid().safeParse(registrationId).success) {
    return { error: "Invalid event or registration identifier." };
  }

  const supabase = await requireEventManager();
  const { data: templateRow, error: templateError } = await supabase
    .from("certificate_templates")
    .select("signatory_name, signatory_title")
    .eq("event_id", eventId)
    .maybeSingle();

  if (templateError) {
    if (templateError.code === "42501") {
      return { error: "You do not have permission to issue event certificates." };
    }
    throw new Error(`Unable to verify certificate template: ${templateError.message}`);
  }
  if (!templateRow) {
    return { error: "Configure a certificate template before issuing certificates." };
  }
  if (
    !hasApprovedSignatoryDetails({
      signatory_name: typeof templateRow.signatory_name === "string" ? templateRow.signatory_name : "",
      signatory_title: typeof templateRow.signatory_title === "string" ? templateRow.signatory_title : "",
    })
  ) {
    return {
      error:
        "Configure an approved signatory name and title on the certificate template before issuing certificates.",
    };
  }

  const { data, error } = await supabase.rpc("issue_event_certificate", {
    target_event_id: eventId,
    target_registration_id: registrationId,
  });

  if (error) {
    if (error.code === "42501") {
      return { error: "You do not have permission to issue event certificates." };
    }
    if (error.code === "22023" || error.code === "23505") {
      return { error: error.message };
    }
    throw new Error(`Unable to issue event certificate: ${error.message}`);
  }

  const certificateId = z.string().uuid().parse(data);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/dashboard/events");
  revalidatePath(`/certificates/${certificateId}`);
  return { success: "Certificate issued." };
}

export async function revokeEventCertificateAction(
  eventId: string,
  certificateId: string,
  _previousState: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  if (!z.string().uuid().safeParse(eventId).success || !z.string().uuid().safeParse(certificateId).success) {
    return { error: "Invalid event or certificate identifier." };
  }

  const parsedReason = z.string().trim().min(1).max(1000).safeParse(formString(formData, "reason"));
  if (!parsedReason.success) {
    return { error: "Enter a revocation reason of 1 to 1000 characters." };
  }

  const supabase = await requireEventManager();
  const { error } = await supabase.rpc("revoke_event_certificate", {
    target_certificate_id: certificateId,
    revocation_reason: parsedReason.data,
  });

  if (error) {
    if (error.code === "42501") {
      return { error: "You do not have permission to revoke event certificates." };
    }
    if (error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to revoke event certificate: ${error.message}`);
  }

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/dashboard/events");
  revalidatePath(`/certificates/${certificateId}`);
  return { success: "Certificate revoked." };
}
