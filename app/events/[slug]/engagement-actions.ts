"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  submitFeedbackSchema,
  submitPhotoRemovalRequestSchema,
} from "@/lib/events/feedback-gallery-schema";

export interface EngagementActionResult {
  ok: boolean;
  message: string;
}

export async function submitEventFeedbackAction(
  slug: string,
  payload: {
    eventId: string;
    isAnonymous: boolean;
    overallRating: number;
    answers: Record<string, string | number>;
    writtenFeedback: string;
  },
): Promise<EngagementActionResult> {
  const parsed = submitFeedbackSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Please review your feedback response.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Feedback service is temporarily unavailable." };
  }
  const { error } = await supabase.rpc("submit_event_feedback", {
    p_event_id: parsed.data.eventId,
    p_is_anonymous: parsed.data.isAnonymous,
    p_overall_rating: parsed.data.overallRating,
    p_answers: parsed.data.answers,
    p_written_feedback: parsed.data.writtenFeedback,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/events/${slug}`);
  return {
    ok: true,
    message: parsed.data.isAnonymous
      ? "Thank you! Your anonymous feedback has been recorded without storing your identity."
      : "Thank you! Your feedback has been recorded.",
  };
}

export async function requestEventPhotoRemovalAction(
  slug: string,
  payload: {
    photoId: string;
    requestType: "consent_withdrawn" | "archive_request" | "removal_request";
    reason: string;
  },
): Promise<EngagementActionResult> {
  const parsed = submitPhotoRemovalRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Please provide valid request details.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Photo request service is temporarily unavailable." };
  }
  const { error } = await supabase.rpc("submit_event_photo_removal_request", {
    p_photo_id: parsed.data.photoId,
    p_request_type: parsed.data.requestType,
    p_reason: parsed.data.reason,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/events/${slug}`);
  return {
    ok: true,
    message:
      parsed.data.requestType === "consent_withdrawn"
        ? "Consent withdrawal received. The photo has been hidden immediately while organizers finalize removal."
        : "Your photo archive/removal request has been submitted for organizer review.",
  };
}
