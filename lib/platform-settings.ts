import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_PLATFORM_SETTINGS,
  adaptiveCaptchaPolicySchema,
  platformSettingCategories,
  platformSettingKeys,
  publicRegistrationPolicySchema,
  validatePlatformSettingPayload,
  type AdaptiveCaptchaPolicy,
  type CommunityEditWindowPolicy,
  type MaintenanceNoticePolicy,
  type PlatformSettingCategory,
  type PlatformSettingKey,
  type PlatformSettingsMap,
  type PublicRegistrationPolicy,
  type ScoringDailyCapsPolicy,
  type ScoringWeightsPolicy,
} from "@/lib/validation/platform-settings";

export interface PublicPlatformSettingsBundle {
  communityEditWindow: CommunityEditWindowPolicy;
  scoringWeights: ScoringWeightsPolicy;
  scoringDailyCaps: ScoringDailyCapsPolicy;
  publicRegistration: PublicRegistrationPolicy;
  maintenanceNotice: MaintenanceNoticePolicy;
}

const publicSettingRowSchema = z.object({
  key: z.enum(platformSettingKeys),
  category: z.enum(platformSettingCategories),
  value: z.unknown(),
  version: z.number().int(),
  updated_at: z.string(),
});

const adminSettingRowSchema = z.object({
  key: z.enum(platformSettingKeys),
  category: z.enum(platformSettingCategories),
  value: z.unknown(),
  description: z.string(),
  is_public: z.boolean(),
  version: z.number().int(),
  updated_by: z.string().uuid().nullable(),
  updated_by_name: z.string(),
  updated_at: z.string(),
});

const historyRowSchema = z.object({
  id: z.string().uuid(),
  setting_key: z.enum(platformSettingKeys),
  previous_value: z.unknown(),
  new_value: z.unknown(),
  previous_version: z.number().int(),
  new_version: z.number().int(),
  change_reason: z.string(),
  changed_by: z.string().uuid(),
  changed_by_name: z.string(),
  changed_at: z.string(),
  total_count: z.coerce.number().int(),
});

export interface PlatformSettingRecord<K extends PlatformSettingKey = PlatformSettingKey> {
  key: K;
  category: PlatformSettingCategory;
  value: PlatformSettingsMap[K];
  description: string;
  isPublic: boolean;
  version: number;
  updatedBy: string | null;
  updatedByName: string;
  updatedAt: string;
}

export interface PlatformSettingHistoryItem {
  id: string;
  settingKey: PlatformSettingKey;
  previousValue: unknown;
  newValue: unknown;
  previousVersion: number;
  newVersion: number;
  changeReason: string;
  changedBy: string;
  changedByName: string;
  changedAt: string;
}

export interface SettingsPaginationMeta {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export function getDefaultPublicPlatformSettings(): PublicPlatformSettingsBundle {
  return {
    communityEditWindow: DEFAULT_PLATFORM_SETTINGS["community.edit_window_policy"],
    scoringWeights: DEFAULT_PLATFORM_SETTINGS["scoring.weights"],
    scoringDailyCaps: DEFAULT_PLATFORM_SETTINGS["scoring.daily_caps"],
    publicRegistration: DEFAULT_PLATFORM_SETTINGS["operations.public_registration"],
    maintenanceNotice: DEFAULT_PLATFORM_SETTINGS["operations.maintenance_notice"],
  };
}

export async function getPublicPlatformSettings(
  providedClient?: SupabaseClient | null,
): Promise<PublicPlatformSettingsBundle> {
  const defaults = getDefaultPublicPlatformSettings();
  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase || typeof supabase.rpc !== "function") {
    return defaults;
  }

  try {
    const { data, error } = await supabase.rpc("get_public_platform_settings");
    if (error || !Array.isArray(data)) {
      return defaults;
    }

    const parsedRows = z.array(publicSettingRowSchema).safeParse(data);
    if (!parsedRows.success) {
      return defaults;
    }

    const bundle: PublicPlatformSettingsBundle = { ...defaults };
    for (const row of parsedRows.data) {
      if (row.key === "community.edit_window_policy") {
        const res = validatePlatformSettingPayload(row.key, row.value);
        if (res.ok) bundle.communityEditWindow = res.data;
      } else if (row.key === "scoring.weights") {
        const res = validatePlatformSettingPayload(row.key, row.value);
        if (res.ok) bundle.scoringWeights = res.data;
      } else if (row.key === "scoring.daily_caps") {
        const res = validatePlatformSettingPayload(row.key, row.value);
        if (res.ok) bundle.scoringDailyCaps = res.data;
      } else if (row.key === "operations.public_registration") {
        const res = validatePlatformSettingPayload(row.key, row.value);
        if (res.ok) bundle.publicRegistration = res.data;
      } else if (row.key === "operations.maintenance_notice") {
        const res = validatePlatformSettingPayload(row.key, row.value);
        if (res.ok) bundle.maintenanceNotice = res.data;
      }
    }

    return bundle;
  } catch {
    return defaults;
  }
}

export type PublicRegistrationPolicyResult =
  | { ok: true; policy: PublicRegistrationPolicy }
  | { ok: false; error: string };

export async function getPublicRegistrationPolicy(
  providedClient?: SupabaseClient | null,
): Promise<PublicRegistrationPolicyResult> {
  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase || typeof supabase.rpc !== "function") {
    return {
      ok: false,
      error: "Unable to verify public registration policy. Please try again shortly.",
    };
  }

  try {
    const { data, error } = await supabase.rpc("get_public_platform_settings");
    if (error || !Array.isArray(data)) {
      return {
        ok: false,
        error: "Unable to verify public registration policy. Please try again shortly.",
      };
    }

    const parsedRows = z.array(publicSettingRowSchema).safeParse(data);
    if (!parsedRows.success) {
      return {
        ok: false,
        error: "Unable to verify public registration policy. Please try again shortly.",
      };
    }

    const row = parsedRows.data.find(
      (item) => item.key === "operations.public_registration",
    );
    if (!row) {
      return {
        ok: false,
        error: "Public registration policy is missing. Please contact club administrators.",
      };
    }

    const parsed = publicRegistrationPolicySchema.safeParse(row.value);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Public registration policy is invalid. Please contact club administrators.",
      };
    }

    return { ok: true, policy: parsed.data };
  } catch {
    return {
      ok: false,
      error: "Unable to verify public registration policy. Please try again shortly.",
    };
  }
}

export async function getAdaptiveCaptchaPolicy(): Promise<AdaptiveCaptchaPolicy> {
  const fallback = DEFAULT_PLATFORM_SETTINGS["security.adaptive_captcha"];
  const secretClient = createSupabaseSecretClient();
  if (!secretClient || typeof secretClient.rpc !== "function") {
    return fallback;
  }

  try {
    const { data, error } = await secretClient.rpc("internal_get_system_setting", {
      p_key: "security.adaptive_captcha",
    });
    if (error || data === null || data === undefined) {
      return fallback;
    }
    const parsed = adaptiveCaptchaPolicySchema.safeParse(data);
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

export async function getPlatformSettingsConsoleData(options?: {
  historyPage?: number;
  filterKey?: PlatformSettingKey | null;
}): Promise<{
  settings: PlatformSettingRecord[];
  history: PlatformSettingHistoryItem[];
  historyPagination: SettingsPaginationMeta;
  loadError: string | null;
}> {
  const pageSize = 25;
  const page =
    options?.historyPage && Number.isFinite(options.historyPage) && options.historyPage >= 1
      ? Math.floor(options.historyPage)
      : 1;
  const emptyPagination: SettingsPaginationMeta = {
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
  };

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      settings: [],
      history: [],
      historyPagination: emptyPagination,
      loadError: "Database connection is not configured.",
    };
  }

  const [settingsRes, historyRes] = await Promise.all([
    supabase.rpc("list_platform_settings"),
    supabase.rpc("list_platform_setting_history", {
      p_setting_key: options?.filterKey ?? null,
      p_limit: pageSize,
      p_offset: (page - 1) * pageSize,
    }),
  ]);

  const errors = [
    settingsRes.error && `platform settings (${settingsRes.error.message})`,
    historyRes.error && `settings change history (${historyRes.error.message})`,
  ].filter((msg): msg is string => Boolean(msg));

  const parsedSettings = z.array(adminSettingRowSchema).safeParse(settingsRes.data ?? []);
  const parsedHistory = z.array(historyRowSchema).safeParse(historyRes.data ?? []);

  if (!settingsRes.error && !parsedSettings.success) {
    errors.push("platform settings payload failed schema validation");
  }
  if (!historyRes.error && !parsedHistory.success) {
    errors.push("settings change history payload failed schema validation");
  }

  const settings: PlatformSettingRecord[] = [];
  if (parsedSettings.success) {
    for (const row of parsedSettings.data) {
      const validated = validatePlatformSettingPayload(row.key, row.value);
      const safeValue = validated.ok ? validated.data : DEFAULT_PLATFORM_SETTINGS[row.key];
      settings.push({
        key: row.key,
        category: row.category,
        value: safeValue,
        description: row.description,
        isPublic: row.is_public,
        version: row.version,
        updatedBy: row.updated_by,
        updatedByName: row.updated_by_name,
        updatedAt: row.updated_at,
      });
    }
  }

  const historyRows = parsedHistory.success ? parsedHistory.data : [];
  const totalCount = historyRows[0]?.total_count ?? 0;

  return {
    settings,
    history: historyRows.map((row) => ({
      id: row.id,
      settingKey: row.setting_key,
      previousValue: row.previous_value,
      newValue: row.new_value,
      previousVersion: row.previous_version,
      newVersion: row.new_version,
      changeReason: row.change_reason,
      changedBy: row.changed_by,
      changedByName: row.changed_by_name,
      changedAt: row.changed_at,
    })),
    historyPagination: {
      page,
      pageSize,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    },
    loadError:
      errors.length > 0
        ? `Unable to load platform settings data: ${errors.join("; ")}.`
        : null,
  };
}
