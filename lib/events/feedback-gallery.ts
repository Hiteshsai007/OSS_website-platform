import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type FeedbackAudience,
  type FeedbackQuestion,
  type GalleryVisibility,
  type PhotoConsentStatus,
  type PhotoRemovalRequestType,
  type PhotoStatus,
  parseFeedbackQuestions,
} from "./feedback-gallery-schema";

export interface EventFeedbackFormRecord {
  event_id: string;
  is_open: boolean;
  allow_anonymous: boolean;
  audience: FeedbackAudience;
  prompt_intro: string;
  questions: FeedbackQuestion[];
  closes_at: string | null;
  updated_at: string;
}

export interface EventFeedbackSubmissionRecord {
  id: string;
  event_id: string;
  is_anonymous: boolean;
  respondent_id: string | null;
  respondent_name?: string | null;
  overall_rating: number;
  answers: Record<string, string | number>;
  written_feedback: string;
  submitted_at: string;
}

export interface EventFeedbackSummary {
  total_responses: number;
  anonymous_responses: number;
  identified_responses: number;
  average_rating: number;
  rating_distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
}

export interface EventGalleryAlbumRecord {
  id: string;
  event_id: string;
  title: string;
  description: string;
  visibility: GalleryVisibility;
  display_order: number;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface EventGalleryPhotoRecord {
  id: string;
  event_id: string;
  album_id: string;
  storage_path: string;
  mime_type: string;
  byte_size: number;
  caption: string;
  alt_text: string;
  photographer_credit: string;
  display_order: number;
  consent_status: PhotoConsentStatus;
  consent_notes: string;
  visibility: GalleryVisibility;
  status: PhotoStatus;
  archived_at: string | null;
  removed_at: string | null;
  storage_deleted_at: string | null;
  removal_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventPhotoRemovalRequestRecord {
  id: string;
  photo_id: string;
  event_id: string;
  requester_id: string;
  requester_name?: string | null;
  request_type: PhotoRemovalRequestType;
  reason: string;
  status: "pending" | "approved_archived" | "approved_removed" | "rejected";
  resolution_notes: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface PublicEventEngagementData {
  feedbackForm: EventFeedbackFormRecord | null;
  feedbackIsClosed: boolean;
  hasSubmittedFeedback: boolean;
  albums: Array<EventGalleryAlbumRecord & { photos: EventGalleryPhotoRecord[] }>;
  pendingRemovalRequests: Record<string, PhotoRemovalRequestType>;
}

export interface AdminEventEngagementData {
  feedbackForm: EventFeedbackFormRecord | null;
  feedbackSummary: EventFeedbackSummary;
  submissions: EventFeedbackSubmissionRecord[];
  albums: EventGalleryAlbumRecord[];
  photos: EventGalleryPhotoRecord[];
  pendingRemovalRequests: EventPhotoRemovalRequestRecord[];
  resolvedRemovalRequests: EventPhotoRemovalRequestRecord[];
}

const EMPTY_SUMMARY: EventFeedbackSummary = {
  total_responses: 0,
  anonymous_responses: 0,
  identified_responses: 0,
  average_rating: 0,
  rating_distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
};

const PHOTO_SELECT_COLUMNS =
  "id, event_id, album_id, storage_path, mime_type, byte_size, caption, alt_text, photographer_credit, display_order, consent_status, consent_notes, visibility, status, archived_at, removed_at, storage_deleted_at, removal_reason, created_at, updated_at";

const REMOVAL_REQUEST_COLUMNS =
  "id, photo_id, event_id, requester_id, request_type, reason, status, resolution_notes, resolved_at, created_at";

function mapFeedbackFormRow(row: Record<string, unknown>): EventFeedbackFormRecord {
  return {
    event_id: String(row.event_id),
    is_open: Boolean(row.is_open),
    allow_anonymous: Boolean(row.allow_anonymous),
    audience: (row.audience as FeedbackAudience) ?? "authenticated",
    prompt_intro: typeof row.prompt_intro === "string" ? row.prompt_intro : "",
    questions: parseFeedbackQuestions(row.questions),
    closes_at: typeof row.closes_at === "string" ? row.closes_at : null,
    updated_at: typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
  };
}

export async function loadPublicEventEngagement(
  supabase: SupabaseClient,
  eventId: string,
  userId: string | null,
): Promise<PublicEventEngagementData> {
  const [formResult, albumsResult, photosResult, receiptResult, requestsResult] =
    await Promise.all([
      supabase
        .from("event_feedback_forms")
        .select("event_id, is_open, allow_anonymous, audience, prompt_intro, questions, closes_at, updated_at")
        .eq("event_id", eventId)
        .maybeSingle(),
      supabase
        .from("event_gallery_albums")
        .select("id, event_id, title, description, visibility, display_order, is_archived, created_at, updated_at")
        .eq("event_id", eventId)
        .eq("is_archived", false)
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("event_gallery_photos")
        .select(PHOTO_SELECT_COLUMNS)
        .eq("event_id", eventId)
        .eq("status", "active")
        .eq("consent_status", "verified")
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: true }),
      userId
        ? supabase
            .from("event_feedback_receipts")
            .select("event_id")
            .eq("event_id", eventId)
            .eq("user_id", userId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      userId
        ? supabase
            .from("event_photo_removal_requests")
            .select("photo_id, request_type")
            .eq("event_id", eventId)
            .eq("requester_id", userId)
            .eq("status", "pending")
        : Promise.resolve({ data: [], error: null }),
    ]);

  const feedbackForm = formResult.data
    ? mapFeedbackFormRow(formResult.data as Record<string, unknown>)
    : null;

  const albums = (albumsResult.data ?? []) as EventGalleryAlbumRecord[];
  const photos = (photosResult.data ?? []) as EventGalleryPhotoRecord[];

  const photosByAlbum = new Map<string, EventGalleryPhotoRecord[]>();
  for (const photo of photos) {
    const existing = photosByAlbum.get(photo.album_id);
    if (existing) {
      existing.push(photo);
    } else {
      photosByAlbum.set(photo.album_id, [photo]);
    }
  }

  const pendingRemovalRequests: Record<string, PhotoRemovalRequestType> = {};
  for (const row of (requestsResult.data ?? []) as Array<{
    photo_id: string;
    request_type: PhotoRemovalRequestType;
  }>) {
    pendingRemovalRequests[row.photo_id] = row.request_type;
  }

  const feedbackIsClosed = feedbackForm
    ? !feedbackForm.is_open ||
      (feedbackForm.closes_at !== null &&
        Date.parse(feedbackForm.closes_at) <= Date.now())
    : true;

  return {
    feedbackForm,
    feedbackIsClosed,
    hasSubmittedFeedback: Boolean(receiptResult.data),
    albums: albums
      .map((album) => ({
        ...album,
        photos: photosByAlbum.get(album.id) ?? [],
      }))
      .filter((album) => album.photos.length > 0),
    pendingRemovalRequests,
  };
}

export async function loadAdminEventEngagement(
  supabase: SupabaseClient,
  eventId: string,
): Promise<AdminEventEngagementData> {
  const [
    formResult,
    summaryResult,
    submissionsResult,
    albumsResult,
    photosResult,
    pendingRequestsResult,
    resolvedRequestsResult,
  ] = await Promise.all([
    supabase
      .from("event_feedback_forms")
      .select("event_id, is_open, allow_anonymous, audience, prompt_intro, questions, closes_at, updated_at")
      .eq("event_id", eventId)
      .maybeSingle(),
    supabase.rpc("get_event_feedback_summary", { p_event_id: eventId }),
    supabase
      .from("event_feedback_submissions")
      .select("id, event_id, is_anonymous, respondent_id, overall_rating, answers, written_feedback, submitted_at")
      .eq("event_id", eventId)
      .order("submitted_at", { ascending: false })
      .limit(100),
    supabase
      .from("event_gallery_albums")
      .select("id, event_id, title, description, visibility, display_order, is_archived, created_at, updated_at")
      .eq("event_id", eventId)
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("event_gallery_photos")
      .select(PHOTO_SELECT_COLUMNS)
      .eq("event_id", eventId)
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: true }),
    // Load ALL pending removal requests oldest-first so resolved history never hides open requests
    supabase
      .from("event_photo_removal_requests")
      .select(REMOVAL_REQUEST_COLUMNS)
      .eq("event_id", eventId)
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
    supabase
      .from("event_photo_removal_requests")
      .select(REMOVAL_REQUEST_COLUMNS)
      .eq("event_id", eventId)
      .neq("status", "pending")
      .order("resolved_at", { ascending: false })
      .limit(100),
  ]);

  const rawSubmissions = (submissionsResult.data ?? []) as EventFeedbackSubmissionRecord[];
  const rawPendingRequests = (pendingRequestsResult.data ?? []) as EventPhotoRemovalRequestRecord[];
  const rawResolvedRequests = (resolvedRequestsResult.data ?? []) as EventPhotoRemovalRequestRecord[];

  const profileIds = Array.from(
    new Set([
      ...rawSubmissions
        .map((s) => (s.is_anonymous ? null : s.respondent_id))
        .filter((id): id is string => Boolean(id)),
      ...rawPendingRequests.map((r) => r.requester_id),
      ...rawResolvedRequests.map((r) => r.requester_id),
    ]),
  );

  const profileMap = new Map<string, string>();
  if (profileIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", profileIds);
    for (const profile of (profiles ?? []) as Array<{ id: string; display_name: string | null }>) {
      if (profile.display_name) {
        profileMap.set(profile.id, profile.display_name);
      }
    }
  }

  const attachRequesterName = (
    request: EventPhotoRemovalRequestRecord,
  ): EventPhotoRemovalRequestRecord => ({
    ...request,
    requester_name: profileMap.get(request.requester_id) ?? "Verified user",
  });

  return {
    feedbackForm: formResult.data
      ? mapFeedbackFormRow(formResult.data as Record<string, unknown>)
      : null,
    feedbackSummary:
      summaryResult.data && typeof summaryResult.data === "object"
        ? (summaryResult.data as EventFeedbackSummary)
        : EMPTY_SUMMARY,
    submissions: rawSubmissions.map((s) => ({
      ...s,
      respondent_name:
        s.is_anonymous || !s.respondent_id
          ? null
          : (profileMap.get(s.respondent_id) ?? "Verified participant"),
    })),
    albums: (albumsResult.data ?? []) as EventGalleryAlbumRecord[],
    photos: (photosResult.data ?? []) as EventGalleryPhotoRecord[],
    pendingRemovalRequests: rawPendingRequests.map(attachRequesterName),
    resolvedRemovalRequests: rawResolvedRequests.map(attachRequesterName),
  };
}
