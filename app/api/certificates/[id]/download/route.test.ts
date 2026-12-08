import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { GET } from "./route";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

const certificateId = "42400000-0000-4000-8000-000000000001";
const validCertificateRow = {
  id: certificateId,
  certificate_number: "OSS-2026-0123456789ABCDEF0123456789ABCDEF",
  event_id: "22400000-0000-4000-8000-000000000001",
  registration_id: "32400000-0000-4000-8000-000000000001",
  user_id: "89400000-0000-4000-8000-000000000001",
  participant_name: "Ada Lovelace",
  event_title: "Open Source Contributor Summit",
  event_starts_at: "2026-12-01T05:00:00+00:00",
  template_snapshot: {
    title: "Certificate of Participation",
    issuer_name: "Open Source Software Club, SVIT",
    signatory_name: "B V HITESH SAI",
    signatory_title: "President, Open Source Software Club",
    accent_color: "#2da44e",
    eligibility_conditions: ["attendance"],
  },
  status: "issued",
  issued_by: "89400000-0000-4000-8000-000000000009",
  issued_at: "2026-12-02T09:30:00+00:00",
  revoked_by: null,
  revoked_at: null,
  revocation_reason: null,
};

const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

beforeEach(() => {
  vi.resetAllMocks();
  process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
});

afterEach(() => {
  if (originalSiteUrl === undefined) {
    delete process.env.NEXT_PUBLIC_SITE_URL;
  } else {
    process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
  }
});

describe("GET /api/certificates/[id]/download", () => {
  it("returns 404 for non-UUID identifiers", async () => {
    const response = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });
    expect(response.status).toBe(404);
  });

  it("returns 401 when the caller is unauthenticated", async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ id: certificateId }),
    });
    expect(response.status).toBe(401);
  });

  it("returns 410 when the certificate has been revoked", async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: validCertificateRow.user_id } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                ...validCertificateRow,
                status: "revoked",
                revoked_by: "89400000-0000-4000-8000-000000000009",
                revoked_at: "2026-12-03T10:00:00+00:00",
                revocation_reason: "Incorrect attendance record",
              },
              error: null,
            }),
          }),
        }),
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ id: certificateId }),
    });
    expect(response.status).toBe(410);
  });

  it("generates a single-page branded PDF embedding the club emblem and QR code", async () => {
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: validCertificateRow.user_id } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: validCertificateRow, error: null }),
          }),
        }),
      }),
    } as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);

    const response = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ id: certificateId }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="${validCertificateRow.certificate_number}.pdf"`,
    );

    const bytes = Buffer.from(await response.arrayBuffer());
    const rawPdf = bytes.toString("latin1");
    expect(rawPdf.startsWith("%PDF-")).toBe(true);
    expect(rawPdf).toContain("/Count 1");
    expect((rawPdf.match(/\/Subtype \/Image/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});
