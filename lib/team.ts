import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const publicTeamMemberSchema = z.object({
  display_name: z.string().trim().min(1),
  role_key: z.string(),
  role_name: z.string(),
});

export type PublicTeamMember = z.infer<typeof publicTeamMemberSchema>;

export async function listPublicTeamMembers(): Promise<PublicTeamMember[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("The public team directory requires Supabase configuration.");
  }

  const { data, error } = await supabase.rpc("list_public_team_members");
  if (error) {
    throw new Error(`Unable to load public team profiles: ${error.message}`);
  }
  return z.array(publicTeamMemberSchema).parse(data ?? []);
}
