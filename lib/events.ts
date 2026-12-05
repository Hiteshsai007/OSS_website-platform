import { z } from "zod";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";
import { eventColumns, eventRowSchema } from "@/lib/event-schema";

async function getSupabaseClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Event discovery requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }
  return supabase;
}

export async function listPublishedEvents(options?: {
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}) {
  await connection();
  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Event discovery",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase
        .from("events")
        .select(eventColumns)
        .eq("status", "published")
        .gte("ends_at", new Date().toISOString())
        .order("starts_at", { ascending: true });

      throwSupabaseQueryError("load events", error);
      return z.array(eventRowSchema).parse(data ?? []);
    },
  });
}

export async function listPastEvents(options?: {
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}) {
  await connection();
  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Past event discovery",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase
        .from("events")
        .select(eventColumns)
        .in("status", ["published", "completed"])
        .lt("ends_at", new Date().toISOString())
        .order("starts_at", { ascending: false })
        .limit(12);

      throwSupabaseQueryError("load past events", error);
      return z.array(eventRowSchema).parse(data ?? []);
    },
  });
}

export async function getEventBySlug(slug: string) {
  await connection();
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select(eventColumns)
    .eq("slug", slug)
    .in("status", ["published", "completed"])
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load event details: ${error.message}`);
  }

  if (!data) {
    return null;
  }

  const event = eventRowSchema.parse(data);
  const now = Date.now();
  const eventHasNotStarted = Date.parse(event.starts_at) > now;
  return {
    event,
    eventHasNotStarted,
    registrationOpen: event.status === "published"
      && eventHasNotStarted
      && Date.parse(event.registration_opens_at) <= now
      && (!event.registration_closes_at || Date.parse(event.registration_closes_at) > now),
  };
}

export async function getManagedEventById(id: string) {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select(eventColumns)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load managed event: ${error.message}`);
  }

  return data ? eventRowSchema.parse(data) : null;
}
