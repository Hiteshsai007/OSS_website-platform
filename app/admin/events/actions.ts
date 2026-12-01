"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { eventEditorSchema } from "@/lib/event-schema";
import { requireEventManager } from "@/lib/auth/require-event-manager";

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
