export interface ScaleProfileTarget {
  name: "smoke" | "prd_scale";
  seededUsers: number;
  concurrentVUs: number;
  scenarioAllocation: {
    homepageAndProjects: number;
    globalSearch: number;
    memberDashboard: number;
    eventRegistrationContention: number;
    githubSyncAndJobs: number;
  };
}

export const SCALE_PROFILES: Record<ScaleProfileTarget["name"], ScaleProfileTarget> = {
  smoke: {
    name: "smoke",
    seededUsers: 100,
    concurrentVUs: 25,
    scenarioAllocation: {
      homepageAndProjects: 10,
      globalSearch: 6,
      memberDashboard: 4,
      eventRegistrationContention: 3,
      githubSyncAndJobs: 2,
    },
  },
  prd_scale: {
    name: "prd_scale",
    seededUsers: 5000,
    concurrentVUs: 500,
    scenarioAllocation: {
      homepageAndProjects: 200,
      globalSearch: 120,
      memberDashboard: 100,
      eventRegistrationContention: 50,
      githubSyncAndJobs: 30,
    },
  },
};

export interface LoadTestSloThresholds {
  maxErrorRate: number;
  homepageP95Ms: number;
  searchP95Ms: number;
  dashboardP95Ms: number;
  eventRegistrationP95Ms: number;
  syncAndJobsP95Ms: number;
}

export const PRD_SCALE_SLO_THRESHOLDS: LoadTestSloThresholds = {
  maxErrorRate: 0.01,
  homepageP95Ms: 500,
  searchP95Ms: 750,
  dashboardP95Ms: 800,
  eventRegistrationP95Ms: 1000,
  syncAndJobsP95Ms: 1000,
};

export interface LoadTestObservedMetrics {
  errorRate: number;
  homepageP95Ms: number;
  searchP95Ms: number;
  dashboardP95Ms: number;
  eventRegistrationP95Ms: number;
  syncAndJobsP95Ms: number;
  eventRegistration5xxCount: number;
}

export interface SloEvaluationResult {
  passed: boolean;
  violations: string[];
}

export function evaluateLoadTestSlos(
  observed: LoadTestObservedMetrics,
  thresholds: LoadTestSloThresholds = PRD_SCALE_SLO_THRESHOLDS,
): SloEvaluationResult {
  const violations: string[] = [];

  if (observed.errorRate >= thresholds.maxErrorRate) {
    violations.push(
      `HTTP error rate ${(observed.errorRate * 100).toFixed(2)}% exceeds ${(thresholds.maxErrorRate * 100).toFixed(2)}% threshold`,
    );
  }
  if (observed.eventRegistration5xxCount > 0) {
    violations.push(
      `Event registration contention produced ${observed.eventRegistration5xxCount} 5xx server error(s)`,
    );
  }
  if (observed.homepageP95Ms > thresholds.homepageP95Ms) {
    violations.push(
      `Homepage/Projects p95 ${observed.homepageP95Ms}ms exceeds ${thresholds.homepageP95Ms}ms`,
    );
  }
  if (observed.searchP95Ms > thresholds.searchP95Ms) {
    violations.push(
      `Global search p95 ${observed.searchP95Ms}ms exceeds ${thresholds.searchP95Ms}ms`,
    );
  }
  if (observed.dashboardP95Ms > thresholds.dashboardP95Ms) {
    violations.push(
      `Member dashboard p95 ${observed.dashboardP95Ms}ms exceeds ${thresholds.dashboardP95Ms}ms`,
    );
  }
  if (observed.eventRegistrationP95Ms > thresholds.eventRegistrationP95Ms) {
    violations.push(
      `Event registration p95 ${observed.eventRegistrationP95Ms}ms exceeds ${thresholds.eventRegistrationP95Ms}ms`,
    );
  }
  if (observed.syncAndJobsP95Ms > thresholds.syncAndJobsP95Ms) {
    violations.push(
      `GitHub sync & background jobs p95 ${observed.syncAndJobsP95Ms}ms exceeds ${thresholds.syncAndJobsP95Ms}ms`,
    );
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}

export interface EventCapacitySnapshot {
  capacity: number;
  waitlistEnabled: boolean;
  confirmedSeatCount: number;
  waitlistedCount: number;
  uniqueUsersAttempted: number;
  rejectedCount: number;
}

export function verifyEventCapacityInvariant(
  snapshot: EventCapacitySnapshot,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (snapshot.confirmedSeatCount > snapshot.capacity) {
    errors.push(
      `Oversubscribed event: ${snapshot.confirmedSeatCount} confirmed seats exceeds capacity ${snapshot.capacity}`,
    );
  }

  const expectedConfirmed = Math.min(snapshot.capacity, snapshot.uniqueUsersAttempted);
  if (snapshot.confirmedSeatCount !== expectedConfirmed) {
    errors.push(
      `Expected ${expectedConfirmed} confirmed seats for ${snapshot.uniqueUsersAttempted} attempts, observed ${snapshot.confirmedSeatCount}`,
    );
  }

  const overflow = Math.max(0, snapshot.uniqueUsersAttempted - snapshot.capacity);
  if (snapshot.waitlistEnabled) {
    if (snapshot.waitlistedCount !== overflow) {
      errors.push(
        `Expected ${overflow} waitlisted registrations when waitlist is enabled, observed ${snapshot.waitlistedCount}`,
      );
    }
  } else {
    if (snapshot.waitlistedCount !== 0) {
      errors.push(
        `Waitlist is disabled but ${snapshot.waitlistedCount} users were waitlisted`,
      );
    }
    if (snapshot.rejectedCount !== overflow) {
      errors.push(
        `Expected ${overflow} capacity rejections when waitlist is disabled, observed ${snapshot.rejectedCount}`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

export interface MigrationSafetyFinding {
  file: string;
  severity: "warning" | "error";
  pattern: string;
  guidance: string;
}

const DESTRUCTIVE_PATTERNS: Array<{
  regex: RegExp;
  label: string;
  guidance: string;
}> = [
  {
    regex: /\bdrop\s+table\b/i,
    label: "DROP TABLE",
    guidance:
      "Use expand-and-contract across two releases and ensure backups/PITR snapshot before dropping tables.",
  },
  {
    regex: /\bdrop\s+column\b/i,
    label: "DROP COLUMN",
    guidance:
      "Stop reading/writing the column in app code in release N, then drop it in release N+1.",
  },
  {
    regex: /\btruncate\s+(?:table\s+)?/i,
    label: "TRUNCATE",
    guidance:
      "Avoid TRUNCATE in production migrations; prefer targeted batched deletes with rollback backup.",
  },
  {
    regex: /\balter\s+column\b[^;]*\btype\b/i,
    label: "ALTER COLUMN TYPE",
    guidance:
      "Prefer adding a new typed column, dual-writing, backfilling, and swapping reads to avoid long table locks.",
  },
];

export function analyzeMigrationSqlForRollbackRisk(
  fileName: string,
  sql: string,
): MigrationSafetyFinding[] {
  const findings: MigrationSafetyFinding[] = [];
  // Strip single-line SQL comments before scanning DDL statements
  const cleaned = sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");

  for (const rule of DESTRUCTIVE_PATTERNS) {
    if (rule.regex.test(cleaned)) {
      findings.push({
        file: fileName,
        severity: "warning",
        pattern: rule.label,
        guidance: rule.guidance,
      });
    }
  }

  return findings;
}
