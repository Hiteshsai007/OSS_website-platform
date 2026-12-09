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
  logFile?: string;
}

function createMockToolchain(binDir: string, options: ShimOptions = {}) {
  mkdirSync(binDir, { recursive: true });
  const logFile = options.logFile ? toShellPath(options.logFile) : toShellPath(path.join(binDir, "calls.log"));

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
  printf 'PGDMP-MOCK-ARCHIVE\\nCREATE TABLE public.profiles ();\\n' > "$out_file"
else
  printf -- '-- Mock SQL Dump\\nSET client_encoding = '\''UTF8'\'';\\nCREATE TABLE public.profiles (id uuid primary key);\\n' > "$out_file"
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
for arg in "$@"; do
  case "$arg" in
    --list) list_mode=1 ;;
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
    printf '${options.migrationsCount ?? 73}\\n'
    ;;
  *"pg_tables"*)
    printf '${options.coreTableCount ?? 9}\\n'
    ;;
  *"public.profiles"*)
    printf 'profiles=12,memberships=8,projects=4,events=3,audit_logs=40\\n'
    ;;
  *"pg_constraint"*)
    printf '${options.invalidFkCount ?? 0}\\n'
    ;;
  *"relrowsecurity"*)
    printf '${options.missingRlsCount ?? 0}\\n'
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

function runScript(
  scriptName: string,
  args: string[],
  envOverrides: Record<string, string | undefined> = {},
  timeoutMs = 45000,
): Promise<ScriptResult> {
  const scriptPath = toShellPath(path.join(BACKUP_SCRIPTS_DIR, scriptName));
  const mergedEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) {
      delete mergedEnv[k];
    } else {
      mergedEnv[k] = v;
    }
  }
  mergedEnv.NODE_BIN = process.execPath;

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
  buckets: Map<string, MockBucketRecord>;
  objects: Map<string, { bucket: string; path: string; body: Buffer; mime: string }>;
  healthStatus: number;
  rootStatus: number;
  forceDownload404ForPath?: string;
}

async function startMockSupabaseServer(state: MockServerState): Promise<string> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const reqUrl = req.url ?? "/";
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
        const { prefix = "" } = JSON.parse(rawBody.toString("utf8")) as { prefix?: string };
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

        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(Array.from(entries.values())));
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
    "refuses to overwrite an existing backup destination and never leaks secrets",
    async () => {
      const dir = createTempDir();
      const shims = createMockToolchain(path.join(dir, "bin"));
      const dbOut = path.join(dir, "db-fixed");
      const env = {
        PG_DUMP_BIN: toShellPath(shims.pgDumpPath),
        PG_RESTORE_BIN: toShellPath(shims.pgRestorePath),
        PSQL_BIN: toShellPath(shims.psqlPath),
      };
      const pgUrl = `postgresql://postgres:${TEST_DB_CREDENTIAL}@127.0.0.1:54322/postgres`;

      const first = await runScript(
        "backup-database.sh",
        ["--env", "local", "--db-url", pgUrl, "--output-dir", toShellPath(dbOut)],
        env,
      );
      expect(first.status).toBe(0);
      expect(first.combined).not.toContain(TEST_DB_CREDENTIAL);
      expect(readFileSync(path.join(dbOut, "metadata.json"), "utf8")).not.toContain(TEST_DB_CREDENTIAL);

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

      const [checksumFail, restoreBlocked, corruptVerify, missingArtifact, nonexistentDir] = await Promise.all([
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
      ]);

      expect(checksumFail.status).toBe(5);
      expect(checksumFail.stderr).toMatch(/checksum mismatch/i);
      expect(restoreBlocked.status).toBe(5);
      expect(corruptVerify.status).toBe(5);
      expect(corruptVerify.stderr).toMatch(/corrupt/i);
      expect(missingArtifact.status).toBe(5);
      expect(nonexistentDir.status).toBe(5);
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
      const drillRes = await runScript(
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
        45000,
      );
      expect(drillRes.status).toBe(0);
      expect(drillRes.stdout).toMatch(/Exercise drill-local-.* succeeded/);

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
    60000,
  );
});
