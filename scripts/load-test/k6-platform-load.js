/**
 * OSS Club Platform — k6 Load & Concurrency Validation Suite (PRD 35.5 / Issue #84)
 *
 * Targets all 5 PRD 35.5 benchmark areas:
 *   1. Homepage & project directory (/, /projects)
 *   2. Global full-text search (/search)
 *   3. Authenticated member dashboard (/dashboard, /dashboard/contributions, /api/auth/me)
 *   4. Concurrent event registrations (transactional capacity & waitlist contention)
 *   5. GitHub webhook/sync health & background job throughput
 *
 * Usage:
 *   # Quick smoke validation (25 VUs, ~45s)
 *   k6 run -e BASE_URL=http://127.0.0.1:3000 -e PROFILE=smoke scripts/load-test/k6-platform-load.js
 *
 *   # Full PRD initial scale validation (500 concurrent VUs against 5,000-user seeded staging DB)
 *   k6 run -e BASE_URL=https://staging.example.org -e PROFILE=prd_scale \
 *     -e SUPABASE_URL=https://your-staging.supabase.co \
 *     -e SUPABASE_ANON_KEY=... \
 *     -e EVENT_CONTENTION_ID=99200000-0000-4000-8000-000000000001 \
 *     -e TEST_ACCESS_TOKENS_JSON='["jwt1","jwt2",...]' \
 *     -e TEST_SESSION_COOKIE='sb-...' \
 *     -e GITHUB_WEBHOOK_SECRET=... \
 *     -e CRON_SECRET=... \
 *     --summary-export=load-test-summary.json \
 *     scripts/load-test/k6-platform-load.js
 */

import http from "k6/http";
import crypto from "k6/crypto";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
const PROFILE = (__ENV.PROFILE || "smoke").toLowerCase();
const SUPABASE_URL = (__ENV.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = __ENV.SUPABASE_ANON_KEY || "";
const EVENT_CONTENTION_ID =
  __ENV.EVENT_CONTENTION_ID || "99200000-0000-4000-8000-000000000001";
const TEST_SESSION_COOKIE = __ENV.TEST_SESSION_COOKIE || "";
const GITHUB_WEBHOOK_SECRET = __ENV.GITHUB_WEBHOOK_SECRET || "";
const CRON_SECRET = __ENV.CRON_SECRET || "";

let TEST_ACCESS_TOKENS = [];
if (__ENV.TEST_ACCESS_TOKENS_JSON) {
  try {
    const parsed = JSON.parse(__ENV.TEST_ACCESS_TOKENS_JSON);
    if (Array.isArray(parsed)) {
      TEST_ACCESS_TOKENS = parsed.filter((t) => typeof t === "string" && t.length > 0);
    }
  } catch {
    TEST_ACCESS_TOKENS = [];
  }
}

const homepageTrend = new Trend("oss_homepage_projects_ms", true);
const searchTrend = new Trend("oss_global_search_ms", true);
const dashboardTrend = new Trend("oss_member_dashboard_ms", true);
const eventRegTrend = new Trend("oss_event_registration_ms", true);
const syncJobsTrend = new Trend("oss_sync_and_jobs_ms", true);
const registrationServerErrors = new Counter("oss_event_reg_5xx");
const skippedAuthChecks = new Counter("oss_skipped_auth_checks");
const non5xxRate = new Rate("oss_non_5xx_rate");

const isPrdScale = PROFILE === "prd_scale";

// PRD Scale = 500 concurrent VUs total across all 5 scenarios:
//   200 homepage/projects + 120 search + 100 member dashboard + 50 event contention + 30 sync/webhooks = 500 VUs
export const options = {
  scenarios: {
    homepage_and_projects: {
      executor: "ramping-vus",
      exec: "homepageAndProjects",
      startVUs: isPrdScale ? 25 : 2,
      stages: isPrdScale
        ? [
            { duration: "1m", target: 200 },
            { duration: "3m", target: 200 },
            { duration: "30s", target: 0 },
          ]
        : [
            { duration: "10s", target: 10 },
            { duration: "20s", target: 10 },
            { duration: "10s", target: 0 },
          ],
    },
    global_search: {
      executor: "ramping-vus",
      exec: "globalSearch",
      startVUs: isPrdScale ? 15 : 2,
      stages: isPrdScale
        ? [
            { duration: "1m", target: 120 },
            { duration: "3m", target: 120 },
            { duration: "30s", target: 0 },
          ]
        : [
            { duration: "10s", target: 6 },
            { duration: "20s", target: 6 },
            { duration: "10s", target: 0 },
          ],
    },
    member_dashboard: {
      executor: "ramping-vus",
      exec: "memberDashboard",
      startVUs: isPrdScale ? 10 : 1,
      stages: isPrdScale
        ? [
            { duration: "1m", target: 100 },
            { duration: "3m", target: 100 },
            { duration: "30s", target: 0 },
          ]
        : [
            { duration: "10s", target: 4 },
            { duration: "20s", target: 4 },
            { duration: "10s", target: 0 },
          ],
    },
    event_registration_contention: {
      executor: "per-vu-iterations",
      exec: "eventRegistrationContention",
      vus: isPrdScale ? 50 : 3,
      iterations: 2,
      maxDuration: isPrdScale ? "3m" : "30s",
    },
    github_sync_and_jobs: {
      executor: "constant-vus",
      exec: "githubSyncAndJobs",
      vus: isPrdScale ? 30 : 2,
      duration: isPrdScale ? "4m" : "30s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    oss_non_5xx_rate: ["rate>0.995"],
    oss_event_reg_5xx: ["count==0"],
    oss_homepage_projects_ms: ["p(95)<500", "p(99)<1200"],
    oss_global_search_ms: ["p(95)<750", "p(99)<1500"],
    oss_member_dashboard_ms: ["p(95)<800", "p(99)<1600"],
    oss_event_registration_ms: ["p(95)<1000"],
    oss_sync_and_jobs_ms: ["p(95)<1000"],
  },
};

const SEARCH_QUERIES = [
  "open source",
  "typescript",
  "workshop",
  "postgresql",
  "contributor",
  "developer tools",
];

export function homepageAndProjects() {
  const homeRes = http.get(`${BASE_URL}/`, { tags: { scenario: "homepage" } });
  homepageTrend.add(homeRes.timings.duration);
  non5xxRate.add(homeRes.status < 500);
  check(homeRes, {
    "homepage status 200": (r) => r.status === 200,
  });

  const projectsRes = http.get(`${BASE_URL}/projects`, {
    tags: { scenario: "projects_directory" },
  });
  homepageTrend.add(projectsRes.timings.duration);
  non5xxRate.add(projectsRes.status < 500);
  check(projectsRes, {
    "projects directory status 200": (r) => r.status === 200,
  });

  sleep(0.5);
}

export function globalSearch() {
  const q = SEARCH_QUERIES[(__VU + __ITER) % SEARCH_QUERIES.length];
  const res = http.get(`${BASE_URL}/search?q=${encodeURIComponent(q)}`, {
    tags: { scenario: "global_search" },
  });
  searchTrend.add(res.timings.duration);
  non5xxRate.add(res.status < 500);
  check(res, {
    "search status 200": (r) => r.status === 200,
  });

  sleep(0.5);
}

export function memberDashboard() {
  if (!TEST_SESSION_COOKIE) {
    skippedAuthChecks.add(1);
    const publicCheck = http.get(`${BASE_URL}/api/auth/me`, {
      tags: { scenario: "member_dashboard_anon_guard" },
    });
    dashboardTrend.add(publicCheck.timings.duration);
    non5xxRate.add(publicCheck.status < 500);
    check(publicCheck, {
      "auth me unauthenticated returns 401/200 without 5xx": (r) => r.status < 500,
    });
    sleep(0.5);
    return;
  }

  const headers = { Cookie: TEST_SESSION_COOKIE };
  const meRes = http.get(`${BASE_URL}/api/auth/me`, {
    headers,
    tags: { scenario: "member_dashboard_me" },
  });
  dashboardTrend.add(meRes.timings.duration);
  non5xxRate.add(meRes.status < 500);
  check(meRes, {
    "auth me 200": (r) => r.status === 200,
  });

  const dashRes = http.get(`${BASE_URL}/dashboard/contributions`, {
    headers,
    tags: { scenario: "member_dashboard_contributions" },
  });
  dashboardTrend.add(dashRes.timings.duration);
  non5xxRate.add(dashRes.status < 500);
  check(dashRes, {
    "dashboard contributions 200": (r) => r.status === 200,
  });

  sleep(0.5);
}

export function eventRegistrationContention() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || TEST_ACCESS_TOKENS.length === 0) {
    skippedAuthChecks.add(1);
    const eventsRes = http.get(`${BASE_URL}/events`, {
      tags: { scenario: "events_public_fallback" },
    });
    eventRegTrend.add(eventsRes.timings.duration);
    non5xxRate.add(eventsRes.status < 500);
    check(eventsRes, {
      "events page status 200": (r) => r.status === 200,
    });
    sleep(0.25);
    return;
  }

  const token = TEST_ACCESS_TOKENS[(__VU - 1) % TEST_ACCESS_TOKENS.length];
  const res = http.post(
    `${SUPABASE_URL}/rest/v1/rpc/register_for_event`,
    JSON.stringify({ target_event_id: EVENT_CONTENTION_ID }),
    {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      tags: { scenario: "event_registration_rpc" },
    },
  );
  eventRegTrend.add(res.timings.duration);
  if (res.status >= 500) {
    registrationServerErrors.add(1);
  }
  non5xxRate.add(res.status < 500);
  check(res, {
    "register_for_event returns 200 or controlled 4xx capacity/eligibility error": (r) =>
      r.status === 200 || (r.status >= 400 && r.status < 500),
  });

  sleep(0.2);
}

export function githubSyncAndJobs() {
  const healthRes = http.get(`${BASE_URL}/api/health/sync`, {
    tags: { scenario: "sync_health" },
  });
  syncJobsTrend.add(healthRes.timings.duration);
  non5xxRate.add(healthRes.status < 500);
  check(healthRes, {
    "sync health responds without 5xx": (r) => r.status < 500,
  });

  if (GITHUB_WEBHOOK_SECRET) {
    const deliveryId = `loadtest-ping-${__VU}-${__ITER}-${Date.now()}`;
    const payload = JSON.stringify({ zen: "Keep it logically awesome.", hook_id: 1 });
    const sig = `sha256=${crypto.hmac("sha256", GITHUB_WEBHOOK_SECRET, payload, "hex")}`;
    const whRes = http.post(`${BASE_URL}/api/webhooks/github`, payload, {
      headers: {
        "Content-Type": "application/json",
        "x-github-event": "ping",
        "x-github-delivery": deliveryId,
        "x-hub-signature-256": sig,
      },
      tags: { scenario: "github_webhook_ping" },
    });
    syncJobsTrend.add(whRes.timings.duration);
    non5xxRate.add(whRes.status < 500);
    check(whRes, {
      "github webhook accepted without 5xx": (r) => r.status < 500,
    });
  }

  if (CRON_SECRET && __VU === 1 && __ITER === 0) {
    const cronRes = http.get(`${BASE_URL}/api/cron/recalculate-scores`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      tags: { scenario: "cron_recalculate_scores" },
    });
    syncJobsTrend.add(cronRes.timings.duration);
    non5xxRate.add(cronRes.status < 500);
  }

  sleep(1);
}
