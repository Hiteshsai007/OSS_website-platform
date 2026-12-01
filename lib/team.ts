import { z } from "zod";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";

const publicTeamMemberSchema = z.object({
  display_name: z.string().trim().min(1),
  role_key: z.string(),
  role_name: z.string(),
});

export type PublicTeamMember = z.infer<typeof publicTeamMemberSchema>;

export async function listPublicTeamMembers(options?: {
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}): Promise<PublicTeamMember[]> {
  return runPublicSupabaseQuery({
    fallback: [],
    operation: "The public team directory",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc("list_public_team_members");
      throwSupabaseQueryError("load public team profiles", error);
      return z.array(publicTeamMemberSchema).parse(data ?? []);
    },
  });
}
