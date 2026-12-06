import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPermissionDecisions } from "./permissions";

describe("authoritative permission checks", () => {
  it("queries the database once per permission and accepts only true", async () => {
    const rpc = vi.fn(async (_name: string, { required_permission }: { required_permission: string }) => ({
      data: required_permission === "projects.manage" ? true : "true", error: null,
    }));
    const decisions = await getPermissionDecisions({ rpc } as unknown as SupabaseClient, ["projects.manage", "roles.manage", "projects.manage"]);
    expect(decisions).toEqual({ "projects.manage": true, "roles.manage": false });
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("fails closed when the authorization RPC fails", async () => {
    const error = new Error("authorization unavailable");
    const supabase = { rpc: vi.fn().mockResolvedValue({ data: null, error }) } as unknown as SupabaseClient;
    await expect(getPermissionDecisions(supabase, ["admin.access"])).rejects.toBe(error);
  });
});
