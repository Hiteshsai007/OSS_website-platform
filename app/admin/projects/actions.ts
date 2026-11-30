"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireProjectManager } from "@/lib/auth/require-project-manager";
import { projectStatuses } from "@/lib/projects";

const optionalHttpsUrl = z
  .union([
    z.literal(""),
    z.string().url().refine((value) => value.startsWith("https://"), "Use an https:// URL."),
  ])
  .transform((value) => (value === "" ? null : value));

const projectFormSchema = z.object({
  slug: z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens."),
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(300),
  description: z.string().trim().max(8000),
  category: z.string().trim().min(1).max(40).regex(/^[a-z0-9][a-z0-9_-]*$/, "Use a lowercase category slug."),
  technologies: z.array(z.string().trim().min(1).max(40)).max(20, "Add no more than 20 technologies."),
  status: z.enum(projectStatuses),
  visibility: z.enum(["public", "registered", "members"]),
  repository_url: optionalHttpsUrl,
  cover_image_url: optionalHttpsUrl,
  docs_url: optionalHttpsUrl,
  featured: z.boolean(),
  display_order: z.number().int().min(0).max(10000),
}).superRefine((project, context) => {
  const normalizedTechnologies = project.technologies.map((technology) => technology.toLowerCase());
  if (new Set(normalizedTechnologies).size !== normalizedTechnologies.length) {
    context.addIssue({
      code: "custom",
      message: "Each technology can only be listed once.",
      path: ["technologies"],
    });
  }
});

export type ProjectActionState = {
  error?: string;
};

function formValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function readProjectForm(formData: FormData) {
  return projectFormSchema.safeParse({
    slug: formValue(formData, "slug"),
    title: formValue(formData, "title"),
    summary: formValue(formData, "summary"),
    description: formValue(formData, "description"),
    category: formValue(formData, "category"),
    technologies: formValue(formData, "technologies")
      .split(",")
      .map((technology) => technology.trim())
      .filter(Boolean),
    status: formValue(formData, "status"),
    visibility: formValue(formData, "visibility"),
    repository_url: formValue(formData, "repository_url"),
    cover_image_url: formValue(formData, "cover_image_url"),
    docs_url: formValue(formData, "docs_url"),
    featured: formData.get("featured") === "on",
    display_order: Number(formValue(formData, "display_order")),
  });
}

function expectedDatabaseError(error: { code: string; message: string }): ProjectActionState | null {
  if (error.code === "23505") {
    return { error: "That project slug is already in use." };
  }
  if (error.code === "23514") {
    return { error: "Some project details do not meet the catalog rules." };
  }
  if (error.code === "42501") {
    return { error: "The database rejected this project change. Verify your project-management access." };
  }
  return null;
}

export async function createProjectAction(
  _previousState: ProjectActionState,
  formData: FormData,
): Promise<ProjectActionState> {
  const parsed = readProjectForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the project details and try again." };
  }

  const supabase = await requireProjectManager();
  const { data, error } = await supabase
    .from("projects")
    .insert({ ...parsed.data, source: "approved_external" })
    .select("id")
    .single();

  if (error) {
    const expectedError = expectedDatabaseError(error);
    if (expectedError) return expectedError;
    throw new Error(`Unable to create project: ${error.message}`);
  }

  revalidatePath("/projects");
  revalidatePath("/admin/projects");
  redirect(`/admin/projects/${data.id}?saved=created`);
}

export async function updateProjectAction(
  projectId: string,
  _previousState: ProjectActionState,
  formData: FormData,
): Promise<ProjectActionState> {
  if (!z.string().uuid().safeParse(projectId).success) {
    return { error: "Invalid project identifier." };
  }

  const parsed = readProjectForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the project details and try again." };
  }

  const supabase = await requireProjectManager();
  const { data, error } = await supabase
    .from("projects")
    .update(parsed.data)
    .eq("id", projectId)
    .select("id")
    .maybeSingle();

  if (error) {
    const expectedError = expectedDatabaseError(error);
    if (expectedError) return expectedError;
    throw new Error(`Unable to update project: ${error.message}`);
  }
  if (!data) {
    return { error: "Project was not found or is no longer available for editing." };
  }

  revalidatePath("/projects");
  revalidatePath("/admin/projects");
  revalidatePath(`/projects/${parsed.data.slug}`);
  redirect(`/admin/projects/${data.id}?saved=updated`);
}
