import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  classifyPublicSetupError,
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
} from "./public-fallback";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

const mockClient = vi.mocked(createSupabaseServerClient);
const mutableEnv = process.env as Record<string, string | undefined>;
const originalNodeEnv = mutableEnv.NODE_ENV;

beforeEach(() => {
  mockClient.mockReset();
  mutableEnv.NODE_ENV = "development";
});

afterEach(() => {
  mutableEnv.NODE_ENV = originalNodeEnv;
});

describe("classifyPublicSetupError", () => {
  it("identifies PostgREST missing schema errors", () => {
    expect(classifyPublicSetupError({
      code: "PGRST205",
      message: "Could not find the table 'public.events' in the schema cache",
    })).toBe("missing_schema");
    expect(classifyPublicSetupError(new Error("Could not find the function public.get_public_homepage_content in the schema cache")))
      .toBe("missing_schema");
  });

  it("identifies unreachable Supabase errors and leaves real auth/data errors unclassified", () => {
    expect(classifyPublicSetupError(new Error("TypeError: fetch failed"))).toBe("unreachable");
    expect(classifyPublicSetupError({ code: "42501", message: "permission denied" })).toBeNull();
  });
});

describe("runPublicSupabaseQuery", () => {
  it("returns fallback and reports missing_env outside production when client is null", async () => {
    mockClient.mockResolvedValue(null);
    const onSetupIssue = vi.fn();

    const result = await runPublicSupabaseQuery({
      fallback: [] as string[],
      operation: "Event discovery",
      onSetupIssue,
      run: async () => ["should not run"],
    });

    expect(result).toEqual([]);
    expect(onSetupIssue).toHaveBeenCalledWith("missing_env");
  });

  it("throws missing config error in production when client is null", async () => {
    mutableEnv.NODE_ENV = "production";
    mockClient.mockResolvedValue(null);

    await expect(runPublicSupabaseQuery({
      fallback: [],
      operation: "Event discovery",
      run: async () => [],
    })).rejects.toThrow("Event discovery requires NEXT_PUBLIC_SUPABASE_URL");
  });

  it("returns fallback for unmigrated schema errors in development but still throws permission errors", async () => {
    const fakeSupabase = {} as NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
    mockClient.mockResolvedValue(fakeSupabase);
    const onSetupIssue = vi.fn();

    await expect(runPublicSupabaseQuery({
      fallback: ["default"],
      operation: "load events",
      onSetupIssue,
      run: async () => {
        throwSupabaseQueryError("load events", {
          code: "PGRST205",
          message: "Could not find the table 'public.events' in the schema cache",
        });
        return [];
      },
    })).resolves.toEqual(["default"]);
    expect(onSetupIssue).toHaveBeenCalledWith("missing_schema");

    await expect(runPublicSupabaseQuery({
      fallback: ["default"],
      operation: "load events",
      run: async () => {
        throwSupabaseQueryError("load events", {
          code: "42501",
          message: "permission denied for table events",
        });
        return [];
      },
    })).rejects.toThrow("Unable to load events: permission denied for table events");
  });

  it("always throws schema errors in production", async () => {
    mutableEnv.NODE_ENV = "production";
    const fakeSupabase = {} as NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
    mockClient.mockResolvedValue(fakeSupabase);

    await expect(runPublicSupabaseQuery({
      fallback: [],
      operation: "load events",
      run: async () => {
        throwSupabaseQueryError("load events", {
          code: "PGRST205",
          message: "Could not find the table 'public.events' in the schema cache",
        });
        return [];
      },
    })).rejects.toThrow("Run 'pnpm db:reset'");
  });
});
