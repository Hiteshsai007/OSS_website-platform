import { z } from "zod";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

const visibleContributorSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string().nullable(),
  username: z.string().nullable(),
  bio: z.string().nullable(),
  profile_visibility: z.enum(["public", "members"]),
  created_at: z.string(),
});

export type VisibleContributor = z.infer<typeof visibleContributorSchema>;

export async function getVisibleContributorById(
  id: string,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<VisibleContributor | null> {
  if (!z.string().uuid().safeParse(id).success) {
    return null;
  }

  await connection();

  return runPublicSupabaseQuery({
    fallback: null,
    operation: "Contributor profile lookup",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, display_name, username, bio, profile_visibility, created_at")
        .eq("id", id)
        .eq("account_status", "active")
        .in("profile_visibility", ["public", "members"])
        .maybeSingle();

      throwSupabaseQueryError("load contributor profile", error);
      return data ? visibleContributorSchema.parse(data) : null;
    },
  });
}

export async function getVisibleContributorSummaryForMetadata(id: string): Promise<VisibleContributor | null> {
  if (!z.string().uuid().safeParse(id).success) {
    return null;
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, username, bio, profile_visibility, created_at")
    .eq("id", id)
    .eq("account_status", "active")
    .in("profile_visibility", ["public", "members"])
    .maybeSingle();

  if (error || !data) return null;
  const parsed = visibleContributorSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}
