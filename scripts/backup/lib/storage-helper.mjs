#!/usr/bin/env node
/**
 * JSON metadata, PostgreSQL URI safety parser, & Supabase Storage REST helper
 * for scripts/backup/*.sh. Never logs or writes secrets/passwords to stdout.
 */
import { createHash } from "node:crypto";
import {
  chmodSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const VALID_BUCKET_ID_RE = /^[a-z0-9][a-z0-9._-]{1,62}$/;
const CORE_TABLE_NAMES = [
  "profiles",
  "memberships",
  "projects",
  "events",
  "event_registrations",
  "certificates",
  "recruitment_applications",
  "issues",
  "audit_logs",
];

function fail(message, code = 1) {
  process.stderr.write(`[ERROR] ${message}\n`);
  process.exit(code);
}

function getArg(args, name, fallback = undefined) {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

function hasFlag(args, name) {
  return args.includes(name);
}

function assertValidBucketId(rawId) {
  if (typeof rawId !== "string" || !VALID_BUCKET_ID_RE.test(rawId)) {
    throw new Error(`Invalid Storage bucket identifier '${String(rawId)}'.`);
  }
  return rawId;
}

function assertValidHttpBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid HTTP(S) Supabase URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported Supabase URL scheme '${parsed.protocol}'.`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Supabase base URL must not contain credentials, query params, or fragments.");
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

function buildStorageUrl(baseUrl, relativePath) {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const cleanRelative = relativePath.replace(/^\/+/, "");
  return new URL(cleanRelative, `${normalizedBase}/`).toString();
}

function normalizeObjectPath(rawPath) {
  if (typeof rawPath !== "string" || rawPath.length === 0) {
    throw new Error("Encountered empty Storage object path.");
  }
  const normalized = rawPath.replace(/^\/+/, "");
  if (!normalized || normalized.includes("\0")) {
    throw new Error(`Unsafe Storage object path: ${rawPath}`);
  }
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    throw new Error(`Path traversal segment detected in Storage object path: ${rawPath}`);
  }
  return normalized;
}

function encodeObjectPath(objectPath) {
  return objectPath.split("/").map((part) => encodeURIComponent(part)).join("/");
}

async function sha256File(filePath) {
  return await new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex").toLowerCase()));
    stream.on("error", reject);
  });
}

function authHeaders(secretKey, extra = {}) {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    ...extra,
  };
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { response, text, json };
}

function escapePgPassField(value) {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:");
}

function parsePgConnectionUri(rawUrl, checkEnvOverrides = true) {
  if (!rawUrl || /[\s\r\n]/.test(rawUrl)) {
    throw new Error("PostgreSQL URI is empty or contains whitespace.");
  }
  if (/^<[^>]+>$/.test(rawUrl.trim())) {
    throw new Error("PostgreSQL URI contains an unconfigured placeholder.");
  }

  const schemeMatch = /^(postgres(?:ql)?):\/\/(.*)$/i.exec(rawUrl);
  if (!schemeMatch) {
    throw new Error("PostgreSQL URI must start with postgresql:// or postgres://.");
  }
  const scheme = schemeMatch[1].toLowerCase();
  const rest = schemeMatch[2];
  const hashIdx = rest.indexOf("#");
  if (hashIdx !== -1 && hashIdx + 1 < rest.length) {
    throw new Error("PostgreSQL URI must not contain a fragment identifier.");
  }
  const restNoHash = hashIdx === -1 ? rest : rest.slice(0, hashIdx);
  const qIdx = restNoHash.indexOf("?");
  const restAuthorityAndPath = qIdx === -1 ? restNoHash : restNoHash.slice(0, qIdx);
  const rawQuery = qIdx === -1 ? "" : restNoHash.slice(qIdx + 1);
  const authorityPart = restAuthorityAndPath.split("/", 1)[0];
  const hostSection = authorityPart.includes("@")
    ? authorityPart.slice(authorityPart.lastIndexOf("@") + 1)
    : authorityPart;
  if (!hostSection) {
    throw new Error("PostgreSQL URI is missing a target host.");
  }
  if (hostSection.includes(",")) {
    throw new Error("Refusing multi-host PostgreSQL URI authority; specify a single explicit host.");
  }

  // Extract explicit authority port BEFORE new URL('http://...') strips :80 as HTTP's default.
  let rawPort = "";
  if (hostSection.startsWith("[")) {
    const closeIdx = hostSection.indexOf("]");
    if (closeIdx === -1) {
      throw new Error("Malformed IPv6 PostgreSQL URI host.");
    }
    const afterBracket = hostSection.slice(closeIdx + 1);
    if (afterBracket) {
      if (!/^:\d+$/.test(afterBracket)) {
        throw new Error("Invalid port in PostgreSQL URI.");
      }
      rawPort = afterBracket.slice(1);
    }
  } else if (hostSection.includes(":")) {
    const portCandidate = hostSection.slice(hostSection.lastIndexOf(":") + 1);
    if (portCandidate !== "") {
      if (!/^\d+$/.test(portCandidate)) {
        throw new Error("Invalid port in PostgreSQL URI.");
      }
      rawPort = portCandidate;
    }
  }

  let parsed;
  try {
    parsed = new URL(`http://${restAuthorityAndPath}`);
  } catch {
    throw new Error("Could not parse PostgreSQL connection URI.");
  }

  const authorityHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  let effectivePort = rawPort || parsed.port || "";
  if (effectivePort) {
    const portNum = Number(effectivePort);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new Error(`Invalid PostgreSQL port '${effectivePort}'.`);
    }
  }
  const dbPath = parsed.pathname || "";
  const rawDbPathSegment = dbPath.replace(/^\/+/, "");
  let decodedPathDbName = "";
  if (rawDbPathSegment) {
    try {
      decodedPathDbName = decodeURIComponent(rawDbPathSegment);
    } catch {
      throw new Error("Malformed percent-encoding in PostgreSQL database name.");
    }
  }
  let effectiveDbName = decodedPathDbName;
  const decodedUser = parsed.username ? decodeURIComponent(parsed.username) : "";
  let effectivePassword = parsed.password ? decodeURIComponent(parsed.password) : "";

  const safeRawQueryParts = [];
  if (rawQuery) {
    for (const pair of rawQuery.split("&")) {
      if (!pair) continue;
      const eqIdx = pair.indexOf("=");
      const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
      const rawVal = eqIdx === -1 ? "" : pair.slice(eqIdx + 1);
      let key;
      let val;
      try {
        // libpq treats query params per RFC 3986 percent-encoding, NOT form-urlencoded ('+' stays '+').
        key = decodeURIComponent(rawKey);
        val = decodeURIComponent(rawVal);
      } catch {
        throw new Error("Malformed percent-encoding in PostgreSQL URI query parameter.");
      }
      const lowerKey = key.toLowerCase();
      if (lowerKey === "hostaddr") {
        throw new Error("Refusing PostgreSQL URI with 'hostaddr' override.");
      }
      if (lowerKey === "service") {
        throw new Error("Refusing PostgreSQL URI with 'service' override.");
      }
      if (lowerKey === "host") {
        if (!val || val.includes(",") || val.startsWith("/") || val.toLowerCase() !== authorityHost) {
          throw new Error("Refusing PostgreSQL URI with overriding or multi-host 'host' parameter.");
        }
        continue;
      }
      if (lowerKey === "port") {
        if (!val || !/^\d+$/.test(val) || Number(val) < 1 || Number(val) > 65535) {
          throw new Error("Invalid PostgreSQL 'port' query parameter.");
        }
        effectivePort = val;
        continue;
      }
      if (lowerKey === "dbname") {
        if (!val || /[\s\r\n]/.test(val)) {
          throw new Error("Invalid PostgreSQL 'dbname' query parameter.");
        }
        effectiveDbName = val;
        continue;
      }
      if (lowerKey === "password") {
        effectivePassword = val;
        continue;
      }
      safeRawQueryParts.push(pair);
    }
  }

  const effectiveDbPath = effectiveDbName ? `/${effectiveDbName}` : "";

  if (checkEnvOverrides) {
    const envHostAddr = (process.env.PGHOSTADDR || "").trim();
    const envService = (process.env.PGSERVICE || "").trim();
    const envHost = (process.env.PGHOST || "").trim();
    const envDb = (process.env.PGDATABASE || "").trim();
    if (envHostAddr) {
      throw new Error("Refusing PostgreSQL client execution while PGHOSTADDR is set.");
    }
    if (envService) {
      throw new Error("Refusing PostgreSQL client execution while PGSERVICE is set.");
    }
    if (envHost && envHost.toLowerCase() !== authorityHost) {
      throw new Error("Refusing PostgreSQL client execution with conflicting PGHOST environment override.");
    }
    if (envDb && envDb !== effectiveDbName) {
      throw new Error("Refusing PostgreSQL client execution with conflicting PGDATABASE environment override.");
    }
  }

  const formattedHost = authorityHost.includes(":") ? `[${authorityHost}]` : authorityHost;
  const portSuffix = effectivePort ? `:${effectivePort}` : "";
  const userPrefix = parsed.username ? `${parsed.username}@` : "";
  const encodedDbPath = effectiveDbName ? `/${encodeURIComponent(effectiveDbName)}` : "";
  const safeSearch = safeRawQueryParts.length > 0 ? `?${safeRawQueryParts.join("&")}` : "";

  const passwordlessUri = `${scheme}://${userPrefix}${formattedHost}${portSuffix}${encodedDbPath}${safeSearch}`;
  const displayUri = `${scheme}://${formattedHost}${portSuffix}${encodedDbPath}`;

  let pgpassLine = "";
  if (effectivePassword) {
    pgpassLine = [
      escapePgPassField(authorityHost || "*"),
      escapePgPassField(effectivePort || "*"),
      escapePgPassField(effectiveDbName || "*"),
      escapePgPassField(decodedUser || "*"),
      escapePgPassField(effectivePassword),
    ].join(":");
  }

  return {
    effectiveHost: authorityHost,
    port: effectivePort,
    dbName: effectiveDbName,
    dbPath: effectiveDbPath.toLowerCase(),
    hasPassword: Boolean(effectivePassword),
    pgpassLine,
    passwordlessUri,
    displayUri,
  };
}

function cmdInspectPgUri(args) {
  const url = hasFlag(args, "--stdin") ? readFileSync(0, "utf8").replace(/\r?\n$/, "") : getArg(args, "--url", "");
  const pgpassOut = getArg(args, "--pgpass-out", "");
  const skipEnvCheck = hasFlag(args, "--skip-env-check");
  const info = parsePgConnectionUri(url, !skipEnvCheck);

  if (pgpassOut && info.hasPassword) {
    writeFileSync(pgpassOut, `${info.pgpassLine}\n`, { encoding: "utf8", mode: 0o600 });
    try {
      chmodSync(pgpassOut, 0o600);
    } catch {
      // Ignore chmod failures on filesystems without POSIX bits
    }
  }

  process.stdout.write(
    `${info.effectiveHost}\t${info.dbPath}\t${info.displayUri}\t${info.passwordlessUri}\t${info.hasPassword ? "1" : "0"}\n`,
  );
}

function cmdCompareOrigins(args) {
  const aRaw = getArg(args, "--a", "");
  const bRaw = getArg(args, "--b", "");
  if (!aRaw || !bRaw) process.exit(1);
  try {
    const aNorm = assertValidHttpBaseUrl(aRaw);
    const bNorm = assertValidHttpBaseUrl(bRaw);
    process.exit(aNorm === bNorm ? 0 : 1);
  } catch {
    process.exit(1);
  }
}

async function listBucketObjects(baseUrl, secretKey, bucketId, prefix = "", seenFolders = new Set()) {
  const validBucket = assertValidBucketId(bucketId);
  const rawPageSize = Number(process.env.STORAGE_LIST_PAGE_SIZE || "100");
  const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 2 ? rawPageSize : 100;
  const maxRewinds = 50;

  const collected = [];
  const seenObjectPaths = new Set();
  let offset = 0;
  let anchorName = null;
  let prevWasFull = false;
  let rewinds = 0;

  while (true) {
    const listUrl = buildStorageUrl(baseUrl, `storage/v1/object/list/${encodeURIComponent(validBucket)}`);
    const { response, json, text } = await fetchJson(listUrl, {
      method: "POST",
      headers: authHeaders(secretKey, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        prefix,
        limit: pageSize,
        offset,
        sortBy: { column: "name", order: "asc" },
      }),
    });
    if (!response.ok || !Array.isArray(json)) {
      throw new Error(
        `Failed listing bucket '${validBucket}' prefix '${prefix}' (HTTP ${response.status}): ${text.slice(0, 200)}`,
      );
    }

    if (offset > 0 && anchorName !== null) {
      const gapFromEmpty = json.length === 0 && prevWasFull;
      const gapFromShift = json.length > 0 && typeof json[0]?.name === "string" && json[0].name > anchorName;
      if (gapFromEmpty || gapFromShift) {
        if (rewinds >= maxRewinds) {
          throw new Error(
            `Concurrent deletions prevented complete listing of bucket '${validBucket}' prefix '${prefix}'.`,
          );
        }
        rewinds += 1;
        const stepBack = Math.max(1, Math.floor(pageSize / 2));
        offset = Math.max(0, offset - stepBack);
        if (offset === 0) {
          anchorName = null;
          prevWasFull = false;
        }
        continue;
      }
    }

    for (const entry of json) {
      if (!entry || typeof entry.name !== "string") continue;
      const joined = prefix ? `${prefix.replace(/\/+$/, "")}/${entry.name}` : entry.name;
      // Supabase Storage returns id=null for virtual folder prefixes.
      if (entry.id === null || entry.id === undefined) {
        if (!seenFolders.has(joined)) {
          seenFolders.add(joined);
          const nested = await listBucketObjects(baseUrl, secretKey, validBucket, joined, seenFolders);
          for (const nestedItem of nested) {
            if (!seenObjectPaths.has(nestedItem.path)) {
              seenObjectPaths.add(nestedItem.path);
              collected.push(nestedItem);
            }
          }
        }
      } else {
        const cleanPath = normalizeObjectPath(joined);
        if (!seenObjectPaths.has(cleanPath)) {
          seenObjectPaths.add(cleanPath);
          collected.push({
            bucket: validBucket,
            path: cleanPath,
            id: String(entry.id),
            mime_type:
              entry.metadata && typeof entry.metadata.mimetype === "string"
                ? entry.metadata.mimetype
                : "application/octet-stream",
            expected_size:
              entry.metadata && typeof entry.metadata.size === "number"
                ? entry.metadata.size
                : null,
          });
        }
      }
    }

    if (json.length < pageSize) break;
    anchorName = json[json.length - 1].name;
    prevWasFull = true;
    offset += Math.max(1, json.length - 1);
  }

  return collected;
}

function parseTableCountsCsv(rawCsv) {
  if (!rawCsv) return null;
  const parsed = {};
  for (const pair of rawCsv.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const tableName = trimmed.slice(0, eq).trim();
    const countVal = Number(trimmed.slice(eq + 1).trim());
    if (CORE_TABLE_NAMES.includes(tableName) && Number.isInteger(countVal) && countVal >= 0) {
      parsed[tableName] = countVal;
    }
  }
  return Object.keys(parsed).length === CORE_TABLE_NAMES.length ? parsed : null;
}

function cmdWriteDbMetadata(args) {
  const outPath = getArg(args, "--out");
  if (!outPath) fail("--out is required", 2);
  const createdAt = getArg(args, "--created-at", "");
  const backupStartedAt = getArg(args, "--backup-started-at", "") || createdAt;
  const migrationsRaw = getArg(args, "--migrations-count", "");
  const tableCountsRaw = getArg(args, "--table-counts", "");

  const payload = {
    schema_version: 2,
    backup_type: "database",
    backup_id: getArg(args, "--backup-id", ""),
    backup_started_at_utc: backupStartedAt,
    created_at_utc: createdAt,
    target_env: getArg(args, "--target-env", ""),
    target_redacted: getArg(args, "--target-redacted", ""),
    format: getArg(args, "--format", "custom"),
    artifact_filename: getArg(args, "--artifact-filename", ""),
    size_bytes: Number(getArg(args, "--size-bytes", "0")),
    sha256: getArg(args, "--sha256", ""),
    tool_version: getArg(args, "--tool-version", ""),
    git_commit: getArg(args, "--git-commit", ""),
    schema_migrations_count: migrationsRaw === "" ? null : Number(migrationsRaw),
    table_counts: parseTableCountsCsv(tableCountsRaw),
  };
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function cmdInspectDbMetadata(args) {
  const filePath = getArg(args, "--file");
  if (!filePath || !existsSync(filePath)) fail("Database metadata file is missing.", 5);
  let data;
  try {
    data = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (err) {
    fail(`Invalid database metadata JSON: ${err.message}`, 5);
  }
  if (data.backup_type !== "database") fail("Metadata backup_type is not 'database'.", 5);
  if (typeof data.created_at_utc !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(data.created_at_utc)) {
    fail("Metadata created_at_utc timestamp is missing or malformed.", 5);
  }
  if (typeof data.artifact_filename !== "string" || !data.artifact_filename) {
    fail("Metadata artifact_filename is missing.", 5);
  }
  if (typeof data.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(data.sha256)) {
    fail("Metadata sha256 digest is missing or malformed.", 5);
  }
  if (typeof data.size_bytes !== "number" || !Number.isFinite(data.size_bytes) || data.size_bytes <= 0) {
    fail("Metadata size_bytes must be a positive integer.", 5);
  }
  const format = data.format === "plain" ? "plain" : "custom";
  const migCount =
    typeof data.schema_migrations_count === "number" && Number.isInteger(data.schema_migrations_count)
      ? String(data.schema_migrations_count)
      : "";
  const backupStart =
    typeof data.backup_started_at_utc === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(data.backup_started_at_utc)
      ? data.backup_started_at_utc
      : data.created_at_utc;

  let countsCsv = "";
  if (data.table_counts && typeof data.table_counts === "object") {
    const entries = CORE_TABLE_NAMES.map((tbl) => `${tbl}=${Number(data.table_counts[tbl])}`).filter((s) => !s.endsWith("=NaN"));
    if (entries.length === CORE_TABLE_NAMES.length) {
      countsCsv = entries.join(",");
    }
  }

  const outMig = migCount || "-";
  const outStart = backupStart || "-";
  const outCounts = countsCsv || "-";
  process.stdout.write(
    `${format}\t${data.artifact_filename}\t${data.sha256.toLowerCase()}\t${data.size_bytes}\t${outMig}\t${outStart}\t${outCounts}\n`,
  );
}

async function cmdInspectDbArchive(args) {
  const filePath = getArg(args, "--file", "");
  const format = getArg(args, "--format", "plain");
  if (format !== "stream" && (!filePath || !existsSync(filePath))) {
    process.stdout.write("-\t-\n");
    return;
  }

  const TARGET_COPY_TABLES = new Set([
    "supabase_migrations.schema_migrations",
    ...CORE_TABLE_NAMES.map((tbl) => `public.${tbl}`),
  ]);
  const counts = {};
  const closedTables = new Set();
  let currentTable = null;
  let aborted = false;

  const consumeLines = async (stream) => {
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of rl) {
      if (currentTable !== null) {
        if (line === "\\.") {
          closedTables.add(currentTable);
          currentTable = null;
        } else {
          counts[currentTable] = (counts[currentTable] || 0) + 1;
        }
        continue;
      }
      const m = /^\s*COPY\s+(?:("?)([a-z_][a-z0-9_]*)\1\.)?("?)([a-z_][a-z0-9_]*)\3(?:\s*\([^)]*\))?\s+FROM\s+stdin;\s*$/i.exec(
        line,
      );
      if (m) {
        const schema = (m[2] || "public").toLowerCase();
        const table = m[4].toLowerCase();
        const key = `${schema}.${table}`;
        if (TARGET_COPY_TABLES.has(key)) {
          currentTable = key;
          counts[key] = counts[key] || 0;
        }
      }
    }
  };

  try {
    if (format === "stream") {
      await consumeLines(process.stdin);
    } else {
      await consumeLines(createReadStream(filePath, { encoding: "utf8" }));
    }
  } catch {
    aborted = true;
  }

  if (aborted || currentTable !== null) {
    process.stdout.write("-\t-\n");
    return;
  }

  const migOut = closedTables.has("supabase_migrations.schema_migrations")
    ? String(counts["supabase_migrations.schema_migrations"])
    : "-";
  const allCoreClosed = CORE_TABLE_NAMES.every((tbl) => closedTables.has(`public.${tbl}`));
  const countsOut = allCoreClosed
    ? CORE_TABLE_NAMES.map((tbl) => `${tbl}=${counts[`public.${tbl}`]}`).join(",")
    : "-";
  process.stdout.write(`${migOut}\t${countsOut}\n`);
}

async function cmdBackupStorage(args) {
  const baseUrl = assertValidHttpBaseUrl(getArg(args, "--supabase-url") || "");
  const secretKey = process.env.SUPABASE_SECRET_KEY || "";
  const targetEnv = getArg(args, "--target-env", "");
  const outputDir = getArg(args, "--output-dir");
  const bucketsRaw = getArg(args, "--buckets", "");
  const backupStartedAt = getArg(args, "--backup-started-at", "") || new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const createdAtOverride = getArg(args, "--created-at", "");
  const backupId = getArg(args, "--backup-id", path.basename(outputDir || "storage-backup"));

  if (!baseUrl || !secretKey || !outputDir || !bucketsRaw) {
    fail("Missing required storage backup configuration.", 2);
  }

  const requestedBuckets = bucketsRaw
    .split(",")
    .map((b) => assertValidBucketId(b.trim()))
    .filter(Boolean);
  if (requestedBuckets.length === 0) {
    fail("At least one Storage bucket must be specified.", 2);
  }

  const { response: bucketsRes, json: remoteBuckets, text: bucketsErr } = await fetchJson(
    buildStorageUrl(baseUrl, "storage/v1/bucket"),
    { headers: authHeaders(secretKey) },
  );
  if (!bucketsRes.ok || !Array.isArray(remoteBuckets)) {
    fail(`Failed to list Storage buckets (HTTP ${bucketsRes.status}): ${bucketsErr.slice(0, 200)}`, 6);
  }

  const remoteBucketMap = new Map(remoteBuckets.map((b) => [b.id ?? b.name, b]));
  const bucketRecords = [];
  const manifestObjects = [];
  let totalBytes = 0;

  for (const bucketId of requestedBuckets) {
    const remoteBucket = remoteBucketMap.get(bucketId);
    if (!remoteBucket) {
      fail(`Required Storage bucket '${bucketId}' was not found on target project.`, 6);
    }
    bucketRecords.push({
      id: bucketId,
      public: Boolean(remoteBucket.public),
      file_size_limit: remoteBucket.file_size_limit ?? null,
      allowed_mime_types: remoteBucket.allowed_mime_types ?? null,
    });

    const objects = await listBucketObjects(baseUrl, secretKey, bucketId);
    for (const obj of objects) {
      const downloadUrl = buildStorageUrl(
        baseUrl,
        `storage/v1/object/${encodeURIComponent(bucketId)}/${encodeObjectPath(obj.path)}`,
      );
      const res = await fetch(downloadUrl, { headers: authHeaders(secretKey) });
      if (!res.ok || !res.body) {
        fail(`Failed to download '${bucketId}/${obj.path}' (HTTP ${res.status}).`, 6);
      }
      const localRel = path.posix.join("storage", bucketId, obj.path);
      const localAbs = path.resolve(outputDir, localRel);
      const expectedRoot = path.resolve(outputDir, "storage") + path.sep;
      if (!localAbs.startsWith(expectedRoot)) {
        fail(`Refusing unsafe local Storage path outside backup root: ${localRel}`, 5);
      }
      mkdirSync(path.dirname(localAbs), { recursive: true });
      await pipeline(Readable.fromWeb(res.body), createWriteStream(localAbs));

      const stats = statSync(localAbs);
      const digest = await sha256File(localAbs);
      totalBytes += stats.size;
      manifestObjects.push({
        bucket: bucketId,
        path: obj.path,
        relative_file: localRel,
        size_bytes: stats.size,
        sha256: digest,
        mime_type: obj.mime_type,
      });
    }
  }

  const createdAt = createdAtOverride || new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const manifest = {
    schema_version: 2,
    backup_type: "storage",
    backup_id: backupId,
    backup_started_at_utc: backupStartedAt,
    created_at_utc: createdAt,
    target_env: targetEnv,
    supabase_url_redacted: baseUrl,
    bucket_count: bucketRecords.length,
    object_count: manifestObjects.length,
    total_bytes: totalBytes,
    buckets: bucketRecords,
    objects: manifestObjects,
  };

  const manifestPath = path.join(outputDir, "storage-manifest.json");
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  process.stdout.write(`${bucketRecords.length}\t${manifestObjects.length}\t${totalBytes}\n`);
}

function readAndValidateStorageManifest(backupDir) {
  const manifestPath = path.join(backupDir, "storage-manifest.json");
  if (!existsSync(manifestPath)) fail(`Missing storage manifest: ${manifestPath}`, 5);

  let rawManifest;
  try {
    rawManifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (err) {
    fail(`Invalid storage-manifest.json: ${err.message}`, 5);
  }
  if (rawManifest.backup_type !== "storage") fail("Manifest backup_type is not 'storage'.", 5);
  if (!Array.isArray(rawManifest.buckets) || !Array.isArray(rawManifest.objects)) {
    fail("Manifest is missing buckets or objects array.", 5);
  }
  if (rawManifest.objects.length !== rawManifest.object_count) {
    fail(
      `Manifest object_count (${rawManifest.object_count}) does not match objects array (${rawManifest.objects.length}).`,
      5,
    );
  }

  const buckets = rawManifest.buckets.map((b) => ({
    id: assertValidBucketId(b.id),
    public: Boolean(b.public),
    file_size_limit:
      typeof b.file_size_limit === "number" && Number.isFinite(b.file_size_limit) && b.file_size_limit > 0
        ? b.file_size_limit
        : null,
    allowed_mime_types: Array.isArray(b.allowed_mime_types)
      ? b.allowed_mime_types.filter((m) => typeof m === "string" && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(m))
      : null,
  }));

  const declaredBucketIds = new Set(buckets.map((b) => b.id));
  const objects = rawManifest.objects.map((o) => {
    const objBucket = assertValidBucketId(o.bucket);
    if (!declaredBucketIds.has(objBucket)) {
      fail(`Manifest object references undeclared bucket '${objBucket}'.`, 5);
    }
    return {
      bucket: objBucket,
      path: normalizeObjectPath(o.path),
      size_bytes: Number(o.size_bytes),
      sha256: String(o.sha256 || "").toLowerCase(),
      mime_type:
        typeof o.mime_type === "string" && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(o.mime_type)
          ? o.mime_type
          : "application/octet-stream",
    };
  });

  return {
    supabase_url_redacted:
      typeof rawManifest.supabase_url_redacted === "string" ? rawManifest.supabase_url_redacted : "",
    total_bytes: Number(rawManifest.total_bytes || 0),
    buckets,
    objects,
  };
}

async function cmdVerifyStorageManifest(args) {
  const backupDir = getArg(args, "--backup-dir");
  if (!backupDir) fail("--backup-dir is required", 2);
  const manifest = readAndValidateStorageManifest(backupDir);
  const emitRelPaths = hasFlag(args, "--list-relpaths");
  const emitAll = hasFlag(args, "--emit-all");

  const relPaths = [];
  for (const obj of manifest.objects) {
    const rel = path.posix.join("storage", obj.bucket, obj.path);
    const abs = path.resolve(backupDir, rel);
    if (!existsSync(abs)) {
      fail(`Missing backed-up Storage object file: ${rel}`, 5);
    }
    const size = statSync(abs).size;
    if (size !== obj.size_bytes) {
      fail(`Size mismatch for ${rel}: expected ${obj.size_bytes}, got ${size}`, 5);
    }
    const digest = await sha256File(abs);
    if (digest !== obj.sha256) {
      fail(`SHA-256 mismatch for ${rel}`, 5);
    }
    relPaths.push(rel);
  }
  if (emitAll) {
    process.stdout.write(`${manifest.buckets.length}\t${manifest.objects.length}\t${manifest.total_bytes}\n`);
    for (const rel of relPaths) {
      process.stdout.write(`${rel}\n`);
    }
  } else if (emitRelPaths) {
    for (const rel of relPaths) {
      process.stdout.write(`${rel}\n`);
    }
  } else {
    process.stdout.write(`${manifest.buckets.length}\t${manifest.objects.length}\t${manifest.total_bytes}\n`);
  }
}

async function cmdRestoreStorage(args) {
  const backupDir = getArg(args, "--backup-dir");
  const baseUrl = assertValidHttpBaseUrl(getArg(args, "--target-url") || "");
  const secretKey = process.env.TARGET_SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEY || "";
  if (!backupDir || !baseUrl || !secretKey) {
    fail("Missing required arguments or target Storage key for restoration.", 2);
  }

  const manifest = readAndValidateStorageManifest(backupDir);
  const bucketsEndpoint = buildStorageUrl(baseUrl, "storage/v1/bucket");
  const { response: bucketsRes, json: remoteBuckets } = await fetchJson(bucketsEndpoint, {
    headers: authHeaders(secretKey),
  });
  if (!bucketsRes.ok || !Array.isArray(remoteBuckets)) {
    fail(`Failed to query target Storage buckets (HTTP ${bucketsRes.status}).`, 6);
  }
  const remoteMap = new Map(remoteBuckets.map((b) => [b.id ?? b.name, b]));

  // Preflight EVERY existing bucket's privacy BEFORE creating missing buckets or uploading files.
  for (const bucket of manifest.buckets) {
    const existingBucket = remoteMap.get(bucket.id);
    if (existingBucket && Boolean(existingBucket.public) !== false) {
      fail(
        `Refusing Storage restore: existing target bucket '${bucket.id}' is public (expected public=false).`,
        5,
      );
    }
  }

  for (const bucket of manifest.buckets) {
    if (remoteMap.has(bucket.id)) continue;

    const createRes = await fetch(bucketsEndpoint, {
      method: "POST",
      headers: authHeaders(secretKey, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        id: bucket.id,
        name: bucket.id,
        public: false,
        file_size_limit: bucket.file_size_limit ?? undefined,
        allowed_mime_types: bucket.allowed_mime_types ?? undefined,
      }),
    });
    if (!createRes.ok) {
      const errBody = await createRes.text();
      fail(`Failed creating target bucket '${bucket.id}' (HTTP ${createRes.status}): ${errBody.slice(0, 200)}`, 6);
    }
  }

  let uploaded = 0;
  for (const obj of manifest.objects) {
    const localAbs = path.resolve(backupDir, "storage", obj.bucket, obj.path);
    const bodyStream = Readable.toWeb(createReadStream(localAbs));
    const uploadUrl = buildStorageUrl(
      baseUrl,
      `storage/v1/object/${encodeURIComponent(obj.bucket)}/${encodeObjectPath(obj.path)}`,
    );
    const res = await fetch(uploadUrl, {
      method: "POST",
      headers: authHeaders(secretKey, {
        "Content-Type": obj.mime_type,
        "x-upsert": "true",
      }),
      body: bodyStream,
      duplex: "half",
    });
    if (!res.ok) {
      const errBody = await res.text();
      fail(`Failed restoring object '${obj.bucket}/${obj.path}' (HTTP ${res.status}): ${errBody.slice(0, 200)}`, 6);
    }
    uploaded += 1;
  }
  process.stdout.write(`${manifest.buckets.length}\t${uploaded}\n`);
}

async function cmdVerifyRestoredStorage(args) {
  const baseUrl = assertValidHttpBaseUrl(getArg(args, "--supabase-url") || "");
  const secretKey = process.env.TARGET_SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEY || "";
  const storageDir = getArg(args, "--storage-dir", "");
  const verifyChecksums = hasFlag(args, "--verify-checksums");
  const defaultBuckets = (getArg(args, "--buckets", "recruitment-resumes,issue-attachments,event-gallery-media"))
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => assertValidBucketId(b));

  if (!baseUrl || !secretKey) {
    fail("Target Supabase URL and secret key are required for Storage verification.", 2);
  }
  if (verifyChecksums && !storageDir) {
    fail("--verify-checksums requires --storage-dir manifest.", 2);
  }

  const bucketsEndpoint = buildStorageUrl(baseUrl, "storage/v1/bucket");
  const { response: bucketsRes, json: remoteBuckets } = await fetchJson(bucketsEndpoint, {
    headers: authHeaders(secretKey),
  });
  if (!bucketsRes.ok || !Array.isArray(remoteBuckets)) {
    fail(`Could not list restored Storage buckets (HTTP ${bucketsRes.status}).`, 6);
  }

  const remoteMap = new Map(remoteBuckets.map((b) => [b.id ?? b.name, b]));
  let expectedBuckets = defaultBuckets;
  let manifestObjects = [];

  if (storageDir) {
    const manifest = readAndValidateStorageManifest(storageDir);
    expectedBuckets = manifest.buckets.map((b) => b.id);
    manifestObjects = manifest.objects;
  }

  for (const bucketId of expectedBuckets) {
    const remoteBucket = remoteMap.get(bucketId);
    if (!remoteBucket) {
      fail(`Expected Storage bucket '${bucketId}' is missing after restoration.`, 5);
    }
    if (Boolean(remoteBucket.public) !== false) {
      fail(`Security check failed: bucket '${bucketId}' must remain private (public=false).`, 5);
    }
  }

  if (storageDir) {
    const liveObjectsByKey = new Set();
    for (const bucketId of expectedBuckets) {
      const liveObjects = await listBucketObjects(baseUrl, secretKey, bucketId);
      for (const item of liveObjects) {
        liveObjectsByKey.add(`${item.bucket}/${item.path}`);
      }
    }

    const expectedKeys = new Set(manifestObjects.map((o) => `${o.bucket}/${o.path}`));
    const extraKeys = Array.from(liveObjectsByKey).filter((k) => !expectedKeys.has(k));
    if (extraKeys.length > 0) {
      fail(
        `Storage parity check failed: found ${extraKeys.length} extra object(s) absent from backup manifest (${extraKeys.slice(0, 5).join(", ")}).`,
        5,
      );
    }

    for (const expected of manifestObjects) {
      const key = `${expected.bucket}/${expected.path}`;
      if (!liveObjectsByKey.has(key)) {
        fail(`Missing restored Storage object: ${key}`, 5);
      }
      if (verifyChecksums) {
        const objUrl = buildStorageUrl(
          baseUrl,
          `storage/v1/object/${encodeURIComponent(expected.bucket)}/${encodeObjectPath(expected.path)}`,
        );
        const res = await fetch(objUrl, { headers: authHeaders(secretKey) });
        if (!res.ok) {
          fail(`Could not read back Storage object '${key}' for checksum verification (HTTP ${res.status}).`, 5);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        const actualSha = createHash("sha256").update(buf).digest("hex").toLowerCase();
        if (actualSha !== expected.sha256) {
          fail(`Restored Storage object checksum mismatch for '${key}'.`, 5);
        }
      }
    }
  }

  process.stdout.write(`${expectedBuckets.length}\t${manifestObjects.length}\n`);
}

function cmdInspectStorageOrigin(args) {
  const backupDir = getArg(args, "--backup-dir", "");
  if (!backupDir) fail("--backup-dir is required", 2);
  const manifest = readAndValidateStorageManifest(backupDir);
  if (!manifest.supabase_url_redacted) {
    process.stdout.write("\n");
    return;
  }
  process.stdout.write(`${assertValidHttpBaseUrl(manifest.supabase_url_redacted)}\n`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command) fail("Subcommand is required.", 2);

  try {
    switch (command) {
      case "inspect-pg-uri":
        cmdInspectPgUri(args);
        break;
      case "compare-origins":
        cmdCompareOrigins(args);
        break;
      case "write-db-metadata":
        cmdWriteDbMetadata(args);
        break;
      case "inspect-db-metadata":
        cmdInspectDbMetadata(args);
        break;
      case "inspect-db-archive":
        await cmdInspectDbArchive(args);
        break;
      case "backup-storage":
        await cmdBackupStorage(args);
        break;
      case "verify-storage-manifest":
        await cmdVerifyStorageManifest(args);
        break;
      case "inspect-storage-origin":
        cmdInspectStorageOrigin(args);
        break;
      case "restore-storage":
        await cmdRestoreStorage(args);
        break;
      case "verify-restored-storage":
        await cmdVerifyRestoredStorage(args);
        break;
      default:
        fail(`Unknown storage-helper command: ${command}`, 2);
    }
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err), 6);
  }
}

await main();
