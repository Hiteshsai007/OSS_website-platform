"use client";

import { useActionState, useEffect } from "react";
import { updateProfileAction, type ProfileActionState } from "@/app/dashboard/profile/actions";
import { notifyAuthSessionChanged } from "@/components/auth/auth-session-provider";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { profileVisibilityOptions, type Profile } from "@/lib/profile-schema";

const initialState: ProfileActionState = {};

const visibilityLabels: Record<(typeof profileVisibilityOptions)[number], string> = {
  public: "Public",
  members: "Club members",
  private: "Private",
};

export function ProfileEditor({ profile }: { profile: Profile }) {
  const [state, formAction, pending] = useActionState(updateProfileAction, initialState);

  useEffect(() => {
    if (state.success) {
      notifyAuthSessionChanged("refresh");
    }
  }, [state]);

  return (
    <form action={formAction} className="space-y-5">
      <fieldset className="overflow-hidden rounded border border-border bg-surface">
        <legend className="sr-only">Identity &amp; visibility</legend>
        <div className="border-b border-border bg-surface-elevated px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Identity &amp; visibility
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          <Field htmlFor="profile-display-name" label="Name" required>
            <Input
              autoComplete="name"
              defaultValue={profile.display_name ?? ""}
              id="profile-display-name"
              maxLength={100}
              name="display_name"
              required
            />
          </Field>

          <Field
            hint="Optional public portfolio URL: /contributors/your-handle (3-30 letters, numbers, hyphens, or underscores)."
            htmlFor="profile-username"
            label="Public handle"
          >
            <Input
              autoComplete="username"
              defaultValue={profile.username ?? ""}
              id="profile-username"
              maxLength={30}
              name="username"
              placeholder="ada_lovelace"
            />
          </Field>

          <Field htmlFor="profile-visibility" label="Profile visibility">
            <Select
              defaultValue={profile.profile_visibility}
              id="profile-visibility"
              name="profile_visibility"
            >
              {profileVisibilityOptions.map((option) => (
                <option key={option} value={option}>
                  {visibilityLabels[option]}
                </option>
              ))}
            </Select>
          </Field>

          <Field className="sm:col-span-2" htmlFor="profile-bio" label="Bio">
            <Textarea
              className="min-h-24"
              defaultValue={profile.bio ?? ""}
              id="profile-bio"
              maxLength={1500}
              name="bio"
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="overflow-hidden rounded border border-border bg-surface">
        <legend className="sr-only">Developer links &amp; skills</legend>
        <div className="border-b border-border bg-surface-elevated px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Developer links &amp; skills
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          <Field htmlFor="profile-linkedin" label="LinkedIn profile">
            <Input
              autoComplete="url"
              defaultValue={profile.linkedin_url ?? ""}
              id="profile-linkedin"
              maxLength={2048}
              name="linkedin_url"
              placeholder="https://www.linkedin.com/in/..."
              type="url"
            />
          </Field>

          <Field htmlFor="profile-portfolio" label="Portfolio">
            <Input
              autoComplete="url"
              defaultValue={profile.portfolio_url ?? ""}
              id="profile-portfolio"
              maxLength={2048}
              name="portfolio_url"
              placeholder="https://example.com"
              type="url"
            />
          </Field>

          <Field
            className="sm:col-span-2"
            hint="One skill per line, up to 30 skills."
            htmlFor="profile-skills"
            label="Skills"
          >
            <Textarea
              className="min-h-24 font-mono text-xs"
              defaultValue={profile.skills.join("\n")}
              id="profile-skills"
              name="skills"
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="overflow-hidden rounded border border-border bg-surface">
        <legend className="sr-only">Directory &amp; leaderboard</legend>
        <div className="border-b border-border bg-surface-elevated px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-muted">
          Directory &amp; leaderboard
        </div>
        <div className="p-4">
          <Checkbox
            defaultChecked={profile.leaderboard_visible}
            hint="You can opt out without removing your private contribution history."
            label="Show my contributions on the public leaderboard"
            name="leaderboard_visible"
          />
        </div>
      </fieldset>

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-border bg-surface px-4 py-3">
        <p className="text-xs text-muted">
          Account email and attendance logs are private and omitted from public profiles.
        </p>
        <Button loading={pending} size="sm" type="submit" variant="primary">
          {pending ? "Saving..." : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
