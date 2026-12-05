import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { GET } from "./route";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: vi.fn(),
}));

const mockedServerClient = vi.mocked(createSupabaseServerClient);
const mockedSecretClient = vi.mocked(createSupabaseSecretClient);

describe("GET /api/events/[slug]/gallery/[photoId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 404 for malformed photo IDs without touching storage", async () => {
    const response = await GET(
      new Request("https://oss.svit.edu.in/api/events/demo/gallery/not-a-uuid"),
      { params: Promise.resolve({ slug: "demo", photoId: "not-a-uuid" }) },
    );
    expect(response.status).toBe(404);
    expect(mockedServerClient).not.toHaveBeenCalled();
  });

  it("returns 404 when RLS hides an unconsented or restricted photo", async () => {
    mockedServerClient.mockResolvedValue({
      from: vi.fn((table: string) => {
        if (table === "events") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: "22000000-0000-0000-0000-000000000001" },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          }),
        };
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(
      new Request(
        "https://oss.svit.edu.in/api/events/demo/gallery/33000000-0000-0000-0000-000000000001",
      ),
      {
        params: Promise.resolve({
          slug: "demo",
          photoId: "33000000-0000-0000-0000-000000000001",
        }),
      },
    );

    expect(response.status).toBe(404);
    expect(mockedSecretClient).not.toHaveBeenCalled();
  });

  it("streams private storage media with strict no-store and sandbox headers when RLS authorizes access", async () => {
    const sampleBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    mockedServerClient.mockResolvedValue({
      from: vi.fn((table: string) => {
        if (table === "events") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: "22000000-0000-0000-0000-000000000001" },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: "33000000-0000-0000-0000-000000000001",
                    mime_type: "image/png",
                    status: "active",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    mockedSecretClient.mockReturnValue({
      from: vi.fn().mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                storage_path:
                  "events/22000000-0000-0000-0000-000000000001/44000000-0000-0000-0000-000000000001/55000000-0000-0000-0000-000000000001.png",
              },
              error: null,
            }),
          }),
        }),
      }),
      storage: {
        from: vi.fn().mockReturnValue({
          download: vi.fn().mockResolvedValue({
            data: { arrayBuffer: async () => sampleBytes.buffer },
            error: null,
          }),
        }),
      },
    } as unknown as ReturnType<typeof createSupabaseSecretClient>);

    const response = await GET(
      new Request(
        "https://oss.svit.edu.in/api/events/demo/gallery/33000000-0000-0000-0000-000000000001",
      ),
      {
        params: Promise.resolve({
          slug: "demo",
          photoId: "33000000-0000-0000-0000-000000000001",
        }),
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
  });
});
