"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformSettingsManager } from "@/lib/auth/require-platform-settings-manager";
import {
  updatePlatformSettingBaseSchema,
  validatePlatformSettingPayload,
  type PlatformSettingKey,
} from "@/lib/validation/platform-settings";

export interface PlatformSettingActionState {
  status: "idle" | "success" | "error";
  message: string | null;
  settingKey?: PlatformSettingKey;
  newVersion?: number;
}

function readFormText(formData: FormData, name: string): string {
  const val = formData.get(name);
  return typeof val === "string" ? val : "";
}

function readFormBool(formData: FormData, name: string): boolean {
  return formData.get(name) === "true" || formData.get(name) === "on";
}

function extractPayloadForKey(key: PlatformSettingKey, formData: FormData): unknown {
  switch (key) {
    case "community.edit_window_policy":
      return {
        default_minutes: readFormText(formData, "default_minutes"),
        apply_as_cap: readFormBool(formData, "apply_as_cap"),
      };
    case "scoring.weights":
    case "scoring.daily_caps":
      return {
        merged_pr: readFormText(formData, "merged_pr"),
        pr_review: readFormText(formData, "pr_review"),
        approved_contribution_request: readFormText(formData, "approved_contribution_request"),
        completed_project_task: readFormText(formData, "completed_project_task"),
        event_attendance: readFormText(formData, "event_attendance"),
        event_certificate: readFormText(formData, "event_certificate"),
      };
    case "security.adaptive_captcha":
      return {
        mode: readFormText(formData, "mode"),
        failure_threshold: readFormText(formData, "failure_threshold"),
        window_minutes: readFormText(formData, "window_minutes"),
      };
    case "operations.public_registration":
      return {
        enabled: readFormBool(formData, "enabled"),
        disabled_message: readFormText(formData, "disabled_message"),
      };
    case "operations.maintenance_notice":
      return {
        enabled: readFormBool(formData, "enabled"),
        severity: readFormText(formData, "severity"),
        message: readFormText(formData, "message"),
        link_url: readFormText(formData, "link_url") || null,
      };
  }
}

export async function updatePlatformSettingAction(
  _prevState: PlatformSettingActionState,
  formData: FormData,
): Promise<PlatformSettingActionState> {
  const supabase = await requirePlatformSettingsManager();

  const base = updatePlatformSettingBaseSchema.safeParse({
    key: readFormText(formData, "settingKey"),
    expectedVersion: readFormText(formData, "expectedVersion"),
    changeReason: readFormText(formData, "changeReason"),
  });

  if (!base.success) {
    return {
      status: "error",
      message: base.error.issues[0]?.message ?? "Invalid platform setting request.",
    };
  }

  const { key, expectedVersion, changeReason } = base.data;
  const rawPayload = extractPayloadForKey(key, formData);
  const validated = validatePlatformSettingPayload(key, rawPayload);

  if (!validated.ok) {
    return {
      status: "error",
      message: validated.error,
      settingKey: key,
    };
  }

  const { data, error } = await supabase.rpc("update_platform_setting", {
    p_key: key,
    p_value: validated.data,
    p_expected_version: expectedVersion,
    p_change_reason: changeReason,
  });

  if (error) {
    return {
      status: "error",
      message: error.message,
      settingKey: key,
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const newVersion =
    row && typeof row === "object" && "version" in row && typeof row.version === "number"
      ? row.version
      : expectedVersion + 1;

  revalidatePath("/admin/settings");
  revalidatePath("/");
  revalidatePath("/register");
  revalidatePath("/leaderboard");
  revalidatePath("/community");

  return {
    status: "success",
    message: `Updated ${key} to version ${newVersion} and recorded an audit entry.`,
    settingKey: key,
    newVersion,
  };
}
