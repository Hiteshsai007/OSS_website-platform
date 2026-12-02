"use client";

import { useActionState } from "react";
import { updateProfileAction, type ProfileActionState } from "@/app/dashboard/profile/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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

  return (
    <form action={formAction} className="mt-8 space-y-5">
      <Card className="grid gap-5 sm:grid-cols-2">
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
            className="min-h-28"
            defaultValue={profile.bio ?? ""}
            id="profile-bio"
            maxLength={1500}
            name="bio"
          />
        </Field>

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
            className="min-h-28"
            defaultValue={profile.skills.join("\n")}
            id="profile-skills"
            name="skills"
          />
        </Field>
      </Card>

      <div className="rounded-xl border border-border bg-surface p-4">
        <Checkbox
          defaultChecked={profile.leaderboard_visible}
          hint="You can opt out without removing your private contribution history."
          label="Show my contributions on the public leaderboard"
          name="leaderboard_visible"
        />
      </div>

      <p className="text-xs leading-5 text-muted">
        Your account email and attendance information are not part of this public profile.
      </p>

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}

      <Button loading={pending} type="submit" variant="primary">
        {pending ? "Saving..." : "Save profile"}
      </Button>
    </form>
  );
}
