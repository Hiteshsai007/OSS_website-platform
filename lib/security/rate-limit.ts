import { createHash, createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const MAX_MEMORY_BUCKETS = 2000;
const memoryWindows = new Map<
  string,
  { count: number; windowStartMs: number; lockedUntilMs: number }
>();

function pruneMemoryWindows(nowMs: number, windowMs: number) {
  for (const [key, entry] of memoryWindows.entries()) {
    const windowExpired = nowMs - entry.windowStartMs >= windowMs;
    const lockExpired = entry.lockedUntilMs === 0 || nowMs >= entry.lockedUntilMs;
    if (windowExpired && lockExpired) {
      memoryWindows.delete(key);
    }
  }

  while (memoryWindows.size >= MAX_MEMORY_BUCKETS) {
    const oldestKey = memoryWindows.keys().next().value;
    if (!oldestKey) break;
    memoryWindows.delete(oldestKey);
  }
}

export function extractClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export function hashRateLimitKey(scope: string, identifier: string): string {
  const normalized = `${scope}:${identifier.trim().toLowerCase()}`;
  const hmacSecret =
    process.env.RATE_LIMIT_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.CRON_SECRET?.trim();

  const digest = hmacSecret
    ? createHmac("sha256", hmacSecret).update(normalized).digest("hex").slice(0, 40)
    : createHash("sha256").update(normalized).digest("hex").slice(0, 40);

  return `${scope}:${digest}`;
}

function consumeMemoryRateLimit(
  key: string,
  maxAttempts: number,
  windowSeconds: number,
  lockSeconds: number,
): RateLimitResult {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const lockMs = lockSeconds * 1000;

  if (memoryWindows.size > 250) {
    pruneMemoryWindows(now, windowMs);
  }

  const current = memoryWindows.get(key);

  if (current && current.lockedUntilMs > now) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((current.lockedUntilMs - now) / 1000)),
    };
  }

  if (!current || now - current.windowStartMs >= windowMs || (current.lockedUntilMs > 0 && now >= current.lockedUntilMs)) {
    memoryWindows.set(key, { count: 1, windowStartMs: now, lockedUntilMs: 0 });
    return {
      allowed: true,
      remaining: Math.max(0, maxAttempts - 1),
      retryAfterSeconds: 0,
    };
  }

  const nextCount = current.count + 1;
  if (nextCount > maxAttempts) {
    const lockedUntilMs = lockMs > 0 ? now + lockMs : current.windowStartMs + windowMs;
    memoryWindows.set(key, { ...current, count: nextCount, lockedUntilMs });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - now) / 1000)),
    };
  }

  memoryWindows.set(key, { ...current, count: nextCount });
  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - nextCount),
    retryAfterSeconds: 0,
  };
}

export async function consumeSharedRateLimit({
  supabase,
  scope,
  identifier,
  maxAttempts,
  windowSeconds,
  lockSeconds = windowSeconds,
}: {
  supabase: SupabaseClient | null;
  scope: string;
  identifier: string;
  maxAttempts: number;
  windowSeconds: number;
  lockSeconds?: number;
}): Promise<RateLimitResult> {
  const key = hashRateLimitKey(scope, identifier);

  if (supabase) {
    try {
      const { data, error } = await supabase.rpc("consume_auth_rate_limit", {
        p_key: key,
        p_max: maxAttempts,
        p_window_seconds: windowSeconds,
        p_lock_seconds: lockSeconds,
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (!error && row && typeof row.allowed === "boolean") {
        return {
          allowed: row.allowed,
          remaining: Number(row.remaining ?? 0),
          retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
        };
      }
      if (error) {
        console.warn("Shared rate limit RPC failed; using local fallback.", { scope, code: error.code });
      }
    } catch {
      // Fallback to bounded in-memory window if RPC is unavailable
    }
  }

  return consumeMemoryRateLimit(key, maxAttempts, windowSeconds, lockSeconds);
}
