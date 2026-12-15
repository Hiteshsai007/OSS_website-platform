import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  secretClient: vi.fn(),
}));
vi.mock("@/lib/supabase/secret", () => ({
  createSupabaseSecretClient: mocks.secretClient,
}));

import { processUpload } from "@/lib/storage/upload-pipeline";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);

type Call = { name: string; args: unknown };

function makeClients() {
  const calls: Call[] = [];
  const userUploads: Array<[string, Uint8Array, unknown]> = [];
  const userRemoves: string[][] = [];
  const userStorage = {
    upload: vi.fn(async (path: string, bytes: Uint8Array, options: unknown) => {
      userUploads.push([path, bytes, options]);
      return { error: null as { message: string } | null };
    }),
    remove: vi.fn(async (paths: string[]) => {
      userRemoves.push(paths);
      return { error: null as { message: string } | null };
    }),
  };
  const userClient = {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "user-1" } },
        error: null,
      })),
    },
    storage: { from: vi.fn(() => userStorage) },
  } as never;

  const serviceRpc = vi.fn(
    async (
      _name: string,
      _args: unknown,
    ): Promise<{ data: unknown; error: { message: string } | null }> => {
      calls.push({ name: _name, args: _args });
      return { data: true, error: null };
    },
  );
  const serviceCopies: Array<[string, string, unknown]> = [];
  const serviceCopy = vi.fn(async (from: string, to: string, options: unknown) => {
    serviceCopies.push([from, to, options]);
    return { error: null as { message: string } | null };
  });
  const serviceClient = {
    rpc: serviceRpc,
    storage: { from: vi.fn(() => ({ copy: serviceCopy })) },
  } as never;

  return {
    userClient,
    userStorage,
    userUploads,
    userRemoves,
    serviceClient,
    serviceRpc,
    serviceCopy,
    serviceCopies,
    calls,
  };
}

function input(overrides: Partial<Parameters<typeof processUpload>[1]> = {}) {
  return {
    bytes: PDF,
    filename: "resume.pdf",
    declaredMime: "application/pdf",
    allowedKinds: ["pdf"] as const,
    maxBytes: 1024 * 1024,
    destinationBucket: "recruitment-resumes",
    buildDestinationPath: ({ extension }: { extension: string }) =>
      `user-1/cycle-1/abc.${extension}`,
    ...overrides,
  };
}

describe("processUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stages, scans, promotes, copies, and audits a clean upload", async () => {
    const t = makeClients();
    mocks.secretClient.mockReturnValue(t.serviceClient);

    const result = await processUpload(t.userClient, input());

    expect(result).toMatchObject({
      ok: true,
      destinationPath: "user-1/cycle-1/abc.pdf",
      mime: "application/pdf",
      scan: { status: "clean" },
    });

    // The bytes are staged into quarantine under the generated path first.
    expect(t.userStorage.upload).toHaveBeenCalledTimes(1);
    const [stagedPath] = t.userStorage.upload.mock.calls[0];
    expect(stagedPath).toContain("user-1/cycle-1/abc.pdf");
    expect(stagedPath).toContain(".staged");
    expect(t.userStorage.upload.mock.calls[0][1]).toBe(PDF);

    // Pipeline RPCs run in order: register → record → promote → complete.
    expect(t.calls.map((c) => c.name)).toEqual([
      "register_storage_object_scan",
      "record_storage_object_scan",
      "promote_storage_object",
      "complete_storage_promotion",
    ]);
    expect(t.calls[0].args).toMatchObject({
      p_destination_bucket: "recruitment-resumes",
      p_destination_path: "user-1/cycle-1/abc.pdf",
    });
    expect(t.calls[1].args).toMatchObject({ p_scan_status: "clean" });

    // Promotion copies from quarantine into the destination bucket.
    expect(t.serviceCopy).toHaveBeenCalledWith(
      expect.stringContaining(".staged"),
      "user-1/cycle-1/abc.pdf",
      { destinationBucket: "recruitment-resumes" },
    );
    // The staged copy is discarded after promotion.
    expect(t.userStorage.remove).toHaveBeenCalled();
  });

  it("rejects invalid files before anything is staged", async () => {
    const t = makeClients();
    mocks.secretClient.mockReturnValue(t.serviceClient);

    const result = await processUpload(
      t.userClient,
      input({ bytes: new Uint8Array([0x00, 0x01, 0x02]) }),
    );

    expect(result).toMatchObject({ ok: false, reason: "validation" });
    expect(t.userStorage.upload).not.toHaveBeenCalled();
    expect(t.serviceRpc).not.toHaveBeenCalled();
  });

  it("fails closed on infected content: quarantined, never promoted", async () => {
    const t = makeClients();
    mocks.secretClient.mockReturnValue(t.serviceClient);

    const infected = new TextEncoder().encode(
      "%PDF-1.7 EICAR-STANDARD-ANTIVIRUS-TEST-FILE",
    );
    const result = await processUpload(
      t.userClient,
      input({ bytes: infected }),
    );

    expect(result).toMatchObject({ ok: false, reason: "scan" });
    expect(t.calls.map((c) => c.name)).toEqual([
      "register_storage_object_scan",
      "record_storage_object_scan",
    ]);
    expect(t.calls[1].args).toMatchObject({ p_scan_status: "infected" });
    expect(t.serviceCopy).not.toHaveBeenCalled();
  });

  it("fails closed when the pipeline service is not configured", async () => {
    const t = makeClients();
    mocks.secretClient.mockReturnValue(null);

    const result = await processUpload(t.userClient, input());

    expect(result).toMatchObject({ ok: false, reason: "pipeline" });
    expect(t.userStorage.upload).not.toHaveBeenCalled();
  });

  it("fails closed when scan recording fails", async () => {
    const t = makeClients();
    t.serviceRpc.mockImplementation(async (name: string, args: unknown) => {
      t.calls.push({ name, args });
      if (name === "record_storage_object_scan") {
        return { data: null, error: { message: "scan store down" } };
      }
      return { data: true, error: null };
    });
    mocks.secretClient.mockReturnValue(t.serviceClient);

    const result = await processUpload(t.userClient, input());

    expect(result).toMatchObject({ ok: false, reason: "pipeline" });
    expect(t.serviceCopy).not.toHaveBeenCalled();
    expect(t.calls.map((c) => c.name)).not.toContain("promote_storage_object");
  });
});
