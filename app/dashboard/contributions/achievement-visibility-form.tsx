"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import type { AchievementVisibility } from "@/lib/contributions/scoring-methodology";
import {
  updateMyAchievementVisibilityAction,
  type VisibilityActionState,
} from "./recognition-actions";

const initialState: VisibilityActionState = {};

export function AchievementVisibilityForm({
  awardId,
  currentVisibility,
}: {
  awardId: string;
  currentVisibility: AchievementVisibility;
}) {
  const [state, action, pending] = useActionState(
    updateMyAchievementVisibilityAction,
    initialState,
  );

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input name="awardId" type="hidden" value={awardId} />
      <Select
        aria-label="Achievement visibility"
        className="h-8 w-32 text-xs"
        defaultValue={currentVisibility}
        name="visibility"
      >
        <option value="public">Public</option>
        <option value="members">Members only</option>
        <option value="private">Private</option>
      </Select>
      <Button loading={pending} size="sm" type="submit" variant="outline">
        Save
      </Button>
      {state.error ? <span className="text-xs text-danger-fg">{state.error}</span> : null}
      {state.success ? <span className="text-xs text-success-fg">{state.success}</span> : null}
    </form>
  );
}
