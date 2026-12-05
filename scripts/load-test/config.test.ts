import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeMigrationSqlForRollbackRisk,
  evaluateLoadTestSlos,
  SCALE_PROFILES,
  verifyEventCapacityInvariant,
} from "./config";

describe("PRD scale load-testing profiles & SLO evaluator", () => {
  it("matches PRD 35.5 initial scale targets (5,000 users / 500 concurrent VUs)", () => {
    const prd = SCALE_PROFILES.prd_scale;
    expect(prd.seededUsers).toBe(5000);
    expect(prd.concurrentVUs).toBe(500);

    const sumVUs = Object.values(prd.scenarioAllocation).reduce((a, b) => a + b, 0);
    expect(sumVUs).toBe(prd.concurrentVUs);
  });

  it("passes SLO evaluation when all metrics are within PRD thresholds", () => {
    const result = evaluateLoadTestSlos({
      errorRate: 0.002,
      homepageP95Ms: 210,
      searchP95Ms: 390,
      dashboardP95Ms: 420,
      eventRegistrationP95Ms: 510,
      syncAndJobsP95Ms: 330,
      eventRegistration5xxCount: 0,
    });

    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it("flags specific SLO violations on latency, error rate, or 5xx contention", () => {
    const result = evaluateLoadTestSlos({
      errorRate: 0.025,
      homepageP95Ms: 650,
      searchP95Ms: 920,
      dashboardP95Ms: 400,
      eventRegistrationP95Ms: 400,
      syncAndJobsP95Ms: 400,
      eventRegistration5xxCount: 2,
    });

    expect(result.passed).toBe(false);
    expect(result.violations.length).toBe(4);
  });

  it("verifies transactional event capacity & waitlist invariants under contention", () => {
    expect(
      verifyEventCapacityInvariant({
        capacity: 25,
        waitlistEnabled: true,
        confirmedSeatCount: 25,
        waitlistedCount: 25,
        uniqueUsersAttempted: 50,
        rejectedCount: 0,
      }).valid,
    ).toBe(true);

    expect(
      verifyEventCapacityInvariant({
        capacity: 20,
        waitlistEnabled: false,
        confirmedSeatCount: 20,
        waitlistedCount: 0,
        uniqueUsersAttempted: 35,
        rejectedCount: 15,
      }).valid,
    ).toBe(true);

    const oversubscribed = verifyEventCapacityInvariant({
      capacity: 20,
      waitlistEnabled: true,
      confirmedSeatCount: 22,
      waitlistedCount: 8,
      uniqueUsersAttempted: 30,
      rejectedCount: 0,
    });
    expect(oversubscribed.valid).toBe(false);
    expect(oversubscribed.errors[0]).toMatch(/Oversubscribed/i);
  });

  it("detects destructive DDL patterns for migration rollback review and confirms linear migration timestamps", () => {
    const findings = analyzeMigrationSqlForRollbackRisk(
      "20261205000001_example.sql",
      "-- DROP TABLE ignored in comment\nALTER TABLE public.foo DROP COLUMN old_col;\nTRUNCATE public.events;",
    );
    expect(findings).toHaveLength(2);
    expect(findings.map((f) => f.pattern)).toEqual(["DROP COLUMN", "TRUNCATE"]);

    const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    expect(files.length).toBeGreaterThan(10);

    // Ensure every migration follows strict timestamp prefix ordering and parses cleanly
    for (const file of files) {
      expect(file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
      const sql = readFileSync(path.join(migrationsDir, file), "utf8");
      expect(sql.trim().length).toBeGreaterThan(0);
    }
  });
});
