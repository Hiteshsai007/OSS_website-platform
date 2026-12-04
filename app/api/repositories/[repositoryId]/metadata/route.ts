import type { NextRequest } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { createUserGitHubWriter } from "@/lib/github/issue-sync-client";
import { getValidUserGitHubAccessToken } from "@/lib/github/user-app-auth";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireVerifiedIssueActor, resolveIssueActorPermissions } from "@/lib/issues/api-guards";
import { customFieldTypes, savedFilterInputSchema } from "@/lib/issues/schemas";

const metadataActionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("saved_filter"),
    ...savedFilterInputSchema.shape,
  }),
  z.object({
    kind: z.literal("label"),
    name: z.string().trim().min(1).max(80),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#4b5563"),
    description: z.string().max(200).default(""),
    sync_to_github: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal("component"),
    name: z.string().trim().min(1).max(80),
    description: z.string().max(500).default(""),
    owner_user_id: z.string().uuid().nullable().optional(),
  }),
  z.object({
    kind: z.literal("version"),
    name: z.string().trim().min(1).max(80),
    description: z.string().max(500).default(""),
    version_kind: z.enum(["affected", "target", "released"]).default("target"),
    released_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  }),
  z.object({
    kind: z.literal("milestone"),
    title: z.string().trim().min(1).max(150),
    description: z.string().max(5000).default(""),
    due_on: z.string().nullable().optional(),
    state: z.enum(["open", "closed"]).default("open"),
    sync_to_github: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal("custom_field"),
    field_key: z.string().regex(/^[a-z][a-z0-9_]{1,49}$/),
    label: z.string().trim().min(1).max(80),
    field_type: z.enum(customFieldTypes),
    options: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
    is_required: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal("board_column_wip"),
    column_id: z.string().uuid(),
    wip_limit: z.number().int().min(1).max(200).nullable(),
  }),
  z.object({
    kind: z.literal("board_settings"),
    board_id: z.string().uuid(),
    default_swimlane: z.enum(["none", "priority", "assignee", "epic"]),
    show_card_labels: z.boolean().optional(),
    show_card_assignee: z.boolean().optional(),
    show_card_story_points: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("automation_rule"),
    name: z.string().trim().min(1).max(120),
    description: z.string().max(400).default(""),
    trigger_event: z.enum(["issue_created", "issue_updated", "status_changed", "comment_added", "label_added"]),
    conditions: z.record(z.string(), z.unknown()).default({}),
    actions: z.array(z.record(z.string(), z.unknown())).min(1).max(10),
  }),
  z.object({
    kind: z.literal("toggle_automation"),
    rule_id: z.string().uuid(),
    is_enabled: z.boolean(),
  }),
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ repositoryId: string }> },
) {
  const { repositoryId } = await context.params;
  const actor = await requireVerifiedIssueActor();
  if (!actor.ok) return actor.response;

  const { data: repo } = await actor.secretSupabase
    .from("project_repositories")
    .select("id, project_id, full_name, sync_enabled")
    .eq("id", repositoryId)
    .maybeSingle();

  if (!repo) {
    return apiError("REPOSITORY_NOT_FOUND", "Repository not found.", 404);
  }

  const perms = await resolveIssueActorPermissions(
    actor.supabase,
    actor.secretSupabase,
    repo.project_id,
    actor.user.id,
  );

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = metadataActionSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError("VALIDATION_ERROR", validated.error.issues[0]?.message ?? "Invalid metadata payload.", 400);
  }

  const input = validated.data;

  // Saved filters can be private by any verified user; maintainer/public require maintainer or contributor
  if (input.kind === "saved_filter") {
    if (input.visibility !== "private" && !perms.isMaintainer) {
      return apiError("FORBIDDEN", "Only project maintainers can publish shared repository filters.", 403);
    }
    const { data, error } = await actor.secretSupabase
      .from("issue_saved_filters")
      .insert({
        repository_id: repo.id,
        owner_user_id: actor.user.id,
        name: input.name,
        description: input.description,
        visibility: input.visibility,
        filter_spec: input.filter_spec,
        sort_spec: input.sort_spec,
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("FILTER_SAVE_FAILED", error?.message ?? "Could not save filter.", 400);
    }
    return apiSuccess({ savedFilter: data }, 201);
  }

  if (!perms.isMaintainer) {
    return apiError("FORBIDDEN", "Only project maintainers can configure repository metadata.", 403);
  }

  if (input.kind === "label") {
    let ghLabelId: number | null = null;
    let syncState: "synced" | "local_only" = "local_only";

    if (input.sync_to_github && repo.sync_enabled) {
      const tokenResult = await getValidUserGitHubAccessToken(actor.secretSupabase, actor.user.id);
      if (tokenResult.ok) {
        try {
          const writer = createUserGitHubWriter(tokenResult.accessToken);
          const created = await writer.createLabel(repo.full_name, {
            name: input.name,
            color: input.color,
            description: input.description,
          });
          ghLabelId = created.data?.id ?? null;
          syncState = "synced";
        } catch {
          syncState = "local_only";
        }
      }
    }

    const { data, error } = await actor.secretSupabase
      .from("issue_labels")
      .insert({
        repository_id: repo.id,
        github_label_id: ghLabelId,
        name: input.name,
        color: input.color.toLowerCase(),
        description: input.description,
        sync_state: syncState,
        synced_at: syncState === "synced" ? new Date().toISOString() : null,
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("LABEL_CREATE_FAILED", error?.message ?? "Could not create label.", 409);
    }
    return apiSuccess({ label: data }, 201);
  }

  if (input.kind === "component") {
    const { data, error } = await actor.secretSupabase
      .from("issue_components")
      .insert({
        repository_id: repo.id,
        name: input.name,
        description: input.description,
        owner_user_id: input.owner_user_id ?? null,
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("COMPONENT_CREATE_FAILED", error?.message ?? "Could not create component.", 409);
    }
    return apiSuccess({ component: data }, 201);
  }

  if (input.kind === "version") {
    const { data, error } = await actor.secretSupabase
      .from("issue_versions")
      .insert({
        repository_id: repo.id,
        name: input.name,
        description: input.description,
        version_kind: input.version_kind,
        released_at: input.released_at ?? null,
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("VERSION_CREATE_FAILED", error?.message ?? "Could not create version.", 409);
    }
    return apiSuccess({ version: data }, 201);
  }

  if (input.kind === "milestone") {
    let ghId: number | null = null;
    let ghNum: number | null = null;
    let syncState: "synced" | "local_only" = "local_only";

    if (input.sync_to_github && repo.sync_enabled) {
      const tokenResult = await getValidUserGitHubAccessToken(actor.secretSupabase, actor.user.id);
      if (tokenResult.ok) {
        try {
          const writer = createUserGitHubWriter(tokenResult.accessToken);
          const created = await writer.createMilestone(repo.full_name, {
            title: input.title,
            description: input.description,
            state: input.state,
            due_on: input.due_on ? new Date(input.due_on).toISOString() : null,
          });
          ghId = created.data?.id ?? null;
          ghNum = created.data?.number ?? null;
          syncState = "synced";
        } catch {
          syncState = "local_only";
        }
      }
    }

    const { data, error } = await actor.secretSupabase
      .from("repository_milestones")
      .insert({
        repository_id: repo.id,
        github_milestone_id: ghId,
        github_milestone_number: ghNum,
        title: input.title,
        description: input.description,
        state: input.state,
        due_on: input.due_on ? new Date(input.due_on).toISOString() : null,
        sync_state: syncState,
        synced_at: syncState === "synced" ? new Date().toISOString() : null,
        created_by: actor.user.id,
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("MILESTONE_CREATE_FAILED", error?.message ?? "Could not create milestone.", 409);
    }
    return apiSuccess({ milestone: data }, 201);
  }

  if (input.kind === "custom_field") {
    const { data, error } = await actor.secretSupabase
      .from("issue_custom_field_definitions")
      .insert({
        repository_id: repo.id,
        field_key: input.field_key,
        label: input.label,
        field_type: input.field_type,
        options: input.options,
        is_required: input.is_required,
        created_by: actor.user.id,
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("CUSTOM_FIELD_FAILED", error?.message ?? "Could not add custom field.", 409);
    }
    return apiSuccess({ customField: data }, 201);
  }

  if (input.kind === "board_column_wip") {
    const { data: ownedColumn } = await actor.secretSupabase
      .from("issue_board_columns")
      .select("id, board:issue_boards!inner(repository_id)")
      .eq("id", input.column_id)
      .eq("board.repository_id", repo.id)
      .maybeSingle();

    if (!ownedColumn) {
      return apiError("BOARD_COLUMN_NOT_FOUND", "Board column does not belong to this repository.", 404);
    }

    const { data, error } = await actor.secretSupabase
      .from("issue_board_columns")
      .update({ wip_limit: input.wip_limit })
      .eq("id", input.column_id)
      .select("*")
      .single();

    if (error || !data) {
      return apiError("BOARD_COLUMN_FAILED", error?.message ?? "Could not update column WIP limit.", 400);
    }
    return apiSuccess({ column: data });
  }

  if (input.kind === "board_settings") {
    const { data: ownedBoard } = await actor.secretSupabase
      .from("issue_boards")
      .select("id")
      .eq("id", input.board_id)
      .eq("repository_id", repo.id)
      .maybeSingle();

    if (!ownedBoard) {
      return apiError("BOARD_NOT_FOUND", "Board does not belong to this repository.", 404);
    }

    const { data, error } = await actor.secretSupabase
      .from("issue_board_settings")
      .upsert({
        board_id: input.board_id,
        default_swimlane: input.default_swimlane,
        show_card_labels: input.show_card_labels ?? true,
        show_card_assignee: input.show_card_assignee ?? true,
        show_card_story_points: input.show_card_story_points ?? true,
        updated_at: new Date().toISOString(),
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("BOARD_SETTINGS_FAILED", error?.message ?? "Could not save board settings.", 400);
    }
    return apiSuccess({ settings: data });
  }

  if (input.kind === "automation_rule") {
    const { data, error } = await actor.secretSupabase
      .from("issue_automation_rules")
      .insert({
        repository_id: repo.id,
        name: input.name,
        description: input.description,
        trigger_event: input.trigger_event,
        conditions: input.conditions,
        actions: input.actions,
        created_by: actor.user.id,
      })
      .select("*")
      .single();

    if (error || !data) {
      return apiError("AUTOMATION_CREATE_FAILED", error?.message ?? "Could not create automation rule.", 400);
    }
    return apiSuccess({ rule: data }, 201);
  }

  if (input.kind === "toggle_automation") {
    const { data, error } = await actor.secretSupabase
      .from("issue_automation_rules")
      .update({ is_enabled: input.is_enabled, updated_at: new Date().toISOString() })
      .eq("id", input.rule_id)
      .eq("repository_id", repo.id)
      .select("*")
      .single();

    if (error || !data) {
      return apiError("AUTOMATION_UPDATE_FAILED", error?.message ?? "Could not update automation rule.", 400);
    }
    return apiSuccess({ rule: data });
  }

  return apiError("UNSUPPORTED_ACTION", "Unsupported metadata operation.", 400);
}
