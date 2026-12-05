"use server";

import { revalidatePath } from "next/cache";
import { requireEventManager } from "@/lib/auth/require-event-manager";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import {
  resolvePhotoRemovalRequestSchema,
  updateGalleryPhotoSchema,
  upsertFeedbackFormSchema,
  upsertGalleryAlbumSchema,
  type FeedbackAudience,
  type FeedbackQuestion,
  type GalleryVisibility,
  type PhotoConsentStatus,
  type PhotoRemovalDecision,
  type PhotoStatus,
} from "@/lib/events/feedback-gallery-schema";

export interface AdminEngagementActionResult {
  ok: boolean;
  message: string;
}

export async function saveEventFeedbackFormAction(payload: {
  eventId: string;
  eventSlug: string;
  isOpen: boolean;
  allowAnonymous: boolean;
  audience: FeedbackAudience;
  promptIntro: string;
  questions: FeedbackQuestion[];
  closesAt: string | null;
}): Promise<AdminEngagementActionResult> {
  const parsed = upsertFeedbackFormSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid feedback form settings.",
    };
  }

  const supabase = await requireEventManager();
  const { error } = await supabase.rpc("upsert_event_feedback_form", {
    p_event_id: parsed.data.eventId,
    p_is_open: parsed.data.isOpen,
    p_allow_anonymous: parsed.data.allowAnonymous,
    p_audience: parsed.data.audience,
    p_prompt_intro: parsed.data.promptIntro,
    p_questions: parsed.data.questions,
    p_closes_at: parsed.data.closesAt ?? null,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/admin/events/${parsed.data.eventId}/engagement`);
  revalidatePath(`/events/${payload.eventSlug}`);
  return { ok: true, message: "Feedback form settings saved." };
}

export async function saveEventGalleryAlbumAction(payload: {
  albumId?: string | null;
  eventId: string;
  eventSlug: string;
  title: string;
  description: string;
  visibility: GalleryVisibility;
  displayOrder: number;
  isArchived: boolean;
}): Promise<AdminEngagementActionResult> {
  const parsed = upsertGalleryAlbumSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid gallery album details.",
    };
  }

  const supabase = await requireEventManager();
  const { error } = await supabase.rpc("upsert_event_gallery_album", {
    p_album_id: parsed.data.albumId ?? null,
    p_event_id: parsed.data.eventId,
    p_title: parsed.data.title,
    p_description: parsed.data.description,
    p_visibility: parsed.data.visibility,
    p_display_order: parsed.data.displayOrder,
    p_is_archived: parsed.data.isArchived,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/admin/events/${parsed.data.eventId}/engagement`);
  revalidatePath(`/events/${payload.eventSlug}`);
  return {
    ok: true,
    message: parsed.data.albumId ? "Gallery album updated." : "Gallery album created.",
  };
}

export async function updateEventGalleryPhotoAction(payload: {
  eventId: string;
  eventSlug: string;
  photoId: string;
  albumId: string;
  storagePath: string;
  caption: string;
  altText: string;
  photographerCredit: string;
  displayOrder: number;
  consentStatus: PhotoConsentStatus;
  consentNotes: string;
  visibility: GalleryVisibility;
  status: PhotoStatus;
  removalReason?: string | null;
}): Promise<AdminEngagementActionResult> {
  const parsed = updateGalleryPhotoSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid photo details.",
    };
  }

  const supabase = await requireEventManager();
  const { error } = await supabase.rpc("update_event_gallery_photo", {
    p_photo_id: parsed.data.photoId,
    p_album_id: parsed.data.albumId,
    p_caption: parsed.data.caption,
    p_alt_text: parsed.data.altText,
    p_photographer_credit: parsed.data.photographerCredit,
    p_display_order: parsed.data.displayOrder,
    p_consent_status: parsed.data.consentStatus,
    p_consent_notes: parsed.data.consentNotes,
    p_visibility: parsed.data.visibility,
    p_status: parsed.data.status,
    p_removal_reason: parsed.data.removalReason ?? null,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  // Purge underlying binary from private storage when organizer permanently removes a photo
  if (parsed.data.status === "removed" && payload.storagePath) {
    const secretClient = createSupabaseSecretClient();
    if (secretClient) {
      await secretClient.storage
        .from("event-gallery-media")
        .remove([payload.storagePath]);
    }
  }

  revalidatePath(`/admin/events/${payload.eventId}/engagement`);
  revalidatePath(`/events/${payload.eventSlug}`);
  return { ok: true, message: "Photo settings updated." };
}

export async function resolveEventPhotoRemovalRequestAction(payload: {
  eventId: string;
  eventSlug: string;
  requestId: string;
  storagePath?: string | null;
  decision: PhotoRemovalDecision;
  resolutionNotes: string;
  restoreConsent?: boolean;
}): Promise<AdminEngagementActionResult> {
  const parsed = resolvePhotoRemovalRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid resolution details.",
    };
  }

  const supabase = await requireEventManager();
  const { error } = await supabase.rpc("resolve_event_photo_removal_request", {
    p_request_id: parsed.data.requestId,
    p_decision: parsed.data.decision,
    p_resolution_notes: parsed.data.resolutionNotes,
    p_restore_consent: parsed.data.restoreConsent,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  if (parsed.data.decision === "approved_removed" && payload.storagePath) {
    const secretClient = createSupabaseSecretClient();
    if (secretClient) {
      await secretClient.storage
        .from("event-gallery-media")
        .remove([payload.storagePath]);
    }
  }

  revalidatePath(`/admin/events/${payload.eventId}/engagement`);
  revalidatePath(`/events/${payload.eventSlug}`);
  return { ok: true, message: "Photo request resolved." };
}
