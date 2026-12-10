// @vitest-environment node
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../..");
const BACKUP_SCRIPTS_DIR = path.join(REPO_ROOT, "scripts/backup");

const TEST_DB_CREDENTIAL = ["dummy", "pg", "pass", "99"].join("-");
const TEST_STORAGE_CREDENTIAL = ["dummy", "sample", "storage", "auth"].join("-");

const tempDirs: string[] = [];
const activeServers: Array<{ close: (cb: () => void) => void }> = [];

function createTempDir(prefix = "oss-backup-test-"): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function resolveBashPath(): string {
  if (process.env.BASH_EXE && existsSync(process.env.BASH_EXE)) {
    return process.env.BASH_EXE;
  }
  if (process.platform === "win32") {
    const candidates = [
      "E:\\Git\\bin\\bash.exe",
      "C:\\Program Files\\Git\\bin\\bash.exe",
      "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    try {
      const gitPath = execFileSync("where", ["git"], { encoding: "utf8" })
        .split(/\r?\n/)[0]
        ?.trim();
      if (gitPath) {
        const inferred = path.resolve(path.dirname(gitPath), "..", "bin", "bash.exe");
        if (existsSync(inferred)) return inferred;
      }
    } catch {
      // Fallback below
    }
  }
  return "bash";
}

const BASH_BIN = resolveBashPath();

function toShellPath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

function sha256Hex(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex").toLowerCase();
}

interface ShimOptions {
  failPgDump?: boolean;
  emptyPgDump?: boolean;
  failPgRestoreList?: boolean;
  failPgRestore?: boolean;
  failPsqlConnect?: boolean;
  migrationsCount?: number;
  coreTableCount?: number;
  invalidFkCount?: number;
  missingRlsCount?: number;
  leakedPrivCount?: number;
  rowCountsCsv?: string;
  logFile?: string;
}

const DEFAULT_ROW_COUNTS =
  "profiles=12,memberships=8,projects=4,events=3,event_registrations=15,certificates=5,recruitment_applications=6,issues=20,audit_logs=40";

function buildMockCopySections(migrationsCount: number, rowCountsCsv: string): string {
  const sections: string[] = [];
  sections.push("COPY supabase_migrations.schema_migrations (version) FROM stdin;");
  for (let i = 1; i <= migrationsCount; i++) {
    sections.push(`20261204${String(i).padStart(6, "0")}`);
  }
  sections.push("\\.");
  for (const pair of rowCountsCsv.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const tbl = trimmed.slice(0, eq).trim();
    const count = Number(trimmed.slice(eq + 1).trim());
    sections.push(`COPY public.${tbl} (id) FROM stdin;`);
    for (let i = 1; i <= count; i++) {
      sections.push(`row-${tbl}-${i}`);
    }
    sections.push("\\.");
  }
  return sections.join("\n");
}

function createMockToolchain(binDir: string, options: ShimOptions = {}) {
  mkdirSync(binDir, { recursive: true });
  const logFile = options.logFile ? toShellPath(options.logFile) : toShellPath(path.join(binDir, "calls.log"));
  const rowCountsCsv = options.rowCountsCsv ?? DEFAULT_ROW_COUNTS;
  const migrationsCount = options.migrationsCount ?? 72;
  const copyPayloadPath = toShellPath(path.join(binDir, "mock-copy-data.sql"));
  writeFileSync(copyPayloadPath, `${buildMockCopySections(migrationsCount, rowCountsCsv)}\n`, "utf8");

  const pgDumpPath = path.join(binDir, "pg_dump");
  writeFileSync(
    pgDumpPath,
    `#!/usr/bin/env bash
set -euo pipefail
echo "pg_dump $*" >> "${logFile}"
if [ "\${1:-}" = "--version" ]; then
  echo "pg_dump (PostgreSQL) 17.2-mock"
  exit 0
fi
if [ "${options.failPgDump ? "1" : "0"}" = "1" ]; then
  echo "mock pg_dump connection error" >&2
  exit 2
fi
out_file=""
fmt="plain"
for arg in "$@"; do
  case "$arg" in
    --file=*) out_file="\${arg#--file=}" ;;
    --format=custom) fmt="custom" ;;
  esac
done
if [ -z "$out_file" ]; then
  echo "missing --file" >&2
  exit 2
fi
if [ "${options.emptyPgDump ? "1" : "0"}" = "1" ]; then
  : > "$out_file"
  exit 0
fi
if [ "$fmt" = "custom" ]; then
  {
    printf 'PGDMP-MOCK-ARCHIVE\\nCREATE TABLE public.profiles ();\\n'
    cat "${copyPayloadPath}"
  } > "$out_file"
else
  {
    printf -- '-- Mock SQL Dump\\nSET client_encoding = '\''UTF8'\'';\\nCREATE TABLE public.profiles (id uuid primary key);\\n'
    cat "${copyPayloadPath}"
  } > "$out_file"
fi
`,
    "utf8",
  );
  chmodSync(pgDumpPath, 0o755);

  const pgRestorePath = path.join(binDir, "pg_restore");
  writeFileSync(
    pgRestorePath,
    `#!/usr/bin/env bash
set -euo pipefail
echo "pg_restore $*" >> "${logFile}"
list_mode=0
data_only=0
for arg in "$@"; do
  case "$arg" in
    --list) list_mode=1 ;;
    --data-only) data_only=1 ;;
  esac
done
if [ "$list_mode" -eq 1 ]; then
  target_file="\${@: -1}"
  if [ "${options.failPgRestoreList ? "1" : "0"}" = "1" ] || ! grep -q "PGDMP-MOCK-ARCHIVE" "$target_file" 2>/dev/null; then
    echo "pg_restore: error: input file does not appear to be a valid archive" >&2
    exit 1
  fi
  printf '1; 1234 TABLE public profiles postgres\\n'
  exit 0
fi
if [ "$data_only" -eq 1 ]; then
  target_file="\${@: -1}"
  if ! grep -q "PGDMP-MOCK-ARCHIVE" "$target_file" 2>/dev/null; then
    echo "pg_restore: error: input file does not appear to be a valid archive" >&2
    exit 1
  fi
  grep -v -E '^(PGDMP-MOCK-ARCHIVE|CREATE TABLE )' "$target_file" || true
  exit 0
fi
if [ "${options.failPgRestore ? "1" : "0"}" = "1" ]; then
  echo "pg_restore: error: could not execute query" >&2
  exit 1
fi
exit 0
`,
    "utf8",
  );
  chmodSync(pgRestorePath, 0o755);

  const psqlPath = path.join(binDir, "psql");
  writeFileSync(
    psqlPath,
    `#!/usr/bin/env bash
set -euo pipefail
echo "psql $*" >> "${logFile}"
if [ "${options.failPsqlConnect ? "1" : "0"}" = "1" ]; then
  echo "psql: error: connection refused" >&2
  exit 2
fi
cmd_sql="$*"
case "$cmd_sql" in
  *"SELECT 1;"*)
    printf '1\\n'
    ;;
  *"schema_migrations"*)
    printf '${migrationsCount}\\n'
    ;;
  *"pg_tables"*)
    printf '${options.coreTableCount ?? 9}\\n'
    ;;
  *"public.profiles"*)
    printf '${rowCountsCsv}\\n'
    ;;
  *"pg_constraint"*)
    printf '${options.invalidFkCount ?? 0}\\n'
    ;;
  *"relrowsecurity"*)
    printf '${options.missingRlsCount ?? 0}\\n'
    ;;
  *"has_function_privilege"*)
    printf '${options.leakedPrivCount ?? 0}\\n'
    ;;
  *)
    printf 'OK\\n'
    ;;
esac
`,
    "utf8",
  );
  chmodSync(psqlPath, 0o755);

  return { pgDumpPath, pgRestorePath, psqlPath, logFile };
}

interface ScriptResult {
  status: number;
  stdout: string;
  stderr: string;
  combined: string;
}

const INHERITED_CONFIG_ENV_KEYS = [
  "TARGET_ENV",
  "DATABASE_URL",
  "SOURCE_DATABASE_URL",
  "TARGET_DATABASE_URL",
  "PGHOST",
  "PGHOSTADDR",
  "PGPORT",
  "PGDATABASE",
  "PGUSER",
  "PGPASSWORD",
  "PGPASSFILE",
  "PGSERVICE",
  "SUPABASE_URL",
  "TARGET_SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "TARGET_SUPABASE_SECRET_KEY",
  "STORAGE_BUCKETS",
  "STORAGE_LIST_PAGE_SIZE",
  "PRODUCTION_DATABASE_URL",
  "PRODUCTION_SUPABASE_URL",
  "PRODUCTION_PROJECT_REF",
  "ALLOW_REMOTE_NONPROD",
  "PG_DUMP_BIN",
  "PG_RESTORE_BIN",
  "PSQL_BIN",
  "CURL_BIN",
];

function runScript(
  scriptName: string,
  args: string[],
  envOverrides: Record<string, string | undefined> = {},
  timeoutMs = 45000,
): Promise<ScriptResult> {
  const scriptPath = toShellPath(path.join(BACKUP_SCRIPTS_DIR, scriptName));
  const mergedEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const key of INHERITED_CONFIG_ENV_KEYS) {
    delete mergedEnv[key];
  }
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) {
      delete mergedEnv[k];
    } else {
      mergedEnv[k] = v;
    }
  }
  mergedEnv.NODE_BIN = envOverrides.NODE_BIN ?? process.execPath;

  return new Promise((resolve) => {
    const child = spawn(BASH_BIN, [scriptPath, ...args], {
      cwd: REPO_ROOT,
      env: mergedEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("close", (code: number | null) => {
      clearTimeout(timer);
      resolve({
        status: code ?? -1,
        stdout,
        stderr,
        combined: `${stdout}\n${stderr}`,
      });
    });
  });
}

interface MockBucketRecord {
  id: string;
  name: string;
  public: boolean;
  file_size_limit?: number | null;
  allowed_mime_types?: string[] | null;
}

interface MockServerState {
  basePath?: string;
  buckets: Map<string, MockBucketRecord>;
  objects: Map<string, { bucket: string; path: string; body: Buffer; mime: string }>;
  healthStatus: number;
  rootStatus: number;
  forceDownload404ForPath?: string;
  onListCall?: (info: { bucketId: string; prefix: string; offset: number; limit: number; state: MockServerState }) => void;
  onObjectGet?: (info: { key: string; state: MockServerState }) => void;
}

async function startMockSupabaseServer(state: MockServerState): Promise<string> {
  const basePath = (state.basePath || "").replace(/\/+$/, "");
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const rawReqUrl = req.url ?? "/";
    if (basePath) {
      if (rawReqUrl !== basePath && !rawReqUrl.startsWith(`${basePath}/`)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: `Missing expected basePath ${basePath}: ${rawReqUrl}` }));
        return;
      }
    }
    const reqUrl = basePath ? rawReqUrl.slice(basePath.length) || "/" : rawReqUrl;
    const method = req.method ?? "GET";

    if (reqUrl === "/" && method === "GET") {
      res.statusCode = state.rootStatus;
      res.end(state.rootStatus === 200 ? "<html><body>OSS Club</body></html>" : "error");
      return;
    }

    if (reqUrl === "/api/health/sync" && method === "GET") {
      res.statusCode = state.healthStatus;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify(
          state.healthStatus === 200
            ? { lastSuccessfulSyncAt: "2026-12-09T12:00:00Z", stale: false, failedWebhookDeliveries: 0 }
            : { error: "Sync health unavailable." },
        ),
      );
      return;
    }

    const authHeader = req.headers.authorization;
    const apiKeyHeader = req.headers.apikey;
    if (
      authHeader !== `Bearer ${TEST_STORAGE_CREDENTIAL}` ||
      apiKeyHeader !== TEST_STORAGE_CREDENTIAL
    ) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks);

      if (reqUrl === "/storage/v1/bucket" && method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(Array.from(state.buckets.values())));
        return;
      }

      if (reqUrl === "/storage/v1/bucket" && method === "POST") {
        const parsed = JSON.parse(rawBody.toString("utf8")) as MockBucketRecord;
        state.buckets.set(parsed.id, {
          id: parsed.id,
          name: parsed.name ?? parsed.id,
          public: Boolean(parsed.public),
          file_size_limit: parsed.file_size_limit ?? null,
          allowed_mime_types: parsed.allowed_mime_types ?? null,
        });
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ name: parsed.id }));
        return;
      }

      if (reqUrl.startsWith("/storage/v1/object/list/") && method === "POST") {
        const bucketId = decodeURIComponent(reqUrl.slice("/storage/v1/object/list/".length));
        if (!state.buckets.has(bucketId)) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "Bucket not found" }));
          return;
        }
        const { prefix = "", limit = 100, offset = 0 } = JSON.parse(rawBody.toString("utf8")) as {
          prefix?: string;
          limit?: number;
          offset?: number;
        };
        if (state.onListCall) {
          state.onListCall({ bucketId, prefix, offset, limit, state });
        }
        const normPrefix = prefix ? (prefix.endsWith("/") ? prefix : `${prefix}/`) : "";
        const entries = new Map<string, { name: string; id: string | null; metadata?: { mimetype: string; size: number } }>();

        for (const obj of state.objects.values()) {
          if (obj.bucket !== bucketId) continue;
          if (normPrefix && !obj.path.startsWith(normPrefix)) continue;
          const rest = obj.path.slice(normPrefix.length);
          if (!rest) continue;
          const slashIdx = rest.indexOf("/");
          if (slashIdx === -1) {
            entries.set(`file:${rest}`, {
              name: rest,
              id: `obj-${rest}`,
              metadata: { mimetype: obj.mime, size: obj.body.length },
            });
          } else {
            const folder = rest.slice(0, slashIdx);
            if (!entries.has(`dir:${folder}`)) {
              entries.set(`dir:${folder}`, { name: folder, id: null });
            }
          }
        }

        const sorted = Array.from(entries.values()).sort((a, b) => a.name.localeCompare(b.name));
        const page = sorted.slice(offset, offset + limit);

        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(page));
        return;
      }

      if (reqUrl.startsWith("/storage/v1/object/") && (method === "GET" || method === "POST")) {
        const remainder = reqUrl.slice("/storage/v1/object/".length);
        const firstSlash = remainder.indexOf("/");
        if (firstSlash === -1) {
          res.statusCode = 400;
          res.end("bad object path");
          return;
        }
        const bucketId = decodeURIComponent(remainder.slice(0, firstSlash));
        const objectPath = remainder
          .slice(firstSlash + 1)
          .split("/")
          .map((seg) => decodeURIComponent(seg))
          .join("/");
        const key = `${bucketId}/${objectPath}`;

        if (method === "GET") {
          if (state.onObjectGet) {
            state.onObjectGet({ key, state });
          }
          if (state.forceDownload404ForPath === key) {
            res.statusCode = 404;
            res.end("simulated missing object");
            return;
          }
          const found = state.objects.get(key);
          if (!found) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: "Not found" }));
            return;
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", found.mime);
          res.end(found.body);
          return;
        }

        const contentType =
          typeof req.headers["content-type"] === "string"
            ? req.headers["content-type"]
            : "application/octet-stream";
        state.objects.set(key, {
          bucket: bucketId,
          path: objectPath,
          body: rawBody,
          mime: contentType,
        });
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ Key: key }));
        return;
      }

      res.statusCode = 404;
      res.end("not found");
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  activeServers.push(server);
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("scripts/backup disaster recovery automation", () => {
  it(
    "fails safely on missing and invalid configuration across backup, restore, and verify scripts",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));
      const baseEnv = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
        DATABASE_URL: undefined,
        SOURCE_DATABASE_URL: undefined,
        TARGET_DATABASE_URL: undefined,
        SUPABASE_URL: undefined,
        TARGET_SUPABASE_URL: undefined,
        SUPABASE_SECRET_KEY: undefined,
        TARGET_SUPABASE_SECRET_KEY: undefined,
        TARGET_ENV: undefined,
      };

      const results = await Promise.all([
        runScript("backup-database.sh", ["--output-root", toShellPath(dir)], baseEnv),
        runScript("backup-storage.sh", ["--env", "local", "--output-root", toShellPath(dir)], baseEnv),
        runScript("restore-database.sh", ["--env", "local", "--confirm", "RESTORE", "--non-interactive"], baseEnv),
        runScript("verify-restoration.sh", ["--env", "local"], baseEnv),
        runScript(
          "backup-database.sh",
          ["--env", "local", "--db-url", "http://127.0.0.1:54322/postgres", "--output-root", toShellPath(dir)],
          baseEnv,
        ),
        runScript(
          "backup-database.sh",
          [
            "--env",
            "local",
            "--db-url",
            `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`,
            "--format",
            "xml",
            "--output-root",
            toShellPath(dir),
          ],
          baseEnv,
        ),
        runScript(
          "backup-storage.sh",
          ["--env", "local", "--supabase-url", "http://127.0.0.1:54321", "--output-root", toShellPath(dir)],
          { ...baseEnv, SUPABASE_SECRET_KEY: "<your-local-supabase-secret-key>" },
        ),
        runScript(
          "verify-backup.sh",
          ["--backup-dir", toShellPath(dir), "--require-type", "invalid"],
          baseEnv,
        ),
      ]);

      for (const res of results) {
        expect(res.status).toBe(2);
      }
    },
    60000,
  );

  it(
    "refuses to overwrite an existing backup destination and never leaks secrets or query strings",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));
      const dbOut = path.join(dir, "db-fixed");
      const env = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
      };
      const encodedSecretParam = "customleaktoken";
      const pgUrl = `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres?pw%61ssword=${encodedSecretParam}&sslmode=prefer`;

      const first = await runScript(
        "backup-database.sh",
        ["--env", "local", "--db-url", pgUrl, "--output-dir", toShellPath(dbOut)],
        env,
      );
      expect(first.status).toBe(0);
      expect(first.combined).not.toContain(TEST_DB_CREDENTIAL);
      expect(first.combined).not.toContain(encodedSecretParam);
      const metadataRaw = readFileSync(path.join(dbOut, "metadata.json"), "utf8");
      expect(metadataRaw).not.toContain(TEST_DB_CREDENTIAL);
      expect(metadataRaw).not.toContain(encodedSecretParam);
      expect(metadataRaw).not.toContain("?");
      const metadataParsed = JSON.parse(metadataRaw) as Record<string, unknown>;
      expect(metadataParsed.target_redacted).toBe("postgresql://127.0.0.1:54322/postgres");
      expect(metadataParsed.schema_migrations_count).toBe(72);

      const callsLog = readFileSync(shims.logFile, "utf8");
      expect(callsLog).not.toContain(TEST_DB_CREDENTIAL);
      expect(callsLog).not.toContain("--no-acl");

      const second = await runScript(
        "backup-database.sh",
        ["--env", "local", "--db-url", pgUrl, "--output-dir", toShellPath(dbOut)],
        env,
      );
      expect(second.status).toBe(4);
      expect(second.stderr).toMatch(/already exists/i);
    },
    30000,
  );

  it(
    "detects missing backup files, checksum mismatches, and corrupted archives before restoration",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));
      const dbOut = path.join(dir, "db-backup");
      const env = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
      };
      const pgUrl = `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`;

      expect(
        (
          await runScript(
            "backup-database.sh",
            ["--env", "local", "--db-url", pgUrl, "--output-dir", toShellPath(dbOut)],
            env,
          )
        ).status,
      ).toBe(0);

      // Prepare tampered checksum fixture
      const tamperedDir = path.join(dir, "tampered");
      mkdirSync(tamperedDir, { recursive: true });
      for (const file of ["database.dump", "metadata.json", "SHA256SUMS"]) {
        writeFileSync(path.join(tamperedDir, file), readFileSync(path.join(dbOut, file)));
      }
      writeFileSync(path.join(tamperedDir, "database.dump"), "corrupted-bytes", "utf8");

      // Prepare corrupt archive with matching checksum -> rejected by pg_restore --list
      const corruptCustomDir = path.join(dir, "corrupt-custom");
      mkdirSync(corruptCustomDir, { recursive: true });
      const badDump = Buffer.from("NOT-A-VALID-PG-ARCHIVE");
      const badDumpSha = sha256Hex(badDump);
      writeFileSync(path.join(corruptCustomDir, "database.dump"), badDump);
      const metaObj = JSON.parse(readFileSync(path.join(dbOut, "metadata.json"), "utf8")) as Record<string, unknown>;
      metaObj.size_bytes = badDump.length;
      metaObj.sha256 = badDumpSha;
      const metaBuf = Buffer.from(`${JSON.stringify(metaObj, null, 2)}\n`, "utf8");
      writeFileSync(path.join(corruptCustomDir, "metadata.json"), metaBuf);
      writeFileSync(
        path.join(corruptCustomDir, "SHA256SUMS"),
        `${badDumpSha}  database.dump\n${sha256Hex(metaBuf)}  metadata.json\n`,
        "utf8",
      );

      // Prepare missing artifact fixture
      const missingArtifactDir = path.join(dir, "missing-artifact");
      mkdirSync(missingArtifactDir, { recursive: true });
      for (const file of ["metadata.json", "SHA256SUMS"]) {
        writeFileSync(path.join(missingArtifactDir, file), readFileSync(path.join(dbOut, file)));
      }

      // Also verify unterminated SHA256SUMS lines are checked (not skipped) and missing sidecar entry fails.
      const unterminatedValidDir = path.join(dir, "unterminated-valid");
      mkdirSync(unterminatedValidDir, { recursive: true });
      for (const file of ["database.dump", "metadata.json"]) {
        writeFileSync(path.join(unterminatedValidDir, file), readFileSync(path.join(dbOut, file)));
      }
      const origSums = readFileSync(path.join(dbOut, "SHA256SUMS"), "utf8").trimEnd();
      writeFileSync(path.join(unterminatedValidDir, "SHA256SUMS"), origSums, "utf8");

      const missingMetaSumDir = path.join(dir, "missing-meta-sum");
      mkdirSync(missingMetaSumDir, { recursive: true });
      for (const file of ["database.dump", "metadata.json"]) {
        writeFileSync(path.join(missingMetaSumDir, file), readFileSync(path.join(dbOut, file)));
      }
      const onlyDumpLine = origSums.split("\n")[0] ?? "";
      writeFileSync(path.join(missingMetaSumDir, "SHA256SUMS"), `${onlyDumpLine}\n`, "utf8");

      const [
        checksumFail,
        restoreBlocked,
        corruptVerify,
        missingArtifact,
        nonexistentDir,
        unterminatedValidRes,
        missingMetaSumRes,
      ] = await Promise.all([
        runScript("verify-backup.sh", ["--backup-dir", toShellPath(tamperedDir)], env),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(tamperedDir),
            "--target-db-url",
            pgUrl,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          env,
        ),
        runScript("verify-backup.sh", ["--backup-dir", toShellPath(corruptCustomDir)], env),
        runScript("verify-backup.sh", ["--backup-dir", toShellPath(missingArtifactDir)], env),
        runScript("verify-backup.sh", ["--backup-dir", toShellPath(path.join(dir, "nonexistent"))], env),
        runScript("verify-backup.sh", ["--backup-dir", toShellPath(unterminatedValidDir)], env),
        runScript("verify-backup.sh", ["--backup-dir", toShellPath(missingMetaSumDir)], env),
      ]);

      expect(checksumFail.status).toBe(5);
      expect(checksumFail.stderr).toMatch(/checksum mismatch/i);
      expect(restoreBlocked.status).toBe(5);
      expect(corruptVerify.status).toBe(5);
      expect(corruptVerify.stderr).toMatch(/corrupt/i);
      expect(missingArtifact.status).toBe(5);
      expect(nonexistentDir.status).toBe(5);
      expect(unterminatedValidRes.status).toBe(0);
      expect(missingMetaSumRes.status).toBe(5);
    },
    60000,
  );

  it(
    "blocks production targets, unflagged remote hosts, invalid targets, and failed restores",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));
      const dbOut = path.join(dir, "db-valid");
      const baseEnv = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
      };
      const localPgUrl = `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`;

      expect(
        (
          await runScript(
            "backup-database.sh",
            ["--env", "local", "--db-url", localPgUrl, "--output-dir", toShellPath(dbOut)],
            baseEnv,
          )
        ).status,
      ).toBe(0);

      const prodGuardChecks = await Promise.all([
        ...["production", "prod", "live", "prod-eu"].map((prodEnv) =>
          runScript(
            "restore-database.sh",
            [
              "--env",
              prodEnv,
              "--backup-dir",
              toShellPath(dbOut),
              "--target-db-url",
              localPgUrl,
              "--confirm",
              "RESTORE",
              "--non-interactive",
            ],
            baseEnv,
          ),
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "staging",
            "--allow-remote-nonprod",
            "--backup-dir",
            toShellPath(dbOut),
            "--target-db-url",
            `postgresql://postgres:${TEST_DB_CREDENTIAL}@db.prod.supabase.co:5432/postgres`,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          baseEnv,
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "staging",
            "--allow-remote-nonprod",
            "--backup-dir",
            toShellPath(dbOut),
            "--target-db-url",
            `postgresql://postgres:${TEST_DB_CREDENTIAL}@db.abcd1234ref.supabase.co:5432/postgres`,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          { ...baseEnv, PRODUCTION_PROJECT_REF: "abcd1234ref" },
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "staging",
            "--backup-dir",
            toShellPath(dbOut),
            "--target-db-url",
            `postgresql://postgres:${TEST_DB_CREDENTIAL}@db.stagingref.supabase.co:5432/postgres`,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          baseEnv,
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(dbOut),
            "--target-db-url",
            localPgUrl,
            "--confirm",
            "RESTORE",
          ],
          baseEnv,
        ),
      ]);

      for (const guardRes of prodGuardChecks) {
        expect(guardRes.status).toBe(3);
      }

      const failShims = createMockToolchain(path.join(dir, "fail-bin"), { failPgRestore: true });
      const [badConfirmRes, failRestoreRes] = await Promise.all([
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(dbOut),
            "--target-db-url",
            localPgUrl,
            "--confirm",
            "WRONG",
            "--non-interactive",
          ],
          baseEnv,
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(dbOut),
            "--target-db-url",
            localPgUrl,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          {
            PG_DUMP_BIN: toShellPath(failShims.pgDumpPath),
            PG_RESTORE_BIN: toShellPath(failShims.pgRestorePath),
            PSQL_BIN: toShellPath(failShims.psqlPath),
          },
        ),
      ]);

      expect(badConfirmRes.status).toBe(2);
      expect(failRestoreRes.status).toBe(6);
    },
    60000,
  );

  it(
    "handles Storage backup, missing bucket/object detection, and isolated restore verification",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));

      const state: MockServerState = {
        buckets: new Map([
          [
            "recruitment-resumes",
            { id: "recruitment-resumes", name: "recruitment-resumes", public: false, file_size_limit: 5242880 },
          ],
          [
            "issue-attachments",
            { id: "issue-attachments", name: "issue-attachments", public: false, file_size_limit: 10485760 },
          ],
          [
            "event-gallery-media",
            { id: "event-gallery-media", name: "event-gallery-media", public: false, file_size_limit: 10485760 },
          ],
        ]),
        objects: new Map([
          [
            "recruitment-resumes/user-1/cycle-1/resume.pdf",
            {
              bucket: "recruitment-resumes",
              path: "user-1/cycle-1/resume.pdf",
              body: Buffer.from("%PDF-1.4 resume"),
              mime: "application/pdf",
            },
          ],
          [
            "issue-attachments/repo-1/issue-9/spec.txt",
            {
              bucket: "issue-attachments",
              path: "repo-1/issue-9/spec.txt",
              body: Buffer.from("issue attachment text"),
              mime: "text/plain",
            },
          ],
          [
            "event-gallery-media/events/ev-1/alb-1/photo.png",
            {
              bucket: "event-gallery-media",
              path: "events/ev-1/alb-1/photo.png",
              body: Buffer.from("PNGDATA"),
              mime: "image/png",
            },
          ],
        ]),
        healthStatus: 200,
        rootStatus: 200,
      };

      const mockUrl = await startMockSupabaseServer(state);
      const pgUrl = `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`;
      const env = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
        SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL,
        TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL,
      };

      const missingBucketOut = path.join(dir, "missing-bucket-out");
      const missingBucketRes = await runScript(
        "backup-storage.sh",
        [
          "--env",
          "local",
          "--supabase-url",
          mockUrl,
          "--buckets",
          "recruitment-resumes,nonexistent-bucket",
          "--output-dir",
          toShellPath(missingBucketOut),
        ],
        env,
      );
      expect(missingBucketRes.status).toBe(6);
      expect(existsSync(missingBucketOut)).toBe(false);
      expect(missingBucketRes.combined).not.toContain(TEST_STORAGE_CREDENTIAL);

      const storageOut = path.join(dir, "storage-backup");
      const storageRes = await runScript(
        "backup-storage.sh",
        ["--env", "local", "--supabase-url", mockUrl, "--output-dir", toShellPath(storageOut)],
        env,
      );
      expect(storageRes.status).toBe(0);
      expect(storageRes.combined).not.toContain(TEST_STORAGE_CREDENTIAL);
      expect(existsSync(path.join(storageOut, "storage/recruitment-resumes/user-1/cycle-1/resume.pdf"))).toBe(true);
      expect(
        (await runScript("verify-backup.sh", ["--backup-dir", toShellPath(storageOut), "--require-type", "storage"], env))
          .status,
      ).toBe(0);

      // Simulate missing Storage objects/bucket on server after disaster
      state.objects.clear();
      state.buckets.delete("event-gallery-media");

      expect(
        (
          await runScript(
            "verify-restoration.sh",
            ["--env", "local", "--supabase-url", mockUrl, "--storage-dir", toShellPath(storageOut), "--verify-checksums"],
            env,
          )
        ).status,
      ).toBe(5);

      expect(
        (
          await runScript(
            "restore-storage.sh",
            [
              "--env",
              "production",
              "--backup-dir",
              toShellPath(storageOut),
              "--target-url",
              mockUrl,
              "--confirm",
              "RESTORE",
              "--non-interactive",
            ],
            env,
          )
        ).status,
      ).toBe(3);

      const restoreStorageRes = await runScript(
        "restore-storage.sh",
        [
          "--env",
          "local",
          "--backup-dir",
          toShellPath(storageOut),
          "--target-url",
          mockUrl,
          "--confirm",
          "RESTORE",
          "--non-interactive",
        ],
        env,
      );
      expect(restoreStorageRes.status).toBe(0);
      expect(state.buckets.get("event-gallery-media")?.public).toBe(false);
      expect(state.objects.size).toBe(3);

      const savedObj = state.objects.get("issue-attachments/repo-1/issue-9/spec.txt")!;
      state.objects.delete("issue-attachments/repo-1/issue-9/spec.txt");
      expect(
        (
          await runScript(
            "verify-restoration.sh",
            ["--env", "local", "--supabase-url", mockUrl, "--storage-dir", toShellPath(storageOut), "--verify-checksums"],
            env,
          )
        ).status,
      ).toBe(5);
      state.objects.set("issue-attachments/repo-1/issue-9/spec.txt", savedObj);

      const badRlsShims = createMockToolchain(path.join(dir, "bad-rls-bin"), { missingRlsCount: 1 });
      expect(
        (
          await runScript(
            "verify-restoration.sh",
            ["--env", "local", "--db-url", pgUrl],
            { ...env, PSQL_BIN: toShellPath(badRlsShims.psqlPath) },
          )
        ).status,
      ).toBe(5);

      unlinkSync(path.join(storageOut, "storage/issue-attachments/repo-1/issue-9/spec.txt"));
      expect((await runScript("verify-backup.sh", ["--backup-dir", toShellPath(storageOut)], env)).status).toBe(5);
    },
    60000,
  );

  it(
    "executes end-to-end recovery exercise orchestrator with real timing output",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));
      const state: MockServerState = {
        buckets: new Map([
          [
            "recruitment-resumes",
            { id: "recruitment-resumes", name: "recruitment-resumes", public: false, file_size_limit: 5242880 },
          ],
          [
            "issue-attachments",
            { id: "issue-attachments", name: "issue-attachments", public: false, file_size_limit: 10485760 },
          ],
          [
            "event-gallery-media",
            { id: "event-gallery-media", name: "event-gallery-media", public: false, file_size_limit: 10485760 },
          ],
        ]),
        objects: new Map([
          [
            "recruitment-resumes/user-2/cycle-1/cv.pdf",
            {
              bucket: "recruitment-resumes",
              path: "user-2/cycle-1/cv.pdf",
              body: Buffer.from("%PDF-1.4 cv"),
              mime: "application/pdf",
            },
          ],
        ]),
        healthStatus: 200,
        rootStatus: 200,
      };
      const mockUrl = await startMockSupabaseServer(state);
      const pgUrl = `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`;
      const env = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
        SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL,
        TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL,
      };

      const workDir = path.join(dir, "drill-work");
      const [drillRes, dbOnlyDrillRes] = await Promise.all([
        runScript(
          "run-recovery-exercise.sh",
          [
            "--env",
            "local",
            "--source-db-url",
            pgUrl,
            "--target-db-url",
            pgUrl,
            "--source-supabase-url",
            mockUrl,
            "--target-supabase-url",
            mockUrl,
            "--app-url",
            mockUrl,
            "--expected-min-migrations",
            "70",
            "--work-dir",
            toShellPath(workDir),
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          env,
          60000,
        ),
        runScript(
          "run-recovery-exercise.sh",
          [
            "--env",
            "local",
            "--source-db-url",
            pgUrl,
            "--target-db-url",
            pgUrl,
            "--skip-storage",
            "--work-dir",
            toShellPath(path.join(dir, "drill-db-only")),
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          { ...env, SUPABASE_URL: "http://127.0.0.1:1" },
          60000,
        ),
      ]);
      expect(drillRes.status).toBe(0);
      expect(drillRes.stdout).toMatch(/Exercise drill-local-.* succeeded/);
      expect(dbOnlyDrillRes.status).toBe(0);

      state.healthStatus = 503;
      expect(
        (
          await runScript(
            "verify-restoration.sh",
            ["--env", "local", "--app-url", mockUrl],
            env,
          )
        ).status,
      ).toBe(6);
    },
    90000,
  );

  it(
    "enforces libpq host guards, single-transaction/ACL restore, DB baseline checks, public bucket rejection, and key isolation",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));
      const plainOut = path.join(dir, "db-plain");
      const pgUrl = `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`;
      const baseEnv = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
      };

      const plainBackupRes = await runScript(
        "backup-database.sh",
        ["--env", "local", "--db-url", pgUrl, "--format", "plain", "--output-dir", toShellPath(plainOut)],
        baseEnv,
      );
      expect(plainBackupRes.status).toBe(0);

      const plainRestoreRes = await runScript(
        "restore-database.sh",
        [
          "--env",
          "local",
          "--backup-dir",
          toShellPath(plainOut),
          "--target-db-url",
          pgUrl,
          "--confirm",
          "RESTORE",
          "--non-interactive",
        ],
        baseEnv,
      );
      expect(plainRestoreRes.status).toBe(0);

      const calls = readFileSync(shims.logFile, "utf8");
      expect(calls).not.toContain(TEST_DB_CREDENTIAL);
      expect(calls).toContain("--clean --if-exists --no-owner");
      expect(calls).toContain("--single-transaction");
      expect(calls).not.toContain("--no-privileges");

      // libpq bypass guards & verification prerequisite checks
      const [
        hostOverrideRes,
        hostaddrOverrideRes,
        multiHostRes,
        pgHostEnvRes,
        missingStorageVerifyDirRes,
        badPrivRes,
        rowRegressionRes,
      ] = await Promise.all([
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(plainOut),
            "--target-db-url",
            `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres?host=db.prod.example`,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          baseEnv,
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(plainOut),
            "--target-db-url",
            `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres?hostaddr=198.51.100.1`,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          baseEnv,
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(plainOut),
            "--target-db-url",
            `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1,db.staging.example:5432/postgres`,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          baseEnv,
        ),
        runScript(
          "restore-database.sh",
          [
            "--env",
            "local",
            "--backup-dir",
            toShellPath(plainOut),
            "--target-db-url",
            pgUrl,
            "--confirm",
            "RESTORE",
            "--non-interactive",
          ],
          { ...baseEnv, PGHOST: "db.prod.example" },
        ),
        runScript(
          "verify-restoration.sh",
          ["--env", "local", "--db-url", pgUrl, "--verify-checksums"],
          baseEnv,
        ),
        runScript(
          "verify-restoration.sh",
          ["--env", "local", "--db-url", pgUrl],
          {
            ...baseEnv,
            PSQL_BIN: toShellPath(createMockToolchain(path.join(dir, "priv-bin"), { leakedPrivCount: 1 }).psqlPath),
          },
        ),
        runScript(
          "verify-restoration.sh",
          ["--env", "local", "--db-url", pgUrl, "--backup-dir", toShellPath(plainOut)],
          {
            ...baseEnv,
            PSQL_BIN: toShellPath(
              createMockToolchain(path.join(dir, "reg-bin"), {
                rowCountsCsv:
                  "profiles=2,memberships=8,projects=4,events=3,event_registrations=15,certificates=5,recruitment_applications=6,issues=20,audit_logs=40",
              }).psqlPath,
            ),
          },
        ),
      ]);

      expect(hostOverrideRes.status).toBe(2);
      expect(hostaddrOverrideRes.status).toBe(2);
      expect(multiHostRes.status).toBe(2);
      expect(pgHostEnvRes.status).toBe(2);
      expect(missingStorageVerifyDirRes.status).toBe(2);
      expect(badPrivRes.status).toBe(5);
      expect(rowRegressionRes.status).toBe(5);

      // Storage public target bucket preflight rejection + cross-project key isolation + extra objects check
      const storageState: MockServerState = {
        buckets: new Map([
          ["recruitment-resumes", { id: "recruitment-resumes", name: "recruitment-resumes", public: false }],
        ]),
        objects: new Map([
          [
            "recruitment-resumes/u1/c1/r.pdf",
            { bucket: "recruitment-resumes", path: "u1/c1/r.pdf", body: Buffer.from("pdf"), mime: "application/pdf" },
          ],
        ]),
        healthStatus: 200,
        rootStatus: 200,
      };
      const storageUrl = await startMockSupabaseServer(storageState);
      const storageBackupDir = path.join(dir, "st-backup");

      expect(
        (
          await runScript(
            "backup-storage.sh",
            [
              "--env",
              "local",
              "--supabase-url",
              storageUrl,
              "--buckets",
              "recruitment-resumes",
              "--output-dir",
              toShellPath(storageBackupDir),
            ],
            { ...baseEnv, SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
          )
        ).status,
      ).toBe(0);

      // Cross-project restore without TARGET_SUPABASE_SECRET_KEY must fail with exit 2
      const crossKeyRes = await runScript(
        "restore-storage.sh",
        [
          "--env",
          "local",
          "--backup-dir",
          toShellPath(storageBackupDir),
          "--target-url",
          "http://127.0.0.1:59999",
          "--confirm",
          "RESTORE",
          "--non-interactive",
        ],
        { ...baseEnv, SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL, SUPABASE_URL: storageUrl },
      );
      expect(crossKeyRes.status).toBe(2);

      // Target bucket flipped to public=true BEFORE restore must be rejected with exit 5 before uploads
      storageState.objects.clear();
      storageState.buckets.get("recruitment-resumes")!.public = true;
      const publicTargetRes = await runScript(
        "restore-storage.sh",
        [
          "--env",
          "local",
          "--backup-dir",
          toShellPath(storageBackupDir),
          "--target-url",
          storageUrl,
          "--confirm",
          "RESTORE",
          "--non-interactive",
        ],
        { ...baseEnv, TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
      );
      expect(publicTargetRes.status).toBe(5);
      expect(storageState.objects.size).toBe(0);

      // Restore to private bucket, then add an unexpected extra file and verify failure (exit 5)
      storageState.buckets.get("recruitment-resumes")!.public = false;
      expect(
        (
          await runScript(
            "restore-storage.sh",
            [
              "--env",
              "local",
              "--backup-dir",
              toShellPath(storageBackupDir),
              "--target-url",
              storageUrl,
              "--confirm",
              "RESTORE",
              "--non-interactive",
            ],
            { ...baseEnv, TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
          )
        ).status,
      ).toBe(0);

      storageState.objects.set("recruitment-resumes/u1/c1/stale-extra.pdf", {
        bucket: "recruitment-resumes",
        path: "u1/c1/stale-extra.pdf",
        body: Buffer.from("stale"),
        mime: "application/pdf",
      });
      const extraObjectRes = await runScript(
        "verify-restoration.sh",
        [
          "--env",
          "local",
          "--supabase-url",
          storageUrl,
          "--storage-dir",
          toShellPath(storageBackupDir),
          "--verify-checksums",
        ],
        { ...baseEnv, TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
      );
      expect(extraObjectRes.status).toBe(5);
      expect(extraObjectRes.stderr).toMatch(/extra object/i);
    },
    90000,
  );

  it(
    "prevents Storage pagination skips when an earlier key is deleted between pages",
    async () => {
      const dir = createTempDir();
      let deletedBetweenPages = false;
      let restoreOnDownload = true;
      const keys = ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"];
      const makeObjects = () =>
        new Map(
          keys.map((name) => [
            `issue-attachments/${name}`,
            { bucket: "issue-attachments", path: name, body: Buffer.from(`content-${name}`), mime: "text/plain" },
          ]),
        );

      const state: MockServerState = {
        buckets: new Map([["issue-attachments", { id: "issue-attachments", name: "issue-attachments", public: false }]]),
        objects: makeObjects(),
        healthStatus: 200,
        rootStatus: 200,
        onListCall: ({ bucketId, offset, state: srv }) => {
          if (bucketId === "issue-attachments" && offset > 0 && !deletedBetweenPages) {
            deletedBetweenPages = true;
            // Delete a.txt between page 1 and page 2 so surviving keys shift left past offset=3.
            srv.objects.delete("issue-attachments/a.txt");
          }
        },
        onObjectGet: ({ key, state: srv }) => {
          if (restoreOnDownload && key === "issue-attachments/a.txt" && !srv.objects.has(key)) {
            srv.objects.set(key, {
              bucket: "issue-attachments",
              path: "a.txt",
              body: Buffer.from("content-a.txt"),
              mime: "text/plain",
            });
          }
        },
      };
      const url = await startMockSupabaseServer(state);

      // Case 1: a.txt deleted mid-pagination then recreated before download -> rewind captures ALL 5 keys including d.txt/e.txt.
      const storageCompleteDir = path.join(dir, "paged-complete");
      const completeRes = await runScript(
        "backup-storage.sh",
        [
          "--env",
          "local",
          "--supabase-url",
          url,
          "--buckets",
          "issue-attachments",
          "--output-dir",
          toShellPath(storageCompleteDir),
        ],
        { SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL, STORAGE_LIST_PAGE_SIZE: "3" },
      );
      expect(deletedBetweenPages).toBe(true);
      expect(completeRes.status).toBe(0);
      const manifest = JSON.parse(readFileSync(path.join(storageCompleteDir, "storage-manifest.json"), "utf8")) as {
        object_count: number;
        objects: Array<{ path: string }>;
      };
      expect(manifest.object_count).toBe(5);
      expect(manifest.objects.map((o) => o.path).sort()).toEqual(["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"]);

      // Case 2: if deleted object remains absent when downloaded, backup fails explicitly rather than silently truncating.
      deletedBetweenPages = false;
      restoreOnDownload = false;
      state.objects = makeObjects();
      const backupFailRes = await runScript(
        "backup-storage.sh",
        [
          "--env",
          "local",
          "--supabase-url",
          url,
          "--buckets",
          "issue-attachments",
          "--output-dir",
          toShellPath(path.join(dir, "paged-fail")),
        ],
        { SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL, STORAGE_LIST_PAGE_SIZE: "3" },
      );
      expect(backupFailRes.status).toBe(6);
    },
    60000,
  );

  it(
    "preserves :80/query password/dbname in libpq URIs, derives baselines from dump snapshot, handles /tenant base paths, and enforces strict Storage validation",
    async () => {
      const dir = createTempDir();

      // 1. inspect-pg-uri via --stdin: preserve :80, decode /recovery%2Ddb without double-encoding, keep '+' in ?password= and %20 in query params
      const pgpassFile = path.join(dir, "test.pgpass");
      const { execFileSync: execSyncLocal } = await import("node:child_process");
      const helperScript = toShellPath(path.join(BACKUP_SCRIPTS_DIR, "lib/storage-helper.mjs"));
      const uriOut = execSyncLocal(
        process.execPath,
        [helperScript, "inspect-pg-uri", "--stdin", "--pgpass-out", pgpassFile, "--skip-env-check"],
        {
          encoding: "utf8",
          input:
            "postgresql://postgres:stale-pw@127.0.0.1:80/recovery%2Ddb?password=a+b&options=-c%20statement_timeout%3D5000+1&sslmode=prefer",
        },
      ).trim();
      const [effHost, effPath, displayUri, passwordlessUri, hasPw] = uriOut.split("\t");
      expect(effHost).toBe("127.0.0.1");
      expect(effPath).toBe("/recovery-db");
      expect(displayUri).toBe("postgresql://127.0.0.1:80/recovery-db");
      expect(passwordlessUri).toBe(
        "postgresql://postgres@127.0.0.1:80/recovery-db?options=-c%20statement_timeout%3D5000+1&sslmode=prefer",
      );
      expect(hasPw).toBe("1");
      expect(readFileSync(pgpassFile, "utf8").trim()).toBe("127.0.0.1:80:recovery-db:postgres:a+b");

      // Also verify ?dbname= override updates path cleanly without double-encoding & without URLSearchParams mangling
      const dbnameUriOut = execSyncLocal(
        process.execPath,
        [helperScript, "inspect-pg-uri", "--stdin", "--pgpass-out", pgpassFile, "--skip-env-check"],
        {
          encoding: "utf8",
          input: "postgresql://postgres:pw@127.0.0.1:5432/staging?dbname=recovery%2Dclone&sslmode=require",
        },
      ).trim();
      expect(dbnameUriOut.split("\t")[1]).toBe("/recovery-clone");
      expect(dbnameUriOut.split("\t")[3]).toBe("postgresql://postgres@127.0.0.1:5432/recovery-clone?sslmode=require");
      expect(readFileSync(pgpassFile, "utf8").trim()).toBe("127.0.0.1:5432:recovery-clone:postgres:pw");

      // ?dbname=production must be blocked by production target guard even when URI path is /staging
      const shims = createMockToolchain(path.join(dir, "bin"), {
        migrationsCount: 72,
        rowCountsCsv: DEFAULT_ROW_COUNTS,
      });
      const baseEnv = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
      };
      const dbDir = path.join(dir, "snap-db");
      expect(
        (
          await runScript(
            "backup-database.sh",
            [
              "--env",
              "local",
              "--db-url",
              `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`,
              "--output-dir",
              toShellPath(dbDir),
            ],
            baseEnv,
          )
        ).status,
      ).toBe(0);

      const prodDbnameRes = await runScript(
        "restore-database.sh",
        [
          "--env",
          "local",
          "--backup-dir",
          toShellPath(dbDir),
          "--target-db-url",
          `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/staging?dbname=production`,
          "--confirm",
          "RESTORE",
          "--non-interactive",
        ],
        baseEnv,
      );
      expect(prodDbnameRes.status).toBe(3);

      // 1b. Never pass DB or PRODUCTION_DATABASE_URL credentials via node argv (stdin-only inspection)
      const spyLog = toShellPath(path.join(dir, "node-argv.log"));
      const nodeSpyPath = path.join(dir, "node-spy.sh");
      const realNodeShell = toShellPath(process.execPath);
      writeFileSync(
        nodeSpyPath,
        `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${spyLog}"
exec "${realNodeShell}" "$@"
`,
        "utf8",
      );
      chmodSync(nodeSpyPath, 0o755);
      const prodSecret = "super-secret-prod-pass-xyz";
      const argvSafetyRes = await runScript(
        "restore-database.sh",
        [
          "--env",
          "local",
          "--backup-dir",
          toShellPath(dbDir),
          "--target-db-url",
          `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`,
          "--confirm",
          "RESTORE",
          "--non-interactive",
        ],
        {
          ...baseEnv,
          NODE_BIN: toShellPath(nodeSpyPath),
          PRODUCTION_DATABASE_URL: `postgresql://postgres:${prodSecret}@db.myclub.supabase.co:5432/postgres`,
        },
      );
      expect(argvSafetyRes.status).toBe(0);
      const spyArgs = readFileSync(spyLog, "utf8");
      expect(spyArgs).not.toContain(prodSecret);
      expect(spyArgs).not.toContain(TEST_DB_CREDENTIAL);
      expect(spyArgs).toContain("--stdin");

      // 2. Snapshot isolation: live psql returning DIFFERENT post-dump counts (99 / 999) must NOT overwrite archive counts (72 / 12)
      const skewedPsqlShims = createMockToolchain(path.join(dir, "skew-bin"), {
        migrationsCount: 99,
        rowCountsCsv:
          "profiles=999,memberships=8,projects=4,events=3,event_registrations=15,certificates=5,recruitment_applications=6,issues=20,audit_logs=40",
      });
      const snapOnlyDir = path.join(dir, "snap-isolated");
      const snapRes = await runScript(
        "backup-database.sh",
        [
          "--env",
          "local",
          "--db-url",
          `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`,
          "--output-dir",
          toShellPath(snapOnlyDir),
        ],
        {
          PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
          PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
          PSQL_BIN: toShellPath(skewedPsqlShims.psqlPath),
        },
      );
      expect(snapRes.status).toBe(0);
      const snapMeta = JSON.parse(readFileSync(path.join(snapOnlyDir, "metadata.json"), "utf8")) as {
        schema_migrations_count: number | null;
        table_counts: Record<string, number> | null;
      };
      expect(snapMeta.schema_migrations_count).toBe(72);
      expect(snapMeta.table_counts?.profiles).toBe(12);

      // 3. inspect-db-metadata sentinel: null schema_migrations_count preserves table_counts column so verify-restoration still catches regression
      const metaPath = path.join(snapOnlyDir, "metadata.json");
      const rawMeta = JSON.parse(readFileSync(metaPath, "utf8")) as Record<string, unknown>;
      rawMeta.schema_migrations_count = null;
      writeFileSync(metaPath, `${JSON.stringify(rawMeta, null, 2)}\n`, "utf8");
      const regWithNullMigRes = await runScript(
        "verify-restoration.sh",
        [
          "--env",
          "local",
          "--db-url",
          `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`,
          "--no-storage",
          "--backup-dir",
          toShellPath(snapOnlyDir),
        ],
        {
          PSQL_BIN: toShellPath(
            createMockToolchain(path.join(dir, "reg-null-mig"), {
              rowCountsCsv:
                "profiles=1,memberships=8,projects=4,events=3,event_registrations=15,certificates=5,recruitment_applications=6,issues=20,audit_logs=40",
            }).psqlPath,
          ),
        },
      );
      expect(regWithNullMigRes.status).toBe(5);
      expect(regWithNullMigRes.stderr).toMatch(/row-count regression/i);

      // 4. Storage reverse-proxy /tenant base path preserved across backup -> restore -> verify
      const tenantState: MockServerState = {
        basePath: "/tenant",
        buckets: new Map([
          ["issue-attachments", { id: "issue-attachments", name: "issue-attachments", public: false }],
        ]),
        objects: new Map([
          [
            "issue-attachments/repo/issue/file.txt",
            {
              bucket: "issue-attachments",
              path: "repo/issue/file.txt",
              body: Buffer.from("tenant-proxy-payload"),
              mime: "text/plain",
            },
          ],
        ]),
        healthStatus: 200,
        rootStatus: 200,
      };
      const tenantOrigin = await startMockSupabaseServer(tenantState);
      const tenantBaseUrl = `${tenantOrigin}/tenant`;
      const tenantBackupDir = path.join(dir, "tenant-storage");
      expect(
        (
          await runScript(
            "backup-storage.sh",
            [
              "--env",
              "local",
              "--supabase-url",
              tenantBaseUrl,
              "--buckets",
              "issue-attachments",
              "--output-dir",
              toShellPath(tenantBackupDir),
            ],
            { SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
          )
        ).status,
      ).toBe(0);

      // Backup manifest must record created_at_utc >= backup_started_at_utc
      const tManifest = JSON.parse(readFileSync(path.join(tenantBackupDir, "storage-manifest.json"), "utf8")) as {
        backup_started_at_utc: string;
        created_at_utc: string;
      };
      expect(Date.parse(tManifest.created_at_utc)).toBeGreaterThanOrEqual(Date.parse(tManifest.backup_started_at_utc));

      tenantState.objects.clear();
      expect(
        (
          await runScript(
            "restore-storage.sh",
            [
              "--env",
              "local",
              "--backup-dir",
              toShellPath(tenantBackupDir),
              "--target-url",
              tenantBaseUrl,
              "--confirm",
              "RESTORE",
              "--non-interactive",
            ],
            { TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
          )
        ).status,
      ).toBe(0);

      expect(
        (
          await runScript(
            "verify-restoration.sh",
            [
              "--env",
              "local",
              "--supabase-url",
              tenantBaseUrl,
              "--storage-dir",
              toShellPath(tenantBackupDir),
              "--verify-checksums",
            ],
            { TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
          )
        ).status,
      ).toBe(0);

      // 5. Reject manifest objects referencing undeclared buckets & never create partial buckets when another bucket is public
      const badBucketManifestPath = path.join(tenantBackupDir, "storage-manifest.json");
      const origManifestRaw = readFileSync(badBucketManifestPath, "utf8");
      const parsedM = JSON.parse(origManifestRaw) as {
        buckets: Array<{ id: string }>;
        objects: Array<{ bucket: string; path: string }>;
      };
      parsedM.objects[0].bucket = "undeclared-bucket";
      writeFileSync(badBucketManifestPath, `${JSON.stringify(parsedM, null, 2)}\n`, "utf8");
      const undeclaredRes = await runScript(
        "verify-backup.sh",
        ["--backup-dir", toShellPath(tenantBackupDir), "--require-type", "storage"],
        {},
      );
      expect(undeclaredRes.status).toBe(5);
      expect(undeclaredRes.stderr).toMatch(/undeclared bucket|mismatch/i);

      // Restore valid manifest into a target where first bucket is missing & second bucket is public -> NO new bucket created
      const twoBucketDir = path.join(dir, "two-bucket");
      const obj1Rel = "storage/missing-bucket/doc.txt";
      mkdirSync(path.join(twoBucketDir, "storage/missing-bucket"), { recursive: true });
      mkdirSync(path.join(twoBucketDir, "storage/public-existing"), { recursive: true });
      const b1 = Buffer.from("one");
      const b2 = Buffer.from("two");
      writeFileSync(path.join(twoBucketDir, obj1Rel), b1);
      writeFileSync(path.join(twoBucketDir, "storage/public-existing/doc2.txt"), b2);
      const manifest2 = {
        schema_version: 2,
        backup_type: "storage",
        backup_id: "two-bucket",
        backup_started_at_utc: "2026-12-09T12:00:00Z",
        created_at_utc: "2026-12-09T12:00:01Z",
        target_env: "local",
        supabase_url_redacted: tenantBaseUrl,
        bucket_count: 2,
        object_count: 2,
        total_bytes: 6,
        buckets: [
          { id: "missing-bucket", public: false, file_size_limit: null, allowed_mime_types: null },
          { id: "public-existing", public: false, file_size_limit: null, allowed_mime_types: null },
        ],
        objects: [
          { bucket: "missing-bucket", path: "doc.txt", relative_file: obj1Rel, size_bytes: 3, sha256: sha256Hex(b1), mime_type: "text/plain" },
          {
            bucket: "public-existing",
            path: "doc2.txt",
            relative_file: "storage/public-existing/doc2.txt",
            size_bytes: 3,
            sha256: sha256Hex(b2),
            mime_type: "text/plain",
          },
        ],
      };
      const manifest2Text = `${JSON.stringify(manifest2, null, 2)}\n`;
      writeFileSync(path.join(twoBucketDir, "storage-manifest.json"), manifest2Text, "utf8");
      writeFileSync(
        path.join(twoBucketDir, "SHA256SUMS"),
        [
          `${sha256Hex(manifest2Text)}  storage-manifest.json`,
          `${sha256Hex(b1)}  storage/missing-bucket/doc.txt`,
          `${sha256Hex(b2)}  storage/public-existing/doc2.txt`,
        ].join("\n") + "\n",
        "utf8",
      );
      const twoBucketState: MockServerState = {
        buckets: new Map([["public-existing", { id: "public-existing", name: "public-existing", public: true }]]),
        objects: new Map(),
        healthStatus: 200,
        rootStatus: 200,
      };
      const twoBucketUrl = await startMockSupabaseServer(twoBucketState);
      const preflightOrderRes = await runScript(
        "restore-storage.sh",
        [
          "--env",
          "local",
          "--backup-dir",
          toShellPath(twoBucketDir),
          "--target-url",
          twoBucketUrl,
          "--confirm",
          "RESTORE",
          "--non-interactive",
        ],
        { TARGET_SUPABASE_SECRET_KEY: TEST_STORAGE_CREDENTIAL },
      );
      expect(preflightOrderRes.status).toBe(5);
      expect(twoBucketState.buckets.has("missing-bucket")).toBe(false);
    },
    90000,
  );
});
