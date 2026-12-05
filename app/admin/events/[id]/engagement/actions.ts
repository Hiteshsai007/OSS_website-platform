"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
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

async function purgeRemovedPhotoStorage(
  supabase: Awaited<ReturnType<typeof requireEventManager>>,
  photoId: string,
  storagePath: string,
): Promise<{ purged: boolean; warning?: string }> {
  if (!storagePath) {
    return {
      purged: false,
      warning:
        "Photo is marked removed, but its storage path was missing. Use Retry storage purge from the Photos section.",
    };
  }

  const secretClient = createSupabaseSecretClient();
  if (!secretClient) {
    return {
      purged: false,
      warning:
        "Photo is hidden and marked removed in the database, but storage deletion could not run because SUPABASE_SECRET_KEY is unavailable. Use Retry storage purge once configured.",
    };
  }

  const { error: removeError } = await secretClient.storage
    .from("event-gallery-media")
    .remove([storagePath]);

  if (removeError) {
    return {
      purged: false,
      warning: `Photo is hidden and marked removed, but deleting the underlying file failed (${removeError.message}). Use Retry storage purge to complete deletion.`,
    };
  }

  const { error: markError } = await supabase.rpc(
    "mark_event_gallery_photo_storage_deleted",
    { p_photo_id: photoId },
  );

  if (markError) {
    return {
      purged: false,
      warning: `Storage file deleted, but recording purge confirmation failed (${markError.message}).`,
    };
  }

  return { purged: true };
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

  revalidatePath(`/admin/events/${payload.eventId}/engagement`);
  revalidatePath(`/events/${payload.eventSlug}`);

  if (parsed.data.status === "removed") {
    const purgeResult = await purgeRemovedPhotoStorage(
      supabase,
      parsed.data.photoId,
      payload.storagePath,
    );
    if (!purgeResult.purged) {
      return {
        ok: false,
        message: purgeResult.warning ?? "Storage deletion is still pending.",
      };
    }
    return { ok: true, message: "Photo removed and underlying storage file purged." };
  }

  return { ok: true, message: "Photo settings updated." };
}

export async function resolveEventPhotoRemovalRequestAction(payload: {
  eventId: string;
  eventSlug: string;
  requestId: string;
  photoId: string;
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

  revalidatePath(`/admin/events/${payload.eventId}/engagement`);
  revalidatePath(`/events/${payload.eventSlug}`);

  if (parsed.data.decision === "approved_removed") {
    const purgeResult = await purgeRemovedPhotoStorage(
      supabase,
      payload.photoId,
      payload.storagePath ?? "",
    );
    if (!purgeResult.purged) {
      return {
        ok: false,
        message: purgeResult.warning ?? "Storage deletion is still pending.",
      };
    }
    return {
      ok: true,
      message: "Photo removal approved and underlying storage file purged.",
    };
  }

  return { ok: true, message: "Photo request resolved." };
}

export async function retryPurgeGalleryPhotoStorageAction(payload: {
  eventId: string;
  eventSlug: string;
  photoId: string;
  storagePath: string;
}): Promise<AdminEngagementActionResult> {
  const parsed = z
    .object({
      eventId: z.string().uuid(),
      photoId: z.string().uuid(),
      storagePath: z.string().min(1),
    })
    .safeParse(payload);

  if (!parsed.success) {
    return { ok: false, message: "Invalid photo storage purge request." };
  }

  const supabase = await requireEventManager();
  const purgeResult = await purgeRemovedPhotoStorage(
    supabase,
    parsed.data.photoId,
    parsed.data.storagePath,
  );

  revalidatePath(`/admin/events/${payload.eventId}/engagement`);
  revalidatePath(`/events/${payload.eventSlug}`);

  if (!purgeResult.purged) {
    return {
      ok: false,
      message: purgeResult.warning ?? "Could not delete underlying storage file.",
    };
  }

  return { ok: true, message: "Removed photo storage file purged." };
}
