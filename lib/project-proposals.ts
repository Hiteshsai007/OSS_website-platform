import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  projectProposalRowSchema,
  type ProjectProposal,
} from "@/lib/project-proposal-schema";

async function getClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Project proposals require NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }
  return supabase;
}

export async function listProjectProposals(
  statuses?: ProjectProposal["status"][],
): Promise<ProjectProposal[]> {
  const supabase = await getClient();
  let query = supabase
    .from("project_proposals")
    .select("*")
    .order("updated_at", { ascending: false });

  if (statuses?.length) {
    query = query.in("status", statuses);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Unable to load project proposals: ${error.message}`);
  }

  return z.array(projectProposalRowSchema).parse(data ?? []);
}

export async function getProjectProposalById(id: string): Promise<ProjectProposal | null> {
  const supabase = await getClient();
  const { data, error } = await supabase
    .from("project_proposals")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load project proposal: ${error.message}`);
  }

  return data ? projectProposalRowSchema.parse(data) : null;
}
