import { z } from "zod";
import { getProjectById, getProjectBySlug, type Project } from "@/lib/projects";
import {
  projectDocumentRevisionRowSchema,
  projectDocumentReviewRowSchema,
  projectDocumentRowSchema,
  type ProjectDocument,
  type ProjectDocumentRevision,
} from "@/lib/project-documentation-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const documentColumns = [
  "id",
  "project_id",
  "slug",
  "title",
  "summary",
  "body_markdown",
  "visibility",
  "status",
  "created_by",
  "updated_by",
  "reviewed_by",
  "published_at",
  "created_at",
  "updated_at",
].join(",");

const revisionColumns = [
  "id",
  "document_id",
  "revision_number",
  "actor_id",
  "action",
  "slug",
  "title",
  "summary",
  "body_markdown",
  "visibility",
  "status",
  "changed_at",
].join(",");

const reviewColumns = [
  "id",
  "document_id",
  "reviewer_id",
  "decision",
  "review_note",
  "created_at",
].join(",");

export type ProjectDocumentationWorkspace = {
  project: Project;
  documents: ProjectDocument[];
  reviewNotes: Record<string, string>;
  canManage: boolean;
  canReview: boolean;
};

function throwQueryError(operation: string, error: { message: string } | null): void {
  if (error) {
    throw new Error(`Unable to ${operation}: ${error.message}`);
  }
}

async function getSupabaseClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Project documentation requires Supabase configuration.");
  }
  return supabase;
}

export async function getProjectDocumentationWorkspace(
  projectId: string,
): Promise<ProjectDocumentationWorkspace | null> {
  const project = await getProjectById(projectId);
  if (!project) {
    return null;
  }

  const supabase = await getSupabaseClient();
  const [
    { data: canManage, error: manageError },
    { data: canReview, error: reviewError },
    { data: documentRows, error: documentsError },
  ] = await Promise.all([
    supabase.rpc("can_manage_project_tasks", { target_project_id: projectId }),
    supabase.rpc("has_permission", { required_permission: "projects.manage" }),
    supabase
      .from("project_documents")
      .select(documentColumns)
      .eq("project_id", projectId)
      .order("updated_at", { ascending: false })
      .order("title", { ascending: true }),
  ]);
  throwQueryError("check project documentation permissions", manageError);
  throwQueryError("check documentation review permissions", reviewError);
  throwQueryError("load project documentation", documentsError);

  const documents = z.array(projectDocumentRowSchema).parse(documentRows ?? []);
  const reviewNotes: Record<string, string> = {};
  if ((canManage === true || canReview === true) && documents.length > 0) {
    const { data: reviewRows, error: reviewsError } = await supabase
      .from("project_document_reviews")
      .select(reviewColumns)
      .in("document_id", documents.map((document) => document.id))
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(0, 999);
    throwQueryError("load project document review notes", reviewsError);
    const seenDocuments = new Set<string>();
    for (const review of z.array(projectDocumentReviewRowSchema).parse(reviewRows ?? [])) {
      if (seenDocuments.has(review.document_id)) continue;
      seenDocuments.add(review.document_id);
      if (review.decision === "request_changes" && review.review_note) {
        reviewNotes[review.document_id] = review.review_note;
      }
    }
  }

  return {
    project,
    documents,
    reviewNotes,
    canManage: canManage === true,
    canReview: canReview === true,
  };
}

export async function getProjectDocumentationBySlug(
  projectSlug: string,
  documentSlug: string,
): Promise<{ project: Project; document: ProjectDocument } | null> {
  const project = await getProjectBySlug(projectSlug);
  if (!project) {
    return null;
  }

  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from("project_documents")
    .select(documentColumns)
    .eq("project_id", project.id)
    .eq("slug", documentSlug)
    .eq("status", "published")
    .maybeSingle();
  throwQueryError("load project document", error);

  return data
    ? { project, document: projectDocumentRowSchema.parse(data) }
    : null;
}

export async function listPublishedProjectDocuments(project: Project): Promise<ProjectDocument[]> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from("project_documents")
    .select(documentColumns)
    .eq("project_id", project.id)
    .eq("status", "published")
    .order("title", { ascending: true });
  throwQueryError("load published project documents", error);
  return z.array(projectDocumentRowSchema).parse(data ?? []);
}

export async function getProjectDocumentWorkspace(
  projectId: string,
  documentSlug: string,
): Promise<{
  workspace: ProjectDocumentationWorkspace;
  document: ProjectDocument;
  revisions: ProjectDocumentRevision[];
} | null> {
  const workspace = await getProjectDocumentationWorkspace(projectId);
  if (!workspace) {
    return null;
  }

  const supabase = await getSupabaseClient();
  const { data: documentRow, error: documentError } = await supabase
    .from("project_documents")
    .select(documentColumns)
    .eq("project_id", projectId)
    .eq("slug", documentSlug)
    .maybeSingle();
  throwQueryError("load project document", documentError);

  if (!documentRow) {
    return null;
  }

  const document = projectDocumentRowSchema.parse(documentRow);
  let revisions: ProjectDocumentRevision[] = [];
  if (workspace.canManage) {
    const { data, error } = await supabase
      .from("project_document_revisions")
      .select(revisionColumns)
      .eq("document_id", document.id)
      .order("revision_number", { ascending: false })
      .range(0, 99);
    throwQueryError("load project document revisions", error);
    revisions = z.array(projectDocumentRevisionRowSchema).parse(data ?? []);
  }

  return {
    workspace,
    document,
    revisions,
  };
}
