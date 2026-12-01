"use client";

import { useActionState } from "react";
import {
  approveAnnouncementAction,
  archiveAnnouncementAction,
  publishAnnouncementAction,
  saveAnnouncementAction,
  toggleAnnouncementPinAction,
  type AnnouncementActionState,
} from "@/app/admin/announcements/actions";
import {
  announcementAudiences,
  announcementSensitivities,
  type AdminAnnouncement,
} from "@/lib/announcement-schema";

const initialState: AnnouncementActionState = {};
const inputClass = "mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm";
const textAreaClass = "mt-2 min-h-24 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm";

export function CreateAnnouncementForm() {
  return <AnnouncementForm />;
}

export function EditAnnouncementForm({ announcement }: { announcement: AdminAnnouncement }) {
  return <AnnouncementForm announcement={announcement} />;
}

function AnnouncementForm({ announcement }: { announcement?: AdminAnnouncement }) {
  const action = saveAnnouncementAction.bind(null, announcement?.announcement_id ?? null);
  const [state, formAction, pending] = useActionState(action, initialState);
  const values = state.values ?? {
    title: announcement?.title ?? "",
    summary: announcement?.summary ?? "",
    body: announcement?.body ?? "",
    audience: announcement?.audience ?? "public",
    sensitivity: announcement?.sensitivity ?? "routine",
    expires_at: toUtcDateTimeLocal(announcement?.expires_at),
  };
  const formKey = state.error ? JSON.stringify(values) : state.success ? "saved" : "initial";

  return (
    <form action={formAction} className="mt-5 grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 sm:grid-cols-2" key={formKey}>
      <label className="block text-sm font-medium sm:col-span-2">
        Title
        <input className={inputClass} defaultValue={values.title} maxLength={160} minLength={3} name="title" required />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Summary
        <input className={inputClass} defaultValue={values.summary} maxLength={400} minLength={10} name="summary" required />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Body
      <textarea className={textAreaClass} defaultValue={values.body} maxLength={8000} minLength={10} name="body" required />
      </label>
      <label className="block text-sm font-medium">
        Audience
        <select className={inputClass} defaultValue={values.audience} name="audience">
          {announcementAudiences.map((audience) => (
            <option key={audience} value={audience}>{audience}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Sensitivity
        <select className={inputClass} defaultValue={values.sensitivity} name="sensitivity">
          {announcementSensitivities.map((sensitivity) => (
            <option key={sensitivity} value={sensitivity}>{sensitivity}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Expires at (optional UTC)
        <input className={inputClass} defaultValue={values.expires_at} name="expires_at" type="datetime-local" />
      </label>
      <div className="flex items-end">
        <button
          className="h-11 rounded-md bg-[#1f6f3a] px-5 text-sm font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving..." : announcement ? "Save changes" : "Save draft"}
        </button>
      </div>
      <Feedback className="sm:col-span-2" state={state} />
    </form>
  );
}

function toUtcDateTimeLocal(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 16);
}

export function AnnouncementAdminControls({
  announcement,
  canManage,
  canApprove,
}: {
  announcement: AdminAnnouncement;
  canManage: boolean;
  canApprove: boolean;
}) {
  const publishAction = publishAnnouncementAction.bind(null, announcement.announcement_id);
  const approveAction = approveAnnouncementAction.bind(null, announcement.announcement_id);
  const archiveAction = archiveAnnouncementAction.bind(null, announcement.announcement_id);
  const pinAction = toggleAnnouncementPinAction.bind(null, announcement.announcement_id, !announcement.pinned);

  const [publishState, runPublish, publishing] = useActionState(publishAction, initialState);
  const [approveState, runApprove, approving] = useActionState(approveAction, initialState);
  const [archiveState, runArchive, archiving] = useActionState(archiveAction, initialState);
  const [pinState, runPin, pinning] = useActionState(pinAction, initialState);

  return (
    <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
      <div className="flex flex-wrap items-end gap-3">
        {canManage && announcement.status !== "archived" && (
          <form action={runPublish} className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium">
              Schedule (optional UTC)
              <input
                className="mt-1 block h-9 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
                name="scheduled_at"
                type="datetime-local"
              />
            </label>
            <button
              className="h-9 rounded-md bg-[#1f6f3a] px-3 text-xs font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
              disabled={publishing}
              type="submit"
            >
              {publishing ? "Updating..." : announcement.sensitivity === "sensitive" ? "Submit for approval" : "Publish / Schedule"}
            </button>
          </form>
        )}

        {canApprove && announcement.status === "pending_approval" && (
          <form action={runApprove}>
            <button
              className="h-9 rounded-md bg-[#1f6f3a] px-3 text-xs font-semibold text-white hover:bg-[#238636] disabled:opacity-60"
              disabled={approving}
              type="submit"
            >
              {approving ? "Approving..." : "Approve"}
            </button>
          </form>
        )}

        {canManage && announcement.status !== "archived" && (
          <form action={runPin}>
            <button
              className="h-9 rounded-md border border-[var(--border)] px-3 text-xs font-semibold hover:border-[#56d364] disabled:opacity-60"
              disabled={pinning}
              type="submit"
            >
              {pinning ? "Saving..." : announcement.pinned ? "Unpin" : "Pin"}
            </button>
          </form>
        )}

        {canManage && announcement.status !== "archived" && (
          <form action={runArchive}>
            <button
              className="h-9 rounded-md border border-[var(--border)] px-3 text-xs font-semibold hover:border-red-400 disabled:opacity-60"
              disabled={archiving}
              type="submit"
            >
              {archiving ? "Archiving..." : "Archive"}
            </button>
          </form>
        )}
      </div>

      <Feedback state={publishState} />
      <Feedback state={approveState} />
      <Feedback state={pinState} />
      <Feedback state={archiveState} />
    </div>
  );
}

function Feedback({ state, className = "" }: { state: AnnouncementActionState; className?: string }) {
  if (!state.error && !state.success) return null;
  return (
    <p
      className={`${className} text-xs ${state.error ? "text-red-400" : "text-[#56d364]"}`}
      role={state.error ? "alert" : "status"}
    >
      {state.error ?? state.success}
    </p>
  );
}
