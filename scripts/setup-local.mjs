#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  linkSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const supabaseCli = "supabase@3.4.0";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const SUPABASE_ENV_KEYS = new Set([
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_JWKS_URL",
  "SUPABASE_SECRET_KEY",
]);
const NO_FOLLOW_FLAG = typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0;

function isNodeErrorWithCode(error, code) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

/**
 * Decodes a single dotenv assignment's value portion, removing matching
 * surrounding quotes, handling double-quote escapes, and stripping trailing
 * unquoted `#` comments.
 */
export function decodeEnvValue(rawValue) {
  const trimmed = (rawValue ?? "").trim();
  if (!trimmed) return "";

  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    let index = 1;
    let unescaped = "";
    while (index < trimmed.length) {
      const ch = trimmed[index];
      if (quote === '"' && ch === "\\" && index + 1 < trimmed.length) {
        const next = trimmed[index + 1];
        if (next === '"' || next === "\\") {
          unescaped += next;
          index += 2;
          continue;
        }
        if (next === "n") {
          unescaped += "\n";
          index += 2;
          continue;
        }
        if (next === "r") {
          unescaped += "\r";
          index += 2;
          continue;
        }
        if (next === "t") {
          unescaped += "\t";
          index += 2;
          continue;
        }
      }
      if (ch === quote) {
        const trailing = trimmed.slice(index + 1).trim();
        if (!trailing || trailing.startsWith("#")) {
          return unescaped;
        }
      }
      unescaped += ch;
      index += 1;
    }
    return trimmed;
  }

  return trimmed.replace(/#.*$/, "").trim();
}

/**
 * Parses a single dotenv-style assignment line, supporting optional `export`
 * prefixes, whitespace around `=`, and quoted/commented values.
 */
export function parseEnvAssignment(rawLine) {
  if (typeof rawLine !== "string") return null;
  const match = rawLine.match(/^[ \t]*(export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=(.*)$/);
  if (!match) return null;
  const [, exportPrefix = "", key, rawValue] = match;
  return {
    exportPrefix,
    key,
    rawValue,
    value: decodeEnvValue(rawValue),
  };
}

/**
 * Parses `KEY=VALUE` output lines (such as `supabase status -o env` or `.env.local`)
 * into an object using last-assignment-wins semantics.
 *
 * @param {string} output
 * @returns {Record<string, string>}
 */
export function parseEnvLines(output) {
  /** @type {Record<string, string>} */
  const values = {};
  for (const rawLine of (output ?? "").split(/\r?\n/)) {
    const parsed = parseEnvAssignment(rawLine);
    if (!parsed) continue;
    values[parsed.key] = parsed.value;
  }
  return values;
}

/**
 * Returns true when an env value (possibly quoted) is blank or an unconfigured
 * `<placeholder>`.
 */
export function isPlaceholderOrEmpty(value) {
  const decoded = decodeEnvValue(value).trim();
  return !decoded || /^<[^>]+>$/.test(decoded);
}

function parseHttpUrl(value) {
  if (isPlaceholderOrEmpty(value)) return null;
  try {
    const parsed = new URL(decodeEnvValue(value).trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getEffectivePort(parsedUrl) {
  if (parsedUrl.port) return parsedUrl.port;
  return parsedUrl.protocol === "https:" ? "443" : "80";
}

function areMatchingSupabaseOrigins(firstUrl, secondUrl) {
  const first = parseHttpUrl(firstUrl);
  const second = parseHttpUrl(secondUrl);
  if (!first || !second) return false;
  if (first.origin === second.origin) return true;
  return (
    first.protocol === second.protocol
    && getEffectivePort(first) === getEffectivePort(second)
    && LOOPBACK_HOSTS.has(first.hostname.toLowerCase())
    && LOOPBACK_HOSTS.has(second.hostname.toLowerCase())
  );
}

export function isLocalSupabaseUrl(url, localApiUrl) {
  return areMatchingSupabaseOrigins(url, localApiUrl);
}

function normalizeComparisonValue(value) {
  return decodeEnvValue(value).trim();
}

/**
 * Validates that Supabase URL and key variables in an env object form a
 * consistent, non-mixed configuration.
 *
 * @param {Record<string, string | undefined>} envValues
 * @param {Record<string, string | undefined>} localReplacements
 */
export function validateEnvConsistency(envValues, localReplacements) {
  const issues = [];
  const pubUrl = normalizeComparisonValue(envValues?.NEXT_PUBLIC_SUPABASE_URL);
  const pubKey = normalizeComparisonValue(envValues?.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const srvUrl = normalizeComparisonValue(envValues?.SUPABASE_URL);
  const srvPubKey = normalizeComparisonValue(envValues?.SUPABASE_PUBLISHABLE_KEY);
  const jwksUrl = normalizeComparisonValue(envValues?.SUPABASE_JWKS_URL);
  const secretKey = normalizeComparisonValue(envValues?.SUPABASE_SECRET_KEY);

  const hasPubUrl = !isPlaceholderOrEmpty(pubUrl);
  const hasPubKey = !isPlaceholderOrEmpty(pubKey);
  const hasSrvUrl = !isPlaceholderOrEmpty(srvUrl);
  const hasSrvPubKey = !isPlaceholderOrEmpty(srvPubKey);
  const hasJwksUrl = !isPlaceholderOrEmpty(jwksUrl);
  const hasSecretKey = !isPlaceholderOrEmpty(secretKey);

  const localUrl = normalizeComparisonValue(localReplacements?.NEXT_PUBLIC_SUPABASE_URL);
  const localPubKey = normalizeComparisonValue(localReplacements?.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const localSecretKey = normalizeComparisonValue(localReplacements?.SUPABASE_SECRET_KEY);

  if (hasPubUrl !== hasPubKey) {
    issues.push(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must both be configured together.",
    );
  }

  if (hasPubUrl && !parseHttpUrl(pubUrl)) {
    issues.push("NEXT_PUBLIC_SUPABASE_URL must be a valid http or https URL.");
  }

  if (!hasPubUrl && !hasPubKey && (hasSrvUrl || hasSrvPubKey || hasJwksUrl || hasSecretKey)) {
    issues.push(
      "Partial Supabase settings are configured without NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    );
  }

  if (hasPubUrl && parseHttpUrl(pubUrl)) {
    const pubIsLocal = isLocalSupabaseUrl(pubUrl, localUrl);

    if (!pubIsLocal) {
      if (hasPubKey && localPubKey && pubKey === localPubKey) {
        issues.push("Hosted NEXT_PUBLIC_SUPABASE_URL cannot be paired with the local publishable key.");
      }
      if (hasSrvPubKey && localPubKey && srvPubKey === localPubKey) {
        issues.push("Hosted NEXT_PUBLIC_SUPABASE_URL cannot be paired with the local SUPABASE_PUBLISHABLE_KEY.");
      }
      if (hasSecretKey && localSecretKey && secretKey === localSecretKey) {
        issues.push("Hosted NEXT_PUBLIC_SUPABASE_URL cannot be paired with the local SUPABASE_SECRET_KEY.");
      }
    } else {
      if (hasPubKey && localPubKey && pubKey !== localPubKey) {
        issues.push(
          "Local NEXT_PUBLIC_SUPABASE_URL is paired with a publishable key that does not match the local Supabase stack.",
        );
      }
      if (hasSecretKey && localSecretKey && secretKey !== localSecretKey) {
        issues.push(
          "Local NEXT_PUBLIC_SUPABASE_URL is paired with a SUPABASE_SECRET_KEY that does not match the local Supabase stack.",
        );
      }
    }

    if (hasSrvUrl && !areMatchingSupabaseOrigins(pubUrl, srvUrl)) {
      issues.push("SUPABASE_URL does not match the origin of NEXT_PUBLIC_SUPABASE_URL.");
    }
    if (hasJwksUrl && !areMatchingSupabaseOrigins(pubUrl, jwksUrl)) {
      issues.push("SUPABASE_JWKS_URL does not match the origin of NEXT_PUBLIC_SUPABASE_URL.");
    }
  }

  if (hasPubKey && hasSrvPubKey && pubKey !== srvPubKey) {
    issues.push("SUPABASE_PUBLISHABLE_KEY does not match NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }

  let mode = "unconfigured";
  if (issues.length > 0) {
    mode = "inconsistent";
  } else if (hasPubUrl && hasPubKey) {
    mode = isLocalSupabaseUrl(pubUrl, localUrl) ? "local" : "hosted";
  }

  return {
    consistent: issues.length === 0,
    issues,
    mode,
  };
}

/**
 * Builds the local `.env.local` key/value updates from `supabase status -o env`.
 *
 * @param {Record<string, string | undefined>} statusEnv
 * @returns {Record<string, string>}
 */
export function buildLocalEnvReplacements(statusEnv) {
  const apiUrl = statusEnv?.API_URL?.trim();
  const publishableKey = (statusEnv?.PUBLISHABLE_KEY || statusEnv?.ANON_KEY || "").trim();
  const secretKey = (statusEnv?.SECRET_KEY || statusEnv?.SERVICE_ROLE_KEY || "").trim();

  if (!apiUrl || !publishableKey) {
    throw new Error("Local Supabase did not report API_URL and a publishable/anon key.");
  }

  /** @type {Record<string, string>} */
  const replacements = {
    NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: apiUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
    SUPABASE_URL: apiUrl,
    SUPABASE_PUBLISHABLE_KEY: publishableKey,
    SUPABASE_JWKS_URL: `${apiUrl}/auth/v1/.well-known/jwks.json`,
  };

  if (secretKey) {
    replacements.SUPABASE_SECRET_KEY = secretKey;
  }

  return replacements;
}

function canSafelyApplyLocalSupabase(existingValues, replacements) {
  const pubUrl = normalizeComparisonValue(existingValues.NEXT_PUBLIC_SUPABASE_URL);
  const pubKey = normalizeComparisonValue(existingValues.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const srvUrl = normalizeComparisonValue(existingValues.SUPABASE_URL);
  const srvPubKey = normalizeComparisonValue(existingValues.SUPABASE_PUBLISHABLE_KEY);
  const jwksUrl = normalizeComparisonValue(existingValues.SUPABASE_JWKS_URL);
  const secretKey = normalizeComparisonValue(existingValues.SUPABASE_SECRET_KEY);

  const localUrl = normalizeComparisonValue(replacements.NEXT_PUBLIC_SUPABASE_URL);
  const localPubKey = normalizeComparisonValue(replacements.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const localSecretKey = normalizeComparisonValue(replacements.SUPABASE_SECRET_KEY);

  const hasPubUrl = !isPlaceholderOrEmpty(pubUrl);
  const hasPubKey = !isPlaceholderOrEmpty(pubKey);

  // Public URL & publishable key form a single unit:
  // allow filling local values only when neither is hosted/non-local.
  if (hasPubUrl && !isLocalSupabaseUrl(pubUrl, localUrl)) {
    return false;
  }
  if (hasPubKey && pubKey !== localPubKey) {
    return false;
  }
  if (!hasPubUrl && hasPubKey) {
    return false;
  }

  // Ensure companion Supabase variables aren't holding hosted/custom values.
  if (!isPlaceholderOrEmpty(srvUrl) && !isLocalSupabaseUrl(srvUrl, localUrl)) {
    return false;
  }
  if (!isPlaceholderOrEmpty(jwksUrl) && !isLocalSupabaseUrl(jwksUrl, localUrl)) {
    return false;
  }
  if (!isPlaceholderOrEmpty(srvPubKey) && srvPubKey !== localPubKey) {
    return false;
  }
  if (!isPlaceholderOrEmpty(secretKey) && (!localSecretKey || secretKey !== localSecretKey)) {
    return false;
  }

  return true;
}

/**
 * Merges local Supabase settings into `.env.local` without overwriting existing
 * custom secrets or mixing hosted/local credentials (unless `force` replaces
 * the full local Supabase set).
 */
export function mergeEnvContent({ existingContent, templateContent, replacements, force = false }) {
  const fileExisted = typeof existingContent === "string";
  const hasNonEmptyExisting = fileExisted && existingContent.length > 0;
  const baseText = hasNonEmptyExisting ? existingContent : (templateContent || "");

  if (!baseText) {
    const content = `${Object.entries(replacements).map(([k, v]) => `${k}=${v}`).join("\n")}\n`;
    const consistency = validateEnvConsistency(parseEnvLines(content), replacements);
    return {
      content,
      changed: true,
      created: !fileExisted,
      updatedKeys: Object.keys(replacements),
      consistent: consistency.consistent,
      issues: consistency.issues,
      mode: consistency.mode,
    };
  }

  const existingValues = parseEnvLines(baseText);
  const applyLocalSupabase = !hasNonEmptyExisting || force || canSafelyApplyLocalSupabase(existingValues, replacements);

  // When an existing configuration is hosted or inconsistent (and not forced),
  // preserve the file untouched to prevent mixing credentials or breaking non-local setups.
  if (hasNonEmptyExisting && !force && !applyLocalSupabase) {
    const consistency = validateEnvConsistency(existingValues, replacements);
    return {
      content: existingContent,
      changed: false,
      created: false,
      updatedKeys: [],
      consistent: consistency.consistent,
      issues: consistency.issues,
      mode: consistency.mode,
    };
  }

  const seenKeys = new Set();
  const updatedKeySet = new Set();
  const lines = baseText.split(/\r?\n/).map((line) => {
    const parsed = parseEnvAssignment(line);
    if (!parsed) return line;

    const { exportPrefix, key } = parsed;
    seenKeys.add(key);

    if (!Object.hasOwn(replacements, key)) {
      return line;
    }

    const effectiveValue = existingValues[key] ?? "";
    const shouldUpdate = !hasNonEmptyExisting
      || force
      || (SUPABASE_ENV_KEYS.has(key) ? applyLocalSupabase && isPlaceholderOrEmpty(effectiveValue) : isPlaceholderOrEmpty(effectiveValue));

    if (!shouldUpdate) {
      return line;
    }

    if (effectiveValue !== replacements[key]) {
      updatedKeySet.add(key);
    }
    return `${exportPrefix}${key}=${replacements[key]}`;
  });

  for (const [key, value] of Object.entries(replacements)) {
    if (!seenKeys.has(key)) {
      lines.push(`${key}=${value}`);
      updatedKeySet.add(key);
    }
  }

  const content = `${lines.join("\n").replace(/\n+$/, "")}\n`;
  const updatedKeys = Array.from(updatedKeySet);
  const consistency = validateEnvConsistency(parseEnvLines(content), replacements);

  return {
    content,
    changed: !fileExisted || updatedKeys.length > 0 || content !== existingContent,
    created: !fileExisted,
    updatedKeys,
    consistent: consistency.consistent,
    issues: consistency.issues,
    mode: consistency.mode,
  };
}

function readRegularFile(filePath, { optional = false } = {}) {
  let fd;
  try {
    fd = openSync(filePath, constants.O_RDONLY | NO_FOLLOW_FLAG);
  } catch (error) {
    if (optional && isNodeErrorWithCode(error, "ENOENT")) {
      return null;
    }
    if (isNodeErrorWithCode(error, "ELOOP")) {
      throw new Error(`Refusing to follow symbolic link at ${filePath}.`);
    }
    throw error;
  }

  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error(`Expected a regular file at ${filePath}.`);
    }
    return {
      content: readFileSync(fd, "utf8"),
      mode: stat.mode & 0o777,
    };
  } finally {
    closeSync(fd);
  }
}

function createTempEnvFile(targetPath, content, mode = 0o600) {
  const tempPath = resolve(
    dirname(targetPath),
    `.env.local.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
  );
  let tempFd;
  try {
    tempFd = openSync(
      tempPath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW_FLAG,
      mode,
    );
    try {
      writeFileSync(tempFd, content, "utf8");
      if (process.platform !== "win32") {
        fchmodSync(tempFd, mode);
      }
    } finally {
      closeSync(tempFd);
    }
    return tempPath;
  } catch (error) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Ignore cleanup errors when removing temp file.
    }
    throw error;
  }
}

function writeNewFileExclusively(filePath, content, mode = 0o600) {
  const tempPath = createTempEnvFile(filePath, content, mode);
  try {
    linkSync(tempPath, filePath);
    return true;
  } catch (error) {
    if (isNodeErrorWithCode(error, "EEXIST")) {
      return false;
    }
    throw error;
  } finally {
    try {
      unlinkSync(tempPath);
    } catch {
      // Ignore cleanup errors when removing temp file.
    }
  }
}

function replaceFileAtomically(filePath, content, mode = 0o600) {
  const tempPath = createTempEnvFile(filePath, content, mode);
  try {
    renameSync(tempPath, filePath);
  } catch (error) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Ignore cleanup errors when removing temp file.
    }
    throw error;
  }
}

/**
 * Reads `.env.example` and `.env.local` without check-then-use races, merges
 * local Supabase configuration, and atomically writes `.env.local` while
 * avoiding symlinks and preserving file permissions.
 */
export function syncEnvLocalFile({ envLocalPath, envExamplePath, replacements, force = false }) {
  const templateFile = envExamplePath ? readRegularFile(envExamplePath, { optional: true }) : null;
  const templateContent = templateFile?.content ?? "";
  const freshMerged = mergeEnvContent({
    existingContent: null,
    templateContent,
    replacements,
    force,
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (freshMerged.consistent && writeNewFileExclusively(envLocalPath, freshMerged.content, 0o600)) {
      return { ...freshMerged, written: true };
    }

    const existingFile = readRegularFile(envLocalPath, { optional: true });
    if (!existingFile) {
      if (!freshMerged.consistent) {
        return { ...freshMerged, written: false };
      }
      continue;
    }

    const merged = mergeEnvContent({
      existingContent: existingFile.content,
      templateContent,
      replacements,
      force,
    });

    if (!merged.changed || !merged.consistent) {
      return { ...merged, written: false };
    }

    replaceFileAtomically(envLocalPath, merged.content, existingFile.mode || 0o600);
    return { ...merged, written: true };
  }

  throw new Error(`Unable to synchronize ${envLocalPath} after concurrent modifications.`);
}

function canExecute(executable, args, cwd) {
  try {
    execFileSync(executable, args, { cwd, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function resolvePnpmRunner(cwd) {
  if (process.platform === "win32") {
    const comspec = process.env.ComSpec || "cmd.exe";
    if (canExecute(comspec, ["/d", "/s", "/c", "pnpm", "--version"], cwd)) {
      return { executable: comspec, prefixArgs: ["/d", "/s", "/c", "pnpm"], label: "pnpm" };
    }
    if (canExecute(comspec, ["/d", "/s", "/c", "corepack", "pnpm", "--version"], cwd)) {
      return { executable: comspec, prefixArgs: ["/d", "/s", "/c", "corepack", "pnpm"], label: "corepack pnpm" };
    }
  } else {
    if (canExecute("pnpm", ["--version"], cwd)) {
      return { executable: "pnpm", prefixArgs: [], label: "pnpm" };
    }
    if (canExecute("corepack", ["pnpm", "--version"], cwd)) {
      return { executable: "corepack", prefixArgs: ["pnpm"], label: "corepack pnpm" };
    }
  }

  throw new Error(
    "Could not locate `pnpm` or `corepack`. Install pnpm v10.28.0 or enable Corepack (`corepack enable`).",
  );
}

function runCommand(executable, args, { cwd, capture = false } = {}) {
  return execFileSync(executable, args, {
    cwd,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
}

function getSupabaseStatusEnv(runner, cwd) {
  try {
    const out = runCommand(
      runner.executable,
      [...runner.prefixArgs, "dlx", supabaseCli, "status", "-o", "env"],
      { cwd, capture: true },
    );
    const parsed = parseEnvLines(out);
    if (parsed.API_URL && (parsed.PUBLISHABLE_KEY || parsed.ANON_KEY)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    const entryPath = realpathSync(resolve(process.argv[1]));
    const modulePath = realpathSync(fileURLToPath(import.meta.url));
    return process.platform === "win32"
      ? entryPath.toLowerCase() === modulePath.toLowerCase()
      : entryPath === modulePath;
  } catch {
    return false;
  }
}

function main() {
  const root = process.cwd();
  const envExamplePath = resolve(root, ".env.example");
  const envLocalPath = resolve(root, ".env.local");
  const forceWrite = process.argv.includes("--force");
  const runner = resolvePnpmRunner(root);

  console.log("Checking Docker availability...");
  try {
    runCommand("docker", ["info"], { cwd: root, capture: true });
  } catch {
    console.error(
      "\nDocker is required to run the self-hosted local Supabase stack.\n"
      + "  1. Install and start Docker Desktop (Windows/macOS) or Docker Engine (Linux).\n"
      + `  2. Verify \`docker info\` succeeds, then re-run \`${runner.label} setup:local\`.\n`
      + "  3. Alternatively, copy `.env.example` to `.env.local` with your own Supabase project\n"
      + `     credentials and run \`${runner.label} dlx ${supabaseCli} db push\`.\n`,
    );
    process.exit(1);
  }

  let statusEnv = getSupabaseStatusEnv(runner, root);
  if (!statusEnv) {
    console.log("Starting self-hosted local Supabase stack via Docker...");
    runCommand(runner.executable, [...runner.prefixArgs, "dlx", supabaseCli, "start"], { cwd: root });
    statusEnv = getSupabaseStatusEnv(runner, root);
  }

  if (!statusEnv?.API_URL) {
    console.error("Unable to read local Supabase status after starting.");
    process.exit(1);
  }

  console.log("Applying Supabase migrations (`db reset`)...");
  runCommand(runner.executable, [...runner.prefixArgs, "dlx", supabaseCli, "db", "reset"], { cwd: root });

  const replacements = buildLocalEnvReplacements(statusEnv);
  const result = syncEnvLocalFile({
    envLocalPath,
    envExamplePath,
    replacements,
    force: forceWrite,
  });

  if (!result.consistent) {
    console.error("\n.env.local contains an inconsistent or partial Supabase configuration (left unchanged):");
    for (const issue of result.issues) {
      console.error(`  - ${issue}`);
    }
    console.error(
      "\nComplete the existing Supabase settings in .env.local, or re-run with `--force` to replace them with local Supabase values.",
    );
    process.exit(1);
  }

  if (result.mode === "hosted") {
    console.log(
      "\n.env.local already targets a custom/hosted Supabase configuration (left unchanged). Pass `--force` to switch .env.local to the local Supabase stack.",
    );
    return;
  }

  if (result.written) {
    if (result.created) {
      console.log("\nCreated .env.local configured for the self-hosted local Supabase stack.");
    } else {
      console.log(
        `\nUpdated .env.local (${result.updatedKeys.join(", ")}) for local Supabase; existing non-Supabase settings were preserved.`,
      );
    }
  } else {
    console.log(
      "\n.env.local already has configured local Supabase values (left unchanged). Pass `--force` to overwrite local Supabase keys.",
    );
  }

  console.log(
    "\nLocal setup complete.\n"
    + `  App URL:            http://localhost:3000\n`
    + `  Supabase API:       ${statusEnv.API_URL}\n`
    + "  Supabase Studio:    http://127.0.0.1:54323\n"
    + "  Local Email (SMTP): http://127.0.0.1:54324\n\n"
    + `Start the app:    ${runner.label} dev\n`
    + `Run DB RLS tests: ${runner.label} db:test`,
  );
}

if (isMainModule()) {
  main();
}
