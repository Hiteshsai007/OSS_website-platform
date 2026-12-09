#!/usr/bin/env node
/**
 * JSON metadata & Supabase Storage REST helper for scripts/backup/*.sh.
 * Never logs or writes secret keys or raw database credentials.
 */
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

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

async function listBucketObjects(baseUrl, secretKey, bucketId, prefix = "") {
  const collected = [];
  const limit = 100;
  let offset = 0;

  while (true) {
    const { response, json, text } = await fetchJson(
      `${baseUrl}/storage/v1/object/list/${encodeURIComponent(bucketId)}`,
      {
        method: "POST",
        headers: authHeaders(secretKey, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          prefix,
          limit,
          offset,
          sortBy: { column: "name", order: "asc" },
        }),
      },
    );
    if (!response.ok || !Array.isArray(json)) {
      throw new Error(
        `Failed listing bucket '${bucketId}' prefix '${prefix}' (HTTP ${response.status}): ${text.slice(0, 200)}`,
      );
    }
    for (const entry of json) {
      if (!entry || typeof entry.name !== "string") continue;
      const joined = prefix ? `${prefix.replace(/\/+$/, "")}/${entry.name}` : entry.name;
      // Supabase Storage returns id=null for virtual folder prefixes.
      if (entry.id === null || entry.id === undefined) {
        const nested = await listBucketObjects(baseUrl, secretKey, bucketId, joined);
        collected.push(...nested);
      } else {
        const cleanPath = normalizeObjectPath(joined);
        collected.push({
          bucket: bucketId,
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
    if (json.length < limit) break;
    offset += limit;
  }

  return collected;
}

function cmdWriteDbMetadata(args) {
  const outPath = getArg(args, "--out");
  if (!outPath) fail("--out is required", 2);
  const payload = {
    schema_version: 1,
    backup_type: "database",
    backup_id: getArg(args, "--backup-id", ""),
    created_at_utc: getArg(args, "--created-at", ""),
    target_env: getArg(args, "--target-env", ""),
    target_redacted: getArg(args, "--target-redacted", ""),
    format: getArg(args, "--format", "custom"),
    artifact_filename: getArg(args, "--artifact-filename", ""),
    size_bytes: Number(getArg(args, "--size-bytes", "0")),
    sha256: getArg(args, "--sha256", ""),
    tool_version: getArg(args, "--tool-version", ""),
    git_commit: getArg(args, "--git-commit", ""),
    schema_migrations_count:
      getArg(args, "--migrations-count", "") === ""
        ? null
        : Number(getArg(args, "--migrations-count", "0")),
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
  process.stdout.write(`${format}\t${data.artifact_filename}\t${data.sha256.toLowerCase()}\t${data.size_bytes}\n`);
}

async function cmdBackupStorage(args) {
  const baseUrl = (getArg(args, "--supabase-url") || "").replace(/\/+$/, "");
  const secretKey = process.env.SUPABASE_SECRET_KEY || "";
  const targetEnv = getArg(args, "--target-env", "");
  const outputDir = getArg(args, "--output-dir");
  const bucketsRaw = getArg(args, "--buckets", "");
  const createdAt = getArg(args, "--created-at", new Date().toISOString().replace(/\.\d+Z$/, "Z"));
  const backupId = getArg(args, "--backup-id", path.basename(outputDir || "storage-backup"));

  if (!baseUrl || !secretKey || !outputDir || !bucketsRaw) {
    fail("Missing required storage backup configuration.", 2);
  }

  const requestedBuckets = bucketsRaw
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);
  if (requestedBuckets.length === 0) {
    fail("At least one Storage bucket must be specified.", 2);
  }

  const { response: bucketsRes, json: remoteBuckets, text: bucketsErr } = await fetchJson(
    `${baseUrl}/storage/v1/bucket`,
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
      const downloadUrl = `${baseUrl}/storage/v1/object/${encodeURIComponent(bucketId)}/${encodeObjectPath(obj.path)}`;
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

  const manifest = {
    schema_version: 1,
    backup_type: "storage",
    backup_id: backupId,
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

async function cmdVerifyStorageManifest(args) {
  const backupDir = getArg(args, "--backup-dir");
  if (!backupDir) fail("--backup-dir is required", 2);
  const manifestPath = path.join(backupDir, "storage-manifest.json");
  if (!existsSync(manifestPath)) fail(`Missing storage manifest: ${manifestPath}`, 5);

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (err) {
    fail(`Invalid storage-manifest.json: ${err.message}`, 5);
  }
  if (manifest.backup_type !== "storage") fail("Manifest backup_type is not 'storage'.", 5);
  if (!Array.isArray(manifest.buckets) || !Array.isArray(manifest.objects)) {
    fail("Manifest is missing buckets or objects array.", 5);
  }
  if (manifest.objects.length !== manifest.object_count) {
    fail(`Manifest object_count (${manifest.object_count}) does not match objects array (${manifest.objects.length}).`, 5);
  }

  for (const obj of manifest.objects) {
    const cleanPath = normalizeObjectPath(obj.path);
    const rel = path.posix.join("storage", obj.bucket, cleanPath);
    const abs = path.resolve(backupDir, rel);
    if (!existsSync(abs)) {
      fail(`Missing backed-up Storage object file: ${rel}`, 5);
    }
    const size = statSync(abs).size;
    if (size !== obj.size_bytes) {
      fail(`Size mismatch for ${rel}: expected ${obj.size_bytes}, got ${size}`, 5);
    }
    const digest = await sha256File(abs);
    if (digest !== String(obj.sha256 || "").toLowerCase()) {
      fail(`SHA-256 mismatch for ${rel}`, 5);
    }
  }
  process.stdout.write(`${manifest.buckets.length}\t${manifest.objects.length}\t${manifest.total_bytes}\n`);
}

async function cmdRestoreStorage(args) {
  const backupDir = getArg(args, "--backup-dir");
  const baseUrl = (getArg(args, "--target-url") || "").replace(/\/+$/, "");
  const secretKey = process.env.TARGET_SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEY || "";
  if (!backupDir || !baseUrl || !secretKey) {
    fail("Missing required arguments or SUPABASE_SECRET_KEY for Storage restoration.", 2);
  }

  const manifest = JSON.parse(readFileSync(path.join(backupDir, "storage-manifest.json"), "utf8"));
  const { response: bucketsRes, json: remoteBuckets } = await fetchJson(`${baseUrl}/storage/v1/bucket`, {
    headers: authHeaders(secretKey),
  });
  if (!bucketsRes.ok || !Array.isArray(remoteBuckets)) {
    fail(`Failed to query target Storage buckets (HTTP ${bucketsRes.status}).`, 6);
  }
  const existingBuckets = new Set(remoteBuckets.map((b) => b.id ?? b.name));

  for (const bucket of manifest.buckets) {
    if (!existingBuckets.has(bucket.id)) {
      const createRes = await fetch(`${baseUrl}/storage/v1/bucket`, {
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
  }

  let uploaded = 0;
  for (const obj of manifest.objects) {
    const cleanPath = normalizeObjectPath(obj.path);
    const localAbs = path.resolve(backupDir, "storage", obj.bucket, cleanPath);
    const bodyBytes = readFileSync(localAbs);
    const uploadUrl = `${baseUrl}/storage/v1/object/${encodeURIComponent(obj.bucket)}/${encodeObjectPath(cleanPath)}`;
    const res = await fetch(uploadUrl, {
      method: "POST",
      headers: authHeaders(secretKey, {
        "Content-Type": obj.mime_type || "application/octet-stream",
        "x-upsert": "true",
      }),
      body: bodyBytes,
    });
    if (!res.ok) {
      const errBody = await res.text();
      fail(`Failed restoring object '${obj.bucket}/${cleanPath}' (HTTP ${res.status}): ${errBody.slice(0, 200)}`, 6);
    }
    uploaded += 1;
  }
  process.stdout.write(`${manifest.buckets.length}\t${uploaded}\n`);
}

async function cmdVerifyRestoredStorage(args) {
  const baseUrl = (getArg(args, "--supabase-url") || "").replace(/\/+$/, "");
  const secretKey = process.env.TARGET_SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEY || "";
  const storageDir = getArg(args, "--storage-dir", "");
  const verifyChecksums = hasFlag(args, "--verify-checksums");
  const defaultBuckets = (getArg(args, "--buckets", "recruitment-resumes,issue-attachments,event-gallery-media"))
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);

  if (!baseUrl || !secretKey) {
    fail("SUPABASE_URL and SUPABASE_SECRET_KEY are required for Storage verification.", 2);
  }

  const { response: bucketsRes, json: remoteBuckets } = await fetchJson(`${baseUrl}/storage/v1/bucket`, {
    headers: authHeaders(secretKey),
  });
  if (!bucketsRes.ok || !Array.isArray(remoteBuckets)) {
    fail(`Could not list restored Storage buckets (HTTP ${bucketsRes.status}).`, 6);
  }

  const remoteMap = new Map(remoteBuckets.map((b) => [b.id ?? b.name, b]));
  let expectedBuckets = defaultBuckets;
  let manifestObjects = [];

  if (storageDir) {
    const manifestPath = path.join(storageDir, "storage-manifest.json");
    if (!existsSync(manifestPath)) fail(`Missing storage-manifest.json in ${storageDir}`, 5);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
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

    for (const expected of manifestObjects) {
      const key = `${expected.bucket}/${expected.path}`;
      if (!liveObjectsByKey.has(key)) {
        fail(`Missing restored Storage object: ${key}`, 5);
      }
      if (verifyChecksums) {
        const res = await fetch(
          `${baseUrl}/storage/v1/object/${encodeURIComponent(expected.bucket)}/${encodeObjectPath(expected.path)}`,
          { headers: authHeaders(secretKey) },
        );
        if (!res.ok) {
          fail(`Could not read back Storage object '${key}' for checksum verification (HTTP ${res.status}).`, 5);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        const actualSha = createHash("sha256").update(buf).digest("hex").toLowerCase();
        if (actualSha !== String(expected.sha256 || "").toLowerCase()) {
          fail(`Restored Storage object checksum mismatch for '${key}'.`, 5);
        }
      }
    }
  }

  process.stdout.write(`${expectedBuckets.length}\t${manifestObjects.length}\n`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command) fail("Subcommand is required.", 2);

  try {
    switch (command) {
      case "write-db-metadata":
        cmdWriteDbMetadata(args);
        break;
      case "inspect-db-metadata":
        cmdInspectDbMetadata(args);
        break;
      case "backup-storage":
        await cmdBackupStorage(args);
        break;
      case "verify-storage-manifest":
        await cmdVerifyStorageManifest(args);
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
