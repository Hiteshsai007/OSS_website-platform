#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const supabaseCli = "supabase@3.4.0";

/**
 * Parses `KEY=VALUE` output lines (such as `supabase status -o env`) into an object.
 */
export function parseEnvLines(output) {
  const values = {};
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eqIndex = line.indexOf("=");
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

/**
 * Returns true when an env value is blank or an unconfigured `<placeholder>`.
 */
export function isPlaceholderOrEmpty(value) {
  const trimmed = (value ?? "").trim();
  return !trimmed || /^<[^>]+>$/.test(trimmed);
}

/**
 * Builds the local `.env.local` key/value updates from `supabase status -o env`.
 */
export function buildLocalEnvReplacements(statusEnv) {
  const apiUrl = statusEnv?.API_URL?.trim();
  const publishableKey = (statusEnv?.PUBLISHABLE_KEY || statusEnv?.ANON_KEY || "").trim();
  const secretKey = (statusEnv?.SECRET_KEY || statusEnv?.SERVICE_ROLE_KEY || "").trim();

  if (!apiUrl || !publishableKey) {
    throw new Error("Local Supabase did not report API_URL and a publishable/anon key.");
  }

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

/**
 * Merges local Supabase settings into `.env.local` without overwriting existing
 * custom secrets or already-configured values (unless `force` updates local Supabase keys).
 */
export function mergeEnvContent({ existingContent, templateContent, replacements, force = false }) {
  const hasExisting = typeof existingContent === "string" && existingContent.length > 0;
  const baseText = hasExisting ? existingContent : (templateContent || "");

  if (!baseText) {
    const content = `${Object.entries(replacements).map(([k, v]) => `${k}=${v}`).join("\n")}\n`;
    return {
      content,
      changed: true,
      created: !hasExisting,
      updatedKeys: Object.keys(replacements),
    };
  }

  const seenKeys = new Set();
  const updatedKeys = [];
  const lines = baseText.split(/\r?\n/).map((line) => {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) return line;

    const [, key, rawValue] = match;
    seenKeys.add(key);

    if (!Object.hasOwn(replacements, key)) {
      return line;
    }

    const shouldUpdate = !hasExisting || force || isPlaceholderOrEmpty(rawValue);
    if (!shouldUpdate) {
      return line;
    }

    if (rawValue !== replacements[key]) {
      updatedKeys.push(key);
    }
    return `${key}=${replacements[key]}`;
  });

  for (const [key, value] of Object.entries(replacements)) {
    if (!seenKeys.has(key)) {
      lines.push(`${key}=${value}`);
      updatedKeys.push(key);
    }
  }

  const content = `${lines.join("\n").replace(/\n+$/, "")}\n`;
  return {
    content,
    changed: !hasExisting || updatedKeys.length > 0,
    created: !hasExisting,
    updatedKeys,
  };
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
  const templateContent = existsSync(envExamplePath) ? readFileSync(envExamplePath, "utf8") : "";
  const existingContent = existsSync(envLocalPath) ? readFileSync(envLocalPath, "utf8") : null;
  const merged = mergeEnvContent({
    existingContent,
    templateContent,
    replacements,
    force: forceWrite,
  });

  if (merged.changed) {
    writeFileSync(envLocalPath, merged.content, { encoding: "utf8" });
    if (merged.created) {
      console.log("\nCreated .env.local configured for the self-hosted local Supabase stack.");
    } else {
      console.log(
        `\nUpdated .env.local (${merged.updatedKeys.join(", ")}) for local Supabase; existing non-Supabase settings were preserved.`,
      );
    }
  } else {
    console.log(
      "\n.env.local already has configured Supabase values (left unchanged). Pass `--force` to overwrite local Supabase keys.",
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
