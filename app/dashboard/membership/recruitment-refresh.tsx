"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

// Realtime only signals that data changed; the server re-fetches the
// authenticated applicant's private status. Polling provides a fallback.
export function RecruitmentRefresh({ userId }: { userId: string }) {
  const router = useRouter();
  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") router.refresh();
    }
    const supabase = createSupabaseBrowserClient();
    const channel = supabase?.channel(`recruitment-progress:${userId}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "recruitment_progress_signals", filter: `user_id=eq.${userId}`,
      }, refreshWhenVisible)
      .subscribe();
    const timer = window.setInterval(refreshWhenVisible, 15_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, [router, userId]);
  return null;
}
