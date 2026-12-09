import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseUrl, normalizeEnvValue } from "@/lib/env";

export function createSupabaseSecretClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const secretKey = normalizeEnvValue(process.env.SUPABASE_SECRET_KEY);

  if (!url || !secretKey) {
    return null;
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
