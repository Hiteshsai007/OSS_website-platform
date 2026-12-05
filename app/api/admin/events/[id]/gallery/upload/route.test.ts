import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseSecretClient } from "@/lib/supabase/secret";
import { POST } from "./route";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: vi.fn(),
}));

const mockedServerClient = vi.mocked(createSupabaseServerClient);
const mockedSecretClient = vi.mocked(createSupabaseSecretClient);

const EVENT_ID = "22000000-0000-4000-8000-000000000001";
const ALBUM_ID = "33000000-0000-4000-8000-000000000001";

function buildMockRequest(file: File): Request {
  const formData = new FormData();
  formData.set("albumId", ALBUM_ID);
  formData.set("consentStatus", "pending");
  formData.set("visibility", "public");
  formData.append("files", file);

  return {
    formData: async () => formData,
  } as unknown as Request;
}

describe("POST /api/admin/events/[id]/gallery/upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls has_permission with required_permission and rejects non-AAL2 organizers", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });

    mockedServerClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "11000000-0000-4000-8000-000000000001",
              email_confirmed_at: "2026-12-01T00:00:00.000Z",
            },
          },
        }),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
            data: { currentLevel: "aal1" },
            error: null,
          }),
        },
      },
      rpc,
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const file = new File([pngBytes], "demo.png", { type: "image/png" });
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => pngBytes.buffer,
    });

    const response = await POST(buildMockRequest(file), {
      params: Promise.resolve({ id: EVENT_ID }),
    });

    expect(rpc).toHaveBeenCalledWith("has_permission", {
      required_permission: "events.manage",
    });
    expect(response.status).toBe(403);
  });

  it("uploads magic-byte verified PNG photos to private bucket and calls create_event_gallery_photo", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({
        data: "44000000-0000-4000-8000-000000000001",
        error: null,
      });

    mockedServerClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: "11000000-0000-4000-8000-000000000001",
              email_confirmed_at: "2026-12-01T00:00:00.000Z",
            },
          },
        }),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
            data: { currentLevel: "aal2" },
            error: null,
          }),
        },
      },
      rpc,
      from: vi.fn((table: string) => {
        if (table === "event_gallery_albums") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: ALBUM_ID },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { display_order: 2 },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const upload = vi.fn().mockResolvedValue({ error: null });
    mockedSecretClient.mockReturnValue({
      storage: {
        from: vi.fn().mockReturnValue({ upload, remove: vi.fn() }),
      },
    } as unknown as ReturnType<typeof createSupabaseSecretClient>);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const file = new File([pngBytes], "keynote-shot.png", { type: "image/png" });
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => pngBytes.buffer,
    });

    const response = await POST(buildMockRequest(file), {
      params: Promise.resolve({ id: EVENT_ID }),
    });

    expect(response.status).toBe(201);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenNthCalledWith(1, "has_permission", {
      required_permission: "events.manage",
    });
    expect(rpc).toHaveBeenNthCalledWith(
      2,
      "create_event_gallery_photo",
      expect.objectContaining({
        p_event_id: EVENT_ID,
        p_album_id: ALBUM_ID,
        p_mime_type: "image/png",
        p_display_order: 3,
      }),
    );
  });
});
