"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  projectDocumentFormSchema,
  projectDocumentReviewFormSchema,
} from "@/lib/project-documentation-schema";

function value(formData: FormData, key: string): string {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

function documentationPath(projectId: string, slug?: string): string {
  const base = `/dashboard/projects/${projectId}/documentation`;
  return slug ? `${base}/${slug}` : base;
}

function showError(projectId: string, message: string, slug?: string): never {
  redirect(`${documentationPath(projectId, slug)}?error=${encodeURIComponent(message)}`);
}

function expectedError(error: { code?: string; message: string }): string | null {
  if (error.code === "42501") {
    return "Project-lead access or an authorized AAL2 reviewer account is required.";
  }
  if (error.code === "22023") {
    return error.message;
  }
  if (error.code === "23505") {
    return "A document with that URL slug already exists in this project.";
  }
  if (error.code === "23514") {
    return "Check the document details and try again.";
  }
  return null;
}

async function getProjectSlug(
  supabase: Awaited<ReturnType<typeof requireVerifiedUser>>,
  projectId: string,
): Promise<string> {
  const { data, error } = await supabase
    .from("projects")
    .select("slug")
    .eq("id", projectId)
    .maybeSingle();
  if (error) {
    throw new Error(`Unable to load project details for documentation: ${error.message}`);
  }
  if (!data) {
    throw new Error("The project could not be loaded for documentation.");
  }
  return data.slug;
}

function revalidateDocumentation(projectId: string, projectSlug: string, documentSlug?: string): void {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectSlug}`);
  revalidatePath(`/projects/${projectSlug}/documentation`);
  if (documentSlug) {
    revalidatePath(`/projects/${projectSlug}/documentation/${documentSlug}`);
    revalidatePath(`/dashboard/projects/${projectId}/documentation/${documentSlug}`);
  }
  revalidatePath(`/dashboard/projects/${projectId}/documentation`);
  revalidatePath("/dashboard/projects");
  revalidatePath("/dashboard/notifications");
}

export async function createProjectDocumentAction(
  projectId: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }
  const parsed = projectDocumentFormSchema.safeParse({
    slug: value(formData, "slug"),
    title: value(formData, "title"),
    summary: value(formData, "summary"),
    body_markdown: value(formData, "body_markdown"),
    visibility: value(formData, "visibility"),
  });
  if (!parsed.success) {
    showError(projectId, parsed.error.issues[0]?.message ?? "Check the document details.");
  }

  const supabase = await requireVerifiedUser();
  const projectSlug = await getProjectSlug(supabase, projectId);
  const { error } = await supabase.rpc("create_project_document", {
    target_project_id: projectId,
    target_slug: parsed.data.slug,
    target_title: parsed.data.title,
    target_summary: parsed.data.summary,
    target_body_markdown: parsed.data.body_markdown,
    target_visibility: parsed.data.visibility,
  });
  if (error) {
    const message = expectedError(error);
    if (message) showError(projectId, message);
    throw new Error(`Unable to create project documentation: ${error.message}`);
  }

  revalidateDocumentation(projectId, projectSlug, parsed.data.slug);
  redirect(documentationPath(projectId, parsed.data.slug));
}

export async function updateProjectDocumentAction(
  projectId: string,
  documentSlug: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }
  const documentId = value(formData, "document_id");
  if (!z.string().uuid().safeParse(documentId).success) {
    throw new Error("Invalid project document identifier.");
  }
  const parsed = projectDocumentFormSchema.safeParse({
    slug: value(formData, "slug"),
    title: value(formData, "title"),
    summary: value(formData, "summary"),
    body_markdown: value(formData, "body_markdown"),
    visibility: value(formData, "visibility"),
  });
  if (!parsed.success) {
    showError(projectId, parsed.error.issues[0]?.message ?? "Check the document details.", documentSlug);
  }

  const supabase = await requireVerifiedUser();
  const projectSlug = await getProjectSlug(supabase, projectId);
  const { error } = await supabase.rpc("update_project_document", {
    target_document_id: documentId,
    target_slug: parsed.data.slug,
    target_title: parsed.data.title,
    target_summary: parsed.data.summary,
    target_body_markdown: parsed.data.body_markdown,
    target_visibility: parsed.data.visibility,
  });
  if (error) {
    const message = expectedError(error);
    if (message) showError(projectId, message, documentSlug);
    throw new Error(`Unable to update project documentation: ${error.message}`);
  }

  revalidateDocumentation(projectId, projectSlug, documentSlug);
  revalidateDocumentation(projectId, projectSlug, parsed.data.slug);
  redirect(documentationPath(projectId, parsed.data.slug) + "?updated=1");
}

export async function submitProjectDocumentAction(
  projectId: string,
  documentSlug: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }
  const documentId = value(formData, "document_id");
  if (!z.string().uuid().safeParse(documentId).success) {
    throw new Error("Invalid project document identifier.");
  }

  const supabase = await requireVerifiedUser();
  const projectSlug = await getProjectSlug(supabase, projectId);
  const { error } = await supabase.rpc("submit_project_document_for_review", {
    target_document_id: documentId,
  });
  if (error) {
    const message = expectedError(error);
    if (message) showError(projectId, message, documentSlug);
    throw new Error(`Unable to submit project documentation for review: ${error.message}`);
  }

  revalidateDocumentation(projectId, projectSlug, documentSlug);
  redirect(`${documentationPath(projectId, documentSlug)}?submitted=1`);
}

export async function reviewProjectDocumentAction(
  projectId: string,
  documentSlug: string,
  formData: FormData,
): Promise<void> {
  if (!z.string().uuid().safeParse(projectId).success) {
    throw new Error("Invalid project identifier.");
  }
  const documentId = value(formData, "document_id");
  if (!z.string().uuid().safeParse(documentId).success) {
    throw new Error("Invalid project document identifier.");
  }
  const parsed = projectDocumentReviewFormSchema.safeParse({
    decision: value(formData, "decision"),
    review_note: value(formData, "review_note"),
  });
  if (!parsed.success) {
    showError(projectId, parsed.error.issues[0]?.message ?? "Choose a review decision.", documentSlug);
  }

  const supabase = await requireVerifiedUser();
  const projectSlug = await getProjectSlug(supabase, projectId);
  const { error } = await supabase.rpc("review_project_document", {
    target_document_id: documentId,
    target_decision: parsed.data.decision,
    target_review_note: parsed.data.review_note,
  });
  if (error) {
    const message = expectedError(error);
    if (message) showError(projectId, message, documentSlug);
    throw new Error(`Unable to review project documentation: ${error.message}`);
  }

  revalidateDocumentation(projectId, projectSlug, documentSlug);
  redirect(`${documentationPath(projectId, documentSlug)}?reviewed=${parsed.data.decision}`);
}
