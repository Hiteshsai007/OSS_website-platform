#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const envExamplePath = resolve(root, ".env.example");
const envLocalPath = resolve(root, ".env.local");
const forceWrite = process.argv.includes("--force");
const supabaseCli = "supabase@3.4.0";

function run(command, args, options = {}) {
  const isWindowsPnpm = process.platform === "win32" && command === "pnpm";
  const executable = isWindowsPnpm ? (process.env.ComSpec || "cmd.exe") : command;
  const finalArgs = isWindowsPnpm ? ["/d", "/s", "/c", "pnpm", ...args] : args;

  return execFileSync(executable, finalArgs, {
    cwd: root,
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
}

function parseEnvLines(output) {
  const values = {};
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.includes("=")) continue;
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

function getSupabaseStatusEnv() {
  try {
    const out = run("pnpm", ["dlx", supabaseCli, "status", "-o", "env"], { capture: true });
    const parsed = parseEnvLines(out);
    if (parsed.API_URL && (parsed.PUBLISHABLE_KEY || parsed.ANON_KEY)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

console.log("Checking Docker availability...");
try {
  run("docker", ["info"], { capture: true });
} catch {
  console.error(
    "\nDocker does not appear to be running.\n"
    + "To run the full platform locally:\n"
    + "  1. Start Docker Desktop (or the Docker daemon) and re-run `pnpm setup:local`.\n"
    + "  2. Or copy `.env.example` to `.env.local` with your hosted Supabase credentials\n"
    + "     and push `supabase/migrations/` (`pnpm dlx supabase@3.4.0 db push`).\n",
  );
  process.exit(1);
}

let statusEnv = getSupabaseStatusEnv();
if (!statusEnv) {
  console.log("Starting local Supabase stack...");
  run("pnpm", ["dlx", supabaseCli, "start"]);
  statusEnv = getSupabaseStatusEnv();
}

if (!statusEnv?.API_URL) {
  console.error("Unable to read local Supabase status after starting.");
  process.exit(1);
}

console.log("Applying Supabase migrations (`db reset`)...");
run("pnpm", ["dlx", supabaseCli, "db", "reset"]);

const publishableKey = statusEnv.PUBLISHABLE_KEY || statusEnv.ANON_KEY;
if (!publishableKey) {
  console.error("Local Supabase did not report a publishable or anon key.");
  process.exit(1);
}

const template = existsSync(envExamplePath)
  ? readFileSync(envExamplePath, "utf8")
  : "";
const apiUrl = statusEnv.API_URL;
const replacements = {
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: apiUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
  SUPABASE_URL: apiUrl,
  SUPABASE_PUBLISHABLE_KEY: publishableKey,
  SUPABASE_JWKS_URL: `${apiUrl}/auth/v1/.well-known/jwks.json`,
};

const lines = template
  ? template.split(/\r?\n/).map((line) => {
    const match = line.match(/^([A-Z0-9_]+)=/);
    if (match && Object.hasOwn(replacements, match[1])) {
      return `${match[1]}=${replacements[match[1]]}`;
    }
    return line;
  })
  : Object.entries(replacements).map(([k, v]) => `${k}=${v}`);

try {
  writeFileSync(envLocalPath, `${lines.join("\n").replace(/\n+$/, "")}\n`, {
    encoding: "utf8",
    flag: forceWrite ? "w" : "wx",
  });
  console.log("\nWrote .env.local configured for the local Supabase stack.");
} catch (error) {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST") {
    console.log("\n.env.local already exists (left unchanged). Pass `--force` to overwrite it with local Supabase defaults.");
  } else {
    throw error;
  }
}

console.log("\nLocal setup complete. Start the app with: pnpm dev");
