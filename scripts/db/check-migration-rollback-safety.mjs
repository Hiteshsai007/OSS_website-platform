#!/usr/bin/env node
/**
 * Migration Rollback Safety Checker (Issue #84 / docs/MIGRATION_ROLLBACK.md)
 *
 * Scans `supabase/migrations/*.sql` for:
 *   1. Strict 14-digit timestamp prefix ordering & uniqueness
 *   2. Potentially irreversible / lock-heavy DDL operations that require
 *      expand-and-contract review and a documented rollback plan:
 *        - DROP TABLE
 *        - DROP COLUMN
 *        - TRUNCATE
 *        - ALTER COLUMN ... TYPE
 *
 * Usage:
 *   node scripts/db/check-migration-rollback-safety.mjs [--strict]
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const strictMode = process.argv.includes("--strict");
const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");

const DESTRUCTIVE_RULES = [
  {
    regex: /\bdrop\s+table\b/i,
    label: "DROP TABLE",
    guidance: "Ensure expand-and-contract across releases and verify PITR/snapshot backup.",
  },
  {
    regex: /\bdrop\s+column\b/i,
    label: "DROP COLUMN",
    guidance: "Remove column reads/writes in release N before dropping in release N+1.",
  },
  {
    regex: /\btruncate\s+(?:table\s+)?/i,
    label: "TRUNCATE",
    guidance: "Avoid TRUNCATE in production migrations; use targeted batched deletes.",
  },
  {
    regex: /\balter\s+column\b[^;]*\btype\b/i,
    label: "ALTER COLUMN TYPE",
    guidance: "Prefer adding a new typed column, dual-writing, backfilling, and swapping reads.",
  },
];

const files = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

const errors = [];
const warnings = [];
const seenTimestamps = new Set();

for (const file of files) {
  const match = /^(\d{14})_([a-z0-9_]+)\.sql$/.exec(file);
  if (!match) {
    errors.push(`Invalid migration filename format: ${file} (expected YYYYMMDDHHMMSS_name.sql)`);
    continue;
  }
  const timestamp = match[1];
  if (seenTimestamps.has(timestamp)) {
    errors.push(`Duplicate migration timestamp prefix ${timestamp} in ${file}`);
  }
  seenTimestamps.add(timestamp);

  const rawSql = readFileSync(path.join(migrationsDir, file), "utf8");
  const strippedSql = rawSql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");

  for (const rule of DESTRUCTIVE_RULES) {
    if (rule.regex.test(strippedSql)) {
      warnings.push({ file, pattern: rule.label, guidance: rule.guidance });
    }
  }
}

console.log(`Scanned ${files.length} migration file(s) in supabase/migrations/`);

if (warnings.length > 0) {
  console.log(`\nRollback-review advisories (${warnings.length}):`);
  for (const w of warnings) {
    console.log(`  - [ADVISORY] ${w.file}: ${w.pattern} — ${w.guidance}`);
  }
} else {
  console.log("No destructive DDL patterns detected (all migrations are purely additive/safe).");
}

if (errors.length > 0) {
  console.error(`\nMigration ordering/format errors (${errors.length}):`);
  for (const err of errors) {
    console.error(`  - [ERROR] ${err}`);
  }
  process.exit(1);
}

if (strictMode && warnings.length > 0) {
  console.error("\nStrict mode enabled: destructive DDL requires explicit expand-and-contract sign-off.");
  process.exit(1);
}

console.log("Migration rollback safety check passed.");
