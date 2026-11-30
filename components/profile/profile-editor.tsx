"use client";

import { useActionState } from "react";
import { updateProfileAction, type ProfileActionState } from "@/app/dashboard/profile/actions";
import { profileVisibilityOptions, type Profile } from "@/lib/profile-schema";

const initialState: ProfileActionState = {};

const visibilityLabels: Record<(typeof profileVisibilityOptions)[number], string> = {
  public: "Public",
  members: "Club members",
  private: "Private",
};

export function ProfileEditor({ profile }: { profile: Profile }) {
  const [state, formAction, pending] = useActionState(updateProfileAction, initialState);

  return (
    <form action={formAction} className="mt-8 space-y-5">
      <section className="grid gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-2 sm:p-6">
        <label className="block">
          <span className="text-sm font-medium">Name</span>
          <input
            autoComplete="name"
            className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
            maxLength={100}
            name="display_name"
            required
            defaultValue={profile.display_name ?? ""}
          />
        </label>

        <label className="block">
          <span className="text-sm font-medium">Profile visibility</span>
          <select
            className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
            defaultValue={profile.profile_visibility}
            name="profile_visibility"
          >
            {profileVisibilityOptions.map((option) => (
              <option key={option} value={option}>{visibilityLabels[option]}</option>
            ))}
          </select>
        </label>

        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Bio</span>
          <textarea
            className="mt-2 min-h-28 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={profile.bio ?? ""}
            maxLength={1500}
            name="bio"
          />
        </label>

        <label className="block">
          <span className="text-sm font-medium">LinkedIn profile</span>
          <input
            autoComplete="url"
            className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
            defaultValue={profile.linkedin_url ?? ""}
            maxLength={2048}
            name="linkedin_url"
            placeholder="https://www.linkedin.com/in/..."
            type="url"
          />
        </label>

        <label className="block">
          <span className="text-sm font-medium">Portfolio</span>
          <input
            autoComplete="url"
            className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
            defaultValue={profile.portfolio_url ?? ""}
            maxLength={2048}
            name="portfolio_url"
            placeholder="https://example.com"
            type="url"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="text-sm font-medium">Skills</span>
          <textarea
            className="mt-2 min-h-28 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
            defaultValue={profile.skills.join("\n")}
            name="skills"
          />
          <span className="mt-1.5 block text-xs text-[var(--muted)]">One skill per line, up to 30 skills.</span>
        </label>
      </section>

      <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-4 text-sm">
        <input
          className="mt-0.5 size-4 accent-[#2da44e]"
          defaultChecked={profile.leaderboard_visible}
          name="leaderboard_visible"
          type="checkbox"
        />
        <span>
          <span className="block font-medium">Show my contributions on the public leaderboard</span>
          <span className="mt-1 block leading-5 text-[var(--muted)]">
            You can opt out without removing your private contribution history.
          </span>
        </span>
      </label>

      <p className="text-xs leading-5 text-[var(--muted)]">
        Your account email and attendance information are not part of this public profile.
      </p>

      {state.error && <p className="text-sm text-red-400" role="alert">{state.error}</p>}
      {state.success && <p className="text-sm text-[#56d364]" role="status">{state.success}</p>}

      <button
        className="rounded-md bg-[#1f6f3a] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:cursor-not-allowed disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Saving..." : "Save profile"}
      </button>
    </form>
  );
}
