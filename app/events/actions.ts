"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export type EventRegistrationActionState = {
  error?: string;
  success?: string;
};

const eventIdSchema = z.string().uuid();
const eventSlugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

function registrationErrorMessage(error: { code: string; message: string }): string | null {
  if (error.code === "42501" || error.code === "22023") {
    return error.message;
  }
  return null;
}

export async function registerForEventAction(
  eventSlug: string,
  _previousState: EventRegistrationActionState,
  formData: FormData,
): Promise<EventRegistrationActionState> {
  const eventId = formData.get("event_id");
  if (typeof eventId !== "string" || !eventIdSchema.safeParse(eventId).success
    || !eventSlugSchema.safeParse(eventSlug).success) {
    return { error: "This event registration link is invalid." };
  }

  const supabase = await requireVerifiedUser();
  const { data: registrationId, error } = await supabase.rpc("register_for_event", {
    target_event_id: eventId,
  });
  if (error) {
    const expectedError = registrationErrorMessage(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to register for event: ${error.message}`);
  }
  if (typeof registrationId !== "string") {
    throw new Error("Event registration did not return a registration identifier.");
  }

  const { data: registration, error: registrationError } = await supabase
    .from("event_registrations")
    .select("status")
    .eq("id", registrationId)
    .single();
  if (registrationError) {
    throw new Error(`Unable to load event registration status: ${registrationError.message}`);
  }

  revalidatePath("/events");
  revalidatePath(`/events/${eventSlug}`);
  const success = registration.status === "waitlisted"
    ? "You are on the event waitlist."
    : registration.status === "pending_approval"
      ? "Your event registration is awaiting approval."
      : "You are registered for this event.";
  return { success };
}

export async function cancelEventRegistrationAction(
  eventSlug: string,
  _previousState: EventRegistrationActionState,
  formData: FormData,
): Promise<EventRegistrationActionState> {
  const eventId = formData.get("event_id");
  if (typeof eventId !== "string" || !eventIdSchema.safeParse(eventId).success
    || !eventSlugSchema.safeParse(eventSlug).success) {
    return { error: "This event registration link is invalid." };
  }

  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("cancel_event_registration", {
    target_event_id: eventId,
  });
  if (error) {
    const expectedError = registrationErrorMessage(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to cancel event registration: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Event registration cancellation did not complete.");
  }

  revalidatePath("/events");
  revalidatePath(`/events/${eventSlug}`);
  return { success: "Your registration has been cancelled." };
}
