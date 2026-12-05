"use client";

import { useState, useTransition } from "react";
import type {
  EventGalleryAlbumRecord,
  PublicEventGalleryPhotoRecord,
} from "@/lib/events/feedback-gallery";
import type { PhotoRemovalRequestType } from "@/lib/events/feedback-gallery-schema";
import { requestEventPhotoRemovalAction } from "./engagement-actions";

interface EventGalleryProps {
  slug: string;
  albums: Array<EventGalleryAlbumRecord & { photos: PublicEventGalleryPhotoRecord[] }>;
  isAuthenticated: boolean;
  pendingRemovalRequests: Record<string, PhotoRemovalRequestType>;
}

export function EventGallery({
  slug,
  albums,
  isAuthenticated,
  pendingRemovalRequests: initialPendingRequests,
}: EventGalleryProps) {
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [requestType, setRequestType] =
    useState<PhotoRemovalRequestType>("consent_withdrawn");
  const [reason, setReason] = useState("");
  const [pendingRequests, setPendingRequests] = useState<
    Record<string, PhotoRemovalRequestType>
  >(() => ({ ...initialPendingRequests }));
  const [hiddenPhotoIds, setHiddenPhotoIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [feedback, setFeedback] = useState<{
    photoId: string;
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  if (albums.length === 0) {
    return (
      <p className="text-sm text-zinc-400">
        No consent-verified gallery photos are published for this event yet.
      </p>
    );
  }

  function handleRequestSubmit(
    event: React.FormEvent<HTMLFormElement>,
    photoId: string,
    effectiveType: PhotoRemovalRequestType,
  ) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await requestEventPhotoRemovalAction(slug, {
        photoId,
        requestType: effectiveType,
        reason,
      });

      if (result.ok) {
        setPendingRequests((prev) => ({ ...prev, [photoId]: effectiveType }));
        if (effectiveType === "consent_withdrawn") {
          setHiddenPhotoIds((prev) => new Set(prev).add(photoId));
        }
        setActivePhotoId(null);
        setReason("");
        setFeedback({ photoId, tone: "success", text: result.message });
      } else {
        setFeedback({ photoId, tone: "error", text: result.message });
      }
    });
  }

  return (
    <div className="space-y-8">
      {feedback?.tone === "success" ? (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          {feedback.text}
        </div>
      ) : null}

      {albums.map((album) => {
        const visiblePhotos = album.photos.filter(
          (photo) => !hiddenPhotoIds.has(photo.id),
        );
        if (visiblePhotos.length === 0) return null;

        return (
          <div key={album.id} className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-lg font-semibold text-zinc-100">
                  {album.title}
                </h3>
                {album.description ? (
                  <p className="mt-1 text-sm text-zinc-400">{album.description}</p>
                ) : null}
              </div>
              <span className="rounded-full border border-zinc-700 px-2.5 py-0.5 text-xs text-zinc-300">
                {album.visibility === "members" ? "Members only" : "Public album"}
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visiblePhotos.map((photo) => {
                const isRequestOpen = activePhotoId === photo.id;
                const existingPendingType = pendingRequests[photo.id];
                const canEscalateToConsentWithdrawal =
                  existingPendingType !== undefined &&
                  existingPendingType !== "consent_withdrawn";
                const effectiveRequestType: PhotoRemovalRequestType =
                  canEscalateToConsentWithdrawal
                    ? "consent_withdrawn"
                    : requestType;

                return (
                  <figure
                    key={photo.id}
                    className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/70"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- served from private RLS-checked API stream */}
                    <img
                      src={`/api/events/${encodeURIComponent(slug)}/gallery/${photo.id}`}
                      alt={photo.alt_text}
                      loading="lazy"
                      className="aspect-[4/3] w-full bg-zinc-900 object-cover"
                    />
                    <figcaption className="flex flex-1 flex-col justify-between gap-3 p-3.5 text-sm">
                      <div className="space-y-1">
                        {photo.caption ? (
                          <p className="text-zinc-200">{photo.caption}</p>
                        ) : (
                          <p className="text-zinc-400">{photo.alt_text}</p>
                        )}
                        {photo.photographer_credit ? (
                          <p className="text-xs text-zinc-400">
                            Photo: {photo.photographer_credit}
                          </p>
                        ) : null}
                      </div>

                      {isAuthenticated ? (
                        <div className="border-t border-zinc-800 pt-2.5">
                          {existingPendingType === "consent_withdrawn" ? (
                            <p className="text-xs text-amber-300">
                              Consent withdrawal pending organizer review.
                            </p>
                          ) : !isRequestOpen ? (
                            <div className="space-y-1.5">
                              {canEscalateToConsentWithdrawal ? (
                                <p className="text-xs text-amber-300">
                                  Archive/removal request pending organizer review.
                                </p>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => {
                                  setActivePhotoId(photo.id);
                                  setRequestType("consent_withdrawn");
                                  setReason("");
                                  setFeedback(null);
                                }}
                                className="text-xs font-medium text-zinc-400 underline underline-offset-4 hover:text-zinc-200"
                              >
                                {canEscalateToConsentWithdrawal
                                  ? "Withdraw photo consent immediately"
                                  : "Withdraw consent / request removal"}
                              </button>
                            </div>
                          ) : (
                            <form
                              onSubmit={(e) =>
                                handleRequestSubmit(e, photo.id, effectiveRequestType)
                              }
                              className="space-y-2.5"
                            >
                              {canEscalateToConsentWithdrawal ? (
                                <p className="text-xs font-medium text-rose-300">
                                  Escalate pending request to immediate consent withdrawal
                                </p>
                              ) : (
                                <select
                                  aria-label="Photo request type"
                                  value={requestType}
                                  onChange={(e) =>
                                    setRequestType(
                                      e.target.value as PhotoRemovalRequestType,
                                    )
                                  }
                                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100"
                                >
                                  <option value="consent_withdrawn">
                                    Withdraw photo consent (immediate hide)
                                  </option>
                                  <option value="removal_request">
                                    Request permanent removal
                                  </option>
                                  <option value="archive_request">
                                    Request archive from public view
                                  </option>
                                </select>
                              )}
                              <textarea
                                rows={2}
                                required
                                minLength={5}
                                maxLength={1000}
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder="Briefly explain why this photo should be hidden or removed..."
                                className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100"
                              />
                              {feedback?.photoId === photo.id &&
                              feedback.tone === "error" ? (
                                <p role="alert" className="text-xs text-rose-400">
                                  {feedback.text}
                                </p>
                              ) : null}
                              <div className="flex items-center gap-2">
                                <button
                                  type="submit"
                                  disabled={isPending}
                                  className="rounded bg-rose-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-rose-400 disabled:opacity-60"
                                >
                                  {isPending ? "Submitting..." : "Submit request"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActivePhotoId(null)}
                                  className="text-xs text-zinc-400 hover:text-zinc-200"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      ) : null}
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
