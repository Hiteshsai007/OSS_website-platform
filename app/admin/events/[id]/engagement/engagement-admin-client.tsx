"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type {
  AdminEventEngagementData,
  EventGalleryAlbumRecord,
  EventGalleryPhotoRecord,
} from "@/lib/events/feedback-gallery";
import type {
  FeedbackAudience,
  FeedbackQuestion,
  FeedbackQuestionType,
  GalleryVisibility,
  PhotoConsentStatus,
  PhotoRemovalDecision,
  PhotoStatus,
} from "@/lib/events/feedback-gallery-schema";
import {
  resolveEventPhotoRemovalRequestAction,
  retryPurgeGalleryPhotoStorageAction,
  saveEventFeedbackFormAction,
  saveEventGalleryAlbumAction,
  updateEventGalleryPhotoAction,
} from "./actions";

interface EngagementAdminClientProps {
  eventId: string;
  eventSlug: string;
  data: AdminEventEngagementData;
}

interface QuestionDraft extends FeedbackQuestion {
  editorKey: string;
  optionsText: string;
}

function toQuestionDrafts(questions: FeedbackQuestion[]): QuestionDraft[] {
  return questions.map((q, index) => ({
    ...q,
    editorKey: `existing-${index}`,
    optionsText: (q.options ?? []).join(", "),
  }));
}

export function EngagementAdminClient({
  eventId,
  eventSlug,
  data,
}: EngagementAdminClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [banner, setBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Feedback form configuration state with stable editor keys & raw options text
  const nextQuestionKeyRef = useRef(data.feedbackForm?.questions.length ?? 0);
  const [isOpen, setIsOpen] = useState(data.feedbackForm?.is_open ?? true);
  const [allowAnonymous, setAllowAnonymous] = useState(
    data.feedbackForm?.allow_anonymous ?? true,
  );
  const [audience, setAudience] = useState<FeedbackAudience>(
    data.feedbackForm?.audience ?? "authenticated",
  );
  const [promptIntro, setPromptIntro] = useState(
    data.feedbackForm?.prompt_intro ?? "",
  );
  const [questions, setQuestions] = useState<QuestionDraft[]>(() =>
    toQuestionDrafts(data.feedbackForm?.questions ?? []),
  );

  // New album form state
  const [albumTitle, setAlbumTitle] = useState("");
  const [albumDescription, setAlbumDescription] = useState("");
  const [albumVisibility, setAlbumVisibility] =
    useState<GalleryVisibility>("public");
  const [albumOrder, setAlbumOrder] = useState(data.albums.length);

  // Bulk upload state (auto-falls back to first available album whenever albums arrive)
  const [uploadAlbumId, setUploadAlbumId] = useState(data.albums[0]?.id ?? "");
  const effectiveUploadAlbumId =
    uploadAlbumId && data.albums.some((album) => album.id === uploadAlbumId)
      ? uploadAlbumId
      : (data.albums[0]?.id ?? "");
  const [uploadConsent, setUploadConsent] =
    useState<PhotoConsentStatus>("pending");
  const [uploadVisibility, setUploadVisibility] =
    useState<GalleryVisibility>("public");
  const [uploadCredit, setUploadCredit] = useState("");
  const [uploadCaption, setUploadCaption] = useState("");
  const [uploadConsentNotes, setUploadConsentNotes] = useState("");
  const [uploadFiles, setUploadFiles] = useState<FileList | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const photoById = new Map<string, EventGalleryPhotoRecord>(
    data.photos.map((photo) => [photo.id, photo]),
  );

  function addQuestion() {
    const keyNum = nextQuestionKeyRef.current++;
    setQuestions((prev) => [
      ...prev,
      {
        editorKey: `added-${keyNum}`,
        id: `question_${prev.length + 1}`,
        label: "",
        type: "rating",
        required: false,
        optionsText: "",
      },
    ]);
  }

  function updateQuestion(
    editorKey: string,
    patch: Partial<QuestionDraft>,
  ) {
    setQuestions((prev) =>
      prev.map((q) => (q.editorKey === editorKey ? { ...q, ...patch } : q)),
    );
  }

  function removeQuestion(editorKey: string) {
    setQuestions((prev) => prev.filter((q) => q.editorKey !== editorKey));
  }

  function handleSaveFeedbackForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBanner(null);

    const normalizedQuestions: FeedbackQuestion[] = questions.map((q) => ({
      id: q.id,
      label: q.label,
      type: q.type,
      required: q.required,
      ...(q.type === "multiple_choice"
        ? {
            options: q.optionsText
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean),
          }
        : {}),
    }));

    startTransition(async () => {
      const result = await saveEventFeedbackFormAction({
        eventId,
        eventSlug,
        isOpen,
        allowAnonymous,
        audience,
        promptIntro,
        questions: normalizedQuestions,
        closesAt: data.feedbackForm?.closes_at ?? null,
      });
      setBanner({
        tone: result.ok ? "success" : "error",
        text: result.message,
      });
      if (result.ok) router.refresh();
    });
  }

  function handleCreateAlbum(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBanner(null);

    startTransition(async () => {
      const result = await saveEventGalleryAlbumAction({
        eventId,
        eventSlug,
        title: albumTitle,
        description: albumDescription,
        visibility: albumVisibility,
        displayOrder: albumOrder,
        isArchived: false,
      });
      setBanner({
        tone: result.ok ? "success" : "error",
        text: result.message,
      });
      if (result.ok) {
        setAlbumTitle("");
        setAlbumDescription("");
        setAlbumOrder((n) => n + 1);
        router.refresh();
      }
    });
  }

  function handleToggleArchiveAlbum(album: EventGalleryAlbumRecord) {
    setBanner(null);
    startTransition(async () => {
      const result = await saveEventGalleryAlbumAction({
        albumId: album.id,
        eventId,
        eventSlug,
        title: album.title,
        description: album.description,
        visibility: album.visibility,
        displayOrder: album.display_order,
        isArchived: !album.is_archived,
      });
      setBanner({
        tone: result.ok ? "success" : "error",
        text: result.message,
      });
      if (result.ok) router.refresh();
    });
  }

  async function handleBulkUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!effectiveUploadAlbumId || !uploadFiles || uploadFiles.length === 0) {
      setBanner({
        tone: "error",
        text: "Select a destination album and at least one image file.",
      });
      return;
    }

    setBanner(null);
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.set("albumId", effectiveUploadAlbumId);
      formData.set("consentStatus", uploadConsent);
      formData.set("visibility", uploadVisibility);
      formData.set("photographerCredit", uploadCredit);
      formData.set("caption", uploadCaption);
      formData.set("consentNotes", uploadConsentNotes);

      for (const file of Array.from(uploadFiles)) {
        formData.append("files", file);
      }

      const response = await fetch(`/api/admin/events/${eventId}/gallery/upload`, {
        method: "POST",
        body: formData,
      });
      const body = (await response.json()) as {
        error?: string;
        uploadedCount?: number;
        errors?: Array<{ filename: string; error: string }>;
      };

      if (!response.ok) {
        setBanner({
          tone: "error",
          text:
            body.error ??
            body.errors?.[0]?.error ??
            "Could not upload gallery photos.",
        });
      } else {
        const failedCount = body.errors?.length ?? 0;
        setBanner({
          tone: "success",
          text:
            failedCount > 0
              ? `Uploaded ${body.uploadedCount ?? 0} photo(s); ${failedCount} file(s) skipped.`
              : `Uploaded ${body.uploadedCount ?? 0} photo(s) to private gallery storage.`,
        });
        setUploadFiles(null);
        router.refresh();
      }
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="space-y-10">
      {banner ? (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          className={`rounded-lg border p-4 text-sm ${
            banner.tone === "success"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* SECTION 1: Feedback Configuration & Responses */}
      <section className="space-y-6 rounded-xl border border-border bg-surface p-6">
        <div>
          <h2 className="text-lg font-semibold">Event feedback form</h2>
          <p className="mt-1 text-sm text-muted">
            Configure ratings, multiple choice, and written prompts. Anonymous
            responses never store a participant&apos;s identity.
          </p>
        </div>

        <form onSubmit={handleSaveFeedbackForm} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isOpen}
                onChange={(e) => setIsOpen(e.target.checked)}
              />
              <span>Accepting responses</span>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allowAnonymous}
                onChange={(e) => setAllowAnonymous(e.target.checked)}
              />
              <span>Allow anonymous responses</span>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-muted">Eligible respondents</span>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as FeedbackAudience)}
                className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
              >
                <option value="authenticated">Any verified signed-in user</option>
                <option value="registered_only">Registered participants only</option>
                <option value="attendees_only">Verified attendees only</option>
              </select>
            </label>
          </div>

          <label className="block text-sm">
            <span className="mb-1 block text-xs text-muted">Introductory prompt</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={promptIntro}
              onChange={(e) => setPromptIntro(e.target.value)}
              placeholder="Optional note shown above the feedback form..."
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
          </label>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Custom questions ({questions.length}/20)</h3>
              <button
                type="button"
                onClick={addQuestion}
                disabled={questions.length >= 20}
                className="rounded-md border border-border px-3 py-1 text-xs font-medium hover:bg-background"
              >
                Add question
              </button>
            </div>

            {questions.map((question) => (
              <div
                key={question.editorKey}
                className="space-y-3 rounded-lg border border-border bg-background p-4 text-sm"
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    value={question.id}
                    onChange={(e) =>
                      updateQuestion(question.editorKey, {
                        id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""),
                      })
                    }
                    placeholder="slug_id"
                    aria-label="Question slug ID"
                    className="rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs"
                  />
                  <select
                    value={question.type}
                    aria-label="Question type"
                    onChange={(e) => {
                      const nextType = e.target.value as FeedbackQuestionType;
                      updateQuestion(question.editorKey, {
                        type: nextType,
                        optionsText:
                          nextType === "multiple_choice"
                            ? (question.optionsText || "Yes, No")
                            : "",
                      });
                    }}
                    className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <option value="rating">1-5 Rating</option>
                    <option value="multiple_choice">Multiple choice</option>
                    <option value="text">Written text</option>
                  </select>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={question.required}
                        onChange={(e) =>
                          updateQuestion(question.editorKey, {
                            required: e.target.checked,
                          })
                        }
                      />
                      <span>Required</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeQuestion(question.editorKey)}
                      className="text-xs text-rose-400 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={question.label}
                  onChange={(e) =>
                    updateQuestion(question.editorKey, { label: e.target.value })
                  }
                  placeholder="Question text..."
                  aria-label="Question label"
                  className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-sm"
                />
                {question.type === "multiple_choice" ? (
                  <input
                    type="text"
                    value={question.optionsText}
                    onChange={(e) =>
                      updateQuestion(question.editorKey, {
                        optionsText: e.target.value,
                      })
                    }
                    placeholder="Comma-separated options (e.g. Beginner, Intermediate, Advanced)"
                    aria-label="Multiple choice options"
                    className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
                  />
                ) : null}
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-60"
          >
            {isPending ? "Saving..." : "Save feedback form"}
          </button>
        </form>

        {/* Feedback summary & responses */}
        <div className="border-t border-border pt-6">
          <h3 className="text-sm font-semibold">
            Feedback summary ({data.feedbackSummary.total_responses} responses)
          </h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-xs text-muted">Average rating</p>
              <p className="mt-1 text-xl font-semibold">
                {data.feedbackSummary.average_rating} / 5
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-xs text-muted">Total responses</p>
              <p className="mt-1 text-xl font-semibold">
                {data.feedbackSummary.total_responses}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-xs text-muted">Anonymous</p>
              <p className="mt-1 text-xl font-semibold">
                {data.feedbackSummary.anonymous_responses}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-xs text-muted">Identified</p>
              <p className="mt-1 text-xl font-semibold">
                {data.feedbackSummary.identified_responses}
              </p>
            </div>
          </div>

          {data.submissions.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {data.submissions.map((submission) => (
                <li
                  key={submission.id}
                  className="rounded-lg border border-border bg-background p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {submission.is_anonymous
                        ? "Anonymous participant"
                        : submission.respondent_name}
                    </span>
                    <span className="font-mono text-xs text-muted">
                      Rating: {submission.overall_rating}/5
                    </span>
                  </div>
                  {submission.written_feedback ? (
                    <p className="mt-2 whitespace-pre-wrap text-muted">
                      {submission.written_feedback}
                    </p>
                  ) : null}
                  {Object.keys(submission.answers ?? {}).length > 0 ? (
                    <dl className="mt-2 grid gap-1 text-xs text-muted">
                      {Object.entries(submission.answers).map(([k, v]) => (
                        <div key={k} className="flex gap-2">
                          <dt className="font-mono text-foreground">{k}:</dt>
                          <dd>{String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-muted">No feedback responses received yet.</p>
          )}
        </div>
      </section>

      {/* SECTION 2: Gallery Albums & Bulk Upload */}
      <section className="space-y-6 rounded-xl border border-border bg-surface p-6">
        <div>
          <h2 className="text-lg font-semibold">Gallery albums &amp; bulk upload</h2>
          <p className="mt-1 text-sm text-muted">
            All photos are stored in a private bucket and streamed only after RLS
            checks album visibility, archival status, and verified photo consent.
          </p>
        </div>

        <form onSubmit={handleCreateAlbum} className="grid gap-3 rounded-lg border border-border bg-background p-4 sm:grid-cols-2">
          <input
            type="text"
            required
            maxLength={120}
            value={albumTitle}
            onChange={(e) => setAlbumTitle(e.target.value)}
            placeholder="New album title (e.g. Keynote & Demos)"
            className="rounded border border-border bg-surface px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <select
              value={albumVisibility}
              onChange={(e) => setAlbumVisibility(e.target.value as GalleryVisibility)}
              className="flex-1 rounded border border-border bg-surface px-3 py-2 text-sm"
            >
              <option value="public">Public</option>
              <option value="members">Active members only</option>
              <option value="organizers_only">Organizers only</option>
            </select>
            <input
              type="number"
              min={0}
              value={albumOrder}
              onChange={(e) => setAlbumOrder(Number(e.target.value))}
              aria-label="Display order"
              className="w-20 rounded border border-border bg-surface px-2.5 py-2 text-sm"
            />
          </div>
          <input
            type="text"
            maxLength={1000}
            value={albumDescription}
            onChange={(e) => setAlbumDescription(e.target.value)}
            placeholder="Optional album description"
            className="rounded border border-border bg-surface px-3 py-2 text-sm sm:col-span-2"
          />
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={isPending}
              className="rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-60"
            >
              Create album
            </button>
          </div>
        </form>

        {data.albums.length > 0 ? (
          <ul className="space-y-2">
            {data.albums.map((album) => (
              <li
                key={album.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3 text-sm"
              >
                <div>
                  <span className="font-medium">{album.title}</span>
                  <span className="ml-2 text-xs text-muted">
                    ({album.visibility.replaceAll("_", " ")} · order {album.display_order}
                    {album.is_archived ? " · archived" : ""})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleArchiveAlbum(album)}
                  disabled={isPending}
                  className="rounded border border-border px-3 py-1 text-xs hover:bg-surface"
                >
                  {album.is_archived ? "Unarchive album" : "Archive album"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Create an album before uploading photos.</p>
        )}

        {data.albums.length > 0 ? (
          <form
            onSubmit={handleBulkUpload}
            className="space-y-4 rounded-lg border border-border bg-background p-4"
          >
            <h3 className="text-sm font-semibold">Bulk upload photos (up to 20 images, 10 MB each)</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <select
                value={effectiveUploadAlbumId}
                onChange={(e) => setUploadAlbumId(e.target.value)}
                aria-label="Destination album"
                className="rounded border border-border bg-surface px-3 py-2 text-sm"
              >
                {data.albums.map((album) => (
                  <option key={album.id} value={album.id}>
                    {album.title}
                  </option>
                ))}
              </select>
              <select
                value={uploadConsent}
                onChange={(e) => setUploadConsent(e.target.value as PhotoConsentStatus)}
                aria-label="Initial consent status"
                className="rounded border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="pending">Consent pending (hidden until verified)</option>
                <option value="verified">Consent verified</option>
              </select>
              <select
                value={uploadVisibility}
                onChange={(e) => setUploadVisibility(e.target.value as GalleryVisibility)}
                aria-label="Photo visibility"
                className="rounded border border-border bg-surface px-3 py-2 text-sm"
              >
                <option value="public">Public</option>
                <option value="members">Members only</option>
                <option value="organizers_only">Organizers only</option>
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={uploadCaption}
                onChange={(e) => setUploadCaption(e.target.value)}
                placeholder="Default caption (optional)"
                className="rounded border border-border bg-surface px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={uploadCredit}
                onChange={(e) => setUploadCredit(e.target.value)}
                placeholder="Photographer credit (optional)"
                className="rounded border border-border bg-surface px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={uploadConsentNotes}
                onChange={(e) => setUploadConsentNotes(e.target.value)}
                placeholder="Consent verification note"
                className="rounded border border-border bg-surface px-3 py-2 text-sm"
              />
            </div>
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={(e) => setUploadFiles(e.target.files)}
              className="block w-full text-sm text-muted"
            />
            <button
              type="submit"
              disabled={isUploading}
              className="rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-60"
            >
              {isUploading ? "Uploading..." : "Upload selected photos"}
            </button>
          </form>
        ) : null}
      </section>

      {/* SECTION 3: Photo Moderation & Consent Controls */}
      <section className="space-y-4 rounded-xl border border-border bg-surface p-6">
        <h2 className="text-lg font-semibold">
          Photos ({data.photos.length})
        </h2>
        {data.photos.length === 0 ? (
          <p className="text-sm text-muted">No photos uploaded for this event yet.</p>
        ) : (
          <div className="space-y-4">
            {data.photos.map((photo) => (
              <PhotoEditorRow
                // Key includes updated_at so server refreshes reset local form state cleanly
                key={`${photo.id}-${photo.updated_at}`}
                albums={data.albums}
                eventId={eventId}
                eventSlug={eventSlug}
                photo={photo}
                onResult={(result) => {
                  setBanner({
                    tone: result.ok ? "success" : "error",
                    text: result.message,
                  });
                  router.refresh();
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* SECTION 4: Photo Consent Withdrawal & Removal Request Queue */}
      <section className="space-y-6 rounded-xl border border-border bg-surface p-6">
        <div>
          <h2 className="text-lg font-semibold">
            Pending photo consent &amp; removal requests ({data.pendingRemovalRequests.length})
          </h2>
          <p className="mt-1 text-sm text-muted">
            Consent withdrawal requests immediately hide photos from public and member
            views pending organizer review. All pending requests are shown oldest-first.
          </p>
        </div>

        {data.pendingRemovalRequests.length === 0 ? (
          <p className="text-sm text-muted">No pending photo requests.</p>
        ) : (
          <div className="space-y-3">
            {data.pendingRemovalRequests.map((request) => (
              <RemovalRequestRow
                key={request.id}
                eventId={eventId}
                eventSlug={eventSlug}
                photo={photoById.get(request.photo_id)}
                request={request}
                onResult={(result) => {
                  setBanner({
                    tone: result.ok ? "success" : "error",
                    text: result.message,
                  });
                  router.refresh();
                }}
              />
            ))}
          </div>
        )}

        {data.resolvedRemovalRequests.length > 0 ? (
          <div className="space-y-3 border-t border-border pt-5">
            <h3 className="text-sm font-semibold text-muted">
              Recent resolved requests ({data.resolvedRemovalRequests.length})
            </h3>
            {data.resolvedRemovalRequests.map((request) => (
              <RemovalRequestRow
                key={request.id}
                eventId={eventId}
                eventSlug={eventSlug}
                photo={photoById.get(request.photo_id)}
                request={request}
                onResult={(result) => {
                  setBanner({
                    tone: result.ok ? "success" : "error",
                    text: result.message,
                  });
                  router.refresh();
                }}
              />
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}

function PhotoEditorRow({
  eventId,
  eventSlug,
  photo,
  albums,
  onResult,
}: {
  eventId: string;
  eventSlug: string;
  photo: EventGalleryPhotoRecord;
  albums: EventGalleryAlbumRecord[];
  onResult: (res: { ok: boolean; message: string }) => void;
}) {
  const [albumId, setAlbumId] = useState(photo.album_id);
  const [caption, setCaption] = useState(photo.caption);
  const [altText, setAltText] = useState(photo.alt_text);
  const [credit, setCredit] = useState(photo.photographer_credit);
  const [order, setOrder] = useState(photo.display_order);
  const [consent, setConsent] = useState<PhotoConsentStatus>(photo.consent_status);
  const [consentNotes, setConsentNotes] = useState(photo.consent_notes);
  const [visibility, setVisibility] = useState<GalleryVisibility>(photo.visibility);
  const [status, setStatus] = useState<PhotoStatus>(photo.status);
  const [removalReason, setRemovalReason] = useState(photo.removal_reason ?? "");
  const [isPending, startTransition] = useTransition();

  const needsStoragePurge =
    photo.status === "removed" && photo.storage_deleted_at === null;

  function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await updateEventGalleryPhotoAction({
        eventId,
        eventSlug,
        photoId: photo.id,
        albumId,
        storagePath: photo.storage_path,
        caption,
        altText,
        photographerCredit: credit,
        displayOrder: order,
        consentStatus: consent,
        consentNotes,
        visibility,
        status,
        removalReason: status === "removed" ? removalReason : null,
      });
      onResult(result);
    });
  }

  function handleRetryStoragePurge() {
    startTransition(async () => {
      const result = await retryPurgeGalleryPhotoStorageAction({
        eventId,
        eventSlug,
        photoId: photo.id,
        storagePath: photo.storage_path,
      });
      onResult(result);
    });
  }

  return (
    <form
      onSubmit={handleSave}
      className="grid gap-4 rounded-lg border border-border bg-background p-4 md:grid-cols-[120px_minmax(0,1fr)]"
    >
      <div>
        {photo.status !== "removed" ? (
          // eslint-disable-next-line @next/next/no-img-element -- private RLS-checked thumbnail stream
          <img
            src={`/api/events/${encodeURIComponent(eventSlug)}/gallery/${photo.id}`}
            alt={photo.alt_text}
            className="h-24 w-full rounded object-cover"
          />
        ) : (
          <div className="flex h-24 flex-col items-center justify-center rounded border border-border p-2 text-center text-xs text-muted">
            <span>Removed</span>
            {needsStoragePurge ? (
              <span className="mt-1 text-[10px] text-amber-300">
                File purge pending
              </span>
            ) : (
              <span className="mt-1 text-[10px] text-emerald-300">
                File purged
              </span>
            )}
          </div>
        )}
      </div>
      <div className="space-y-3 text-sm">
        <div className="grid gap-2 sm:grid-cols-4">
          <select
            value={albumId}
            onChange={(e) => setAlbumId(e.target.value)}
            aria-label="Album"
            className="rounded border border-border bg-surface px-2 py-1.5 text-xs"
          >
            {albums.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
          <select
            value={consent}
            onChange={(e) => setConsent(e.target.value as PhotoConsentStatus)}
            aria-label="Consent status"
            className="rounded border border-border bg-surface px-2 py-1.5 text-xs"
          >
            <option value="pending">Consent: Pending</option>
            <option value="verified">Consent: Verified</option>
            <option value="withdrawn">Consent: Withdrawn</option>
          </select>
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as GalleryVisibility)}
            aria-label="Visibility"
            className="rounded border border-border bg-surface px-2 py-1.5 text-xs"
          >
            <option value="public">Public</option>
            <option value="members">Members only</option>
            <option value="organizers_only">Organizers only</option>
          </select>
          <select
            value={status}
            disabled={photo.status === "removed"}
            onChange={(e) => setStatus(e.target.value as PhotoStatus)}
            aria-label="Lifecycle status"
            className="rounded border border-border bg-surface px-2 py-1.5 text-xs disabled:opacity-60"
          >
            {photo.status !== "removed" ? (
              <>
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </>
            ) : null}
            <option value="removed">Removed (terminal)</option>
          </select>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Caption"
            className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            required
            value={altText}
            onChange={(e) => setAltText(e.target.value)}
            placeholder="Accessible alt text"
            className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={credit}
              onChange={(e) => setCredit(e.target.value)}
              placeholder="Credit"
              className="flex-1 rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              min={0}
              value={order}
              onChange={(e) => setOrder(Number(e.target.value))}
              aria-label="Order"
              className="w-16 rounded border border-border bg-surface px-2 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={consentNotes}
            onChange={(e) => setConsentNotes(e.target.value)}
            placeholder="Consent notes"
            className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
          />
          {status === "removed" ? (
            <input
              type="text"
              value={removalReason}
              onChange={(e) => setRemovalReason(e.target.value)}
              placeholder="Reason for permanent removal"
              className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={isPending}
            className="rounded border border-border bg-surface px-3 py-1 text-xs font-medium hover:border-foreground/40 disabled:opacity-60"
          >
            {isPending ? "Saving..." : "Update photo"}
          </button>
          {needsStoragePurge ? (
            <button
              type="button"
              onClick={handleRetryStoragePurge}
              disabled={isPending}
              className="rounded border border-amber-500/50 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-60"
            >
              Retry storage purge
            </button>
          ) : null}
        </div>
      </div>
    </form>
  );
}

function RemovalRequestRow({
  eventId,
  eventSlug,
  photo,
  request,
  onResult,
}: {
  eventId: string;
  eventSlug: string;
  photo?: EventGalleryPhotoRecord;
  request: AdminEventEngagementData["pendingRemovalRequests"][number];
  onResult: (res: { ok: boolean; message: string }) => void;
}) {
  const [decision, setDecision] = useState<PhotoRemovalDecision>("approved_removed");
  const [notes, setNotes] = useState("");
  const [restoreConsent, setRestoreConsent] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleResolve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await resolveEventPhotoRemovalRequestAction({
        eventId,
        eventSlug,
        requestId: request.id,
        photoId: request.photo_id,
        storagePath: photo?.storage_path ?? null,
        decision,
        resolutionNotes: notes,
        restoreConsent: decision === "rejected" ? restoreConsent : false,
      });
      onResult(result);
    });
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-background p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-medium">{request.requester_name}</span>
          <span className="ml-2 rounded border border-border px-2 py-0.5 text-xs capitalize">
            {request.request_type.replaceAll("_", " ")}
          </span>
        </div>
        <span className="font-mono text-xs capitalize text-muted">
          {request.status.replaceAll("_", " ")}
        </span>
      </div>
      <p className="text-muted">{request.reason}</p>

      {request.status === "pending" ? (
        <form onSubmit={handleResolve} className="space-y-2 border-t border-border pt-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              value={decision}
              onChange={(e) => setDecision(e.target.value as PhotoRemovalDecision)}
              aria-label="Resolution decision"
              className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
            >
              <option value="approved_removed">Approve &amp; permanently remove photo</option>
              <option value="approved_archived">Approve &amp; archive photo</option>
              <option value="rejected">Reject request</option>
            </select>
            <input
              type="text"
              required
              minLength={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Resolution notes (logged to audit trail)..."
              className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs"
            />
          </div>
          {decision === "rejected" ? (
            <label className="flex items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={restoreConsent}
                onChange={(e) => setRestoreConsent(e.target.checked)}
              />
              <span>Re-verify consent and restore photo visibility</span>
            </label>
          ) : null}
          <button
            type="submit"
            disabled={isPending}
            className="rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-60"
          >
            {isPending ? "Saving..." : "Resolve request"}
          </button>
        </form>
      ) : request.resolution_notes ? (
        <p className="text-xs text-muted">
          Resolution: {request.resolution_notes}
        </p>
      ) : null}
    </div>
  );
}
