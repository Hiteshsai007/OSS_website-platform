"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnnouncementManager } from "@/lib/auth/require-announcement-manager";
import { announcementInputSchema } from "@/lib/announcement-schema";

export type AnnouncementActionState = {
  error?: string;
  success?: string;
  values?: {
    title: string;
    summary: string;
    body: string;
    audience: string;
    sensitivity: string;
    expires_at: string;
  };
};

const uuidSchema = z.string().uuid();

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function submittedValues(formData: FormData) {
  return {
    title: formString(formData, "title"),
    summary: formString(formData, "summary"),
    body: formString(formData, "body"),
    audience: formString(formData, "audience"),
    sensitivity: formString(formData, "sensitivity"),
    expires_at: formString(formData, "expires_at"),
  };
}

function parseUtcDateTime(value: string): { ok: true; iso: string | null } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, iso: null };

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return { ok: false, error: "Enter a valid UTC date and time." };
  }
  const parsed = new Date(`${trimmed}:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 16) !== trimmed) {
    return { ok: false, error: "Enter a valid UTC date and time." };
  }
  return { ok: true, iso: parsed.toISOString() };
}

function expectedRpcError(error: { code?: string; message: string }): string | null {
  if (error.code === "42501" || error.code === "22023") {
    return error.message;
  }
  return null;
}

function revalidateAnnouncementPaths() {
  revalidatePath("/admin/announcements");
  revalidatePath("/announcements");
  revalidatePath("/");
}

export async function saveAnnouncementAction(
  announcementId: string | null,
  _previousState: AnnouncementActionState,
  formData: FormData,
): Promise<AnnouncementActionState> {
  const values = submittedValues(formData);
  if (announcementId !== null && !uuidSchema.safeParse(announcementId).success) {
    return { error: "Invalid announcement identifier.", values };
  }

  const parsed = announcementInputSchema.safeParse({
    title: formString(formData, "title"),
    summary: formString(formData, "summary"),
    body: formString(formData, "body"),
    audience: formString(formData, "audience"),
    sensitivity: formString(formData, "sensitivity"),
    expires_at: formString(formData, "expires_at"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the announcement details.", values };
  }

  const expiresResult = parseUtcDateTime(parsed.data.expires_at ?? "");
  if (!expiresResult.ok) {
    return { error: expiresResult.error, values };
  }

  const { supabase, canManage } = await requireAnnouncementManager();
  if (!canManage) {
    return { error: "Announcement management permission is required.", values };
  }

  const { error } = await supabase.rpc("save_announcement", {
    target_announcement_id: announcementId,
    target_title: parsed.data.title,
    target_summary: parsed.data.summary,
    target_body: parsed.data.body,
    target_audience: parsed.data.audience,
    target_sensitivity: parsed.data.sensitivity,
    target_expires_at: expiresResult.iso,
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message, values };
    throw new Error(`Unable to save announcement: ${error.message}`);
  }

  revalidateAnnouncementPaths();
  return { success: announcementId ? "Announcement updated." : "Announcement draft saved." };
}

export async function publishAnnouncementAction(
  announcementId: string,
  _previousState: AnnouncementActionState,
  formData: FormData,
): Promise<AnnouncementActionState> {
  if (!uuidSchema.safeParse(announcementId).success) {
    return { error: "Invalid announcement identifier." };
  }

  const scheduleResult = parseUtcDateTime(formString(formData, "scheduled_at"));
  if (!scheduleResult.ok) {
    return { error: scheduleResult.error };
  }

  const { supabase, canManage } = await requireAnnouncementManager();
  if (!canManage) {
    return { error: "Announcement management permission is required." };
  }

  const { data, error } = await supabase.rpc("publish_announcement", {
    target_announcement_id: announcementId,
    target_scheduled_at: scheduleResult.iso,
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message };
    throw new Error(`Unable to publish announcement: ${error.message}`);
  }

  revalidateAnnouncementPaths();
  if (data === "pending_approval") {
    return { success: "Submitted for presidential approval." };
  }
  if (data === "scheduled") {
    return { success: "Announcement scheduled." };
  }
  return { success: "Announcement published." };
}

export async function approveAnnouncementAction(
  announcementId: string,
  _previousState: AnnouncementActionState,
  _formData: FormData,
): Promise<AnnouncementActionState> {
  void _previousState;
  void _formData;

  if (!uuidSchema.safeParse(announcementId).success) {
    return { error: "Invalid announcement identifier." };
  }

  const { supabase, canApprove } = await requireAnnouncementManager();
  if (!canApprove) {
    return { error: "Announcement approval permission is required." };
  }

  const { data, error } = await supabase.rpc("approve_announcement", {
    target_announcement_id: announcementId,
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message };
    throw new Error(`Unable to approve announcement: ${error.message}`);
  }

  revalidateAnnouncementPaths();
  return { success: data === "scheduled" ? "Sensitive announcement approved and scheduled." : "Sensitive announcement approved and published." };
}

export async function archiveAnnouncementAction(
  announcementId: string,
  _previousState: AnnouncementActionState,
  _formData: FormData,
): Promise<AnnouncementActionState> {
  void _previousState;
  void _formData;

  if (!uuidSchema.safeParse(announcementId).success) {
    return { error: "Invalid announcement identifier." };
  }

  const { supabase, canManage } = await requireAnnouncementManager();
  if (!canManage) {
    return { error: "Announcement management permission is required." };
  }

  const { error } = await supabase.rpc("archive_announcement", {
    target_announcement_id: announcementId,
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message };
    throw new Error(`Unable to archive announcement: ${error.message}`);
  }

  revalidateAnnouncementPaths();
  return { success: "Announcement archived." };
}

export async function toggleAnnouncementPinAction(
  announcementId: string,
  nextPinned: boolean,
  _previousState: AnnouncementActionState,
  _formData: FormData,
): Promise<AnnouncementActionState> {
  void _previousState;
  void _formData;

  if (!uuidSchema.safeParse(announcementId).success) {
    return { error: "Invalid announcement identifier." };
  }

  const { supabase, canManage } = await requireAnnouncementManager();
  if (!canManage) {
    return { error: "Announcement management permission is required." };
  }

  const { error } = await supabase.rpc("toggle_announcement_pin", {
    target_announcement_id: announcementId,
    target_pinned: nextPinned,
  });
  if (error) {
    const message = expectedRpcError(error);
    if (message) return { error: message };
    throw new Error(`Unable to update pin status: ${error.message}`);
  }

  revalidateAnnouncementPaths();
  return { success: nextPinned ? "Announcement pinned." : "Announcement unpinned." };
}
