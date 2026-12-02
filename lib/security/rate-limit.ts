import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const memoryWindows = new Map<
  string,
  { count: number; windowStartMs: number; lockedUntilMs: number | null }
>();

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

export function hashRateLimitKey(scope: string, rawIdentifier: string): string {
  const digest = createHash("sha256")
    .update(`${scope}:${rawIdentifier.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
  return `${scope}:${digest}`;
}

function consumeMemoryRateLimit({
  key,
  maxAttempts,
  windowSeconds,
  lockSeconds,
}: {
  key: string;
  maxAttempts: number;
  windowSeconds: number;
  lockSeconds: number;
}): RateLimitResult {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const lockMs = lockSeconds * 1000;
  const current = memoryWindows.get(key);

  if (current?.lockedUntilMs && current.lockedUntilMs > now) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((current.lockedUntilMs - now) / 1000)),
    };
  }

  if (
    !current ||
    current.windowStartMs + windowMs <= now ||
    (current.lockedUntilMs !== null && current.lockedUntilMs <= now)
  ) {
    memoryWindows.set(key, { count: 1, windowStartMs: now, lockedUntilMs: null });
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
    } catch {
      // Fallback to process window only if DB RPC is unavailable locally
    }
  }

  return consumeMemoryRateLimit({ key, maxAttempts, windowSeconds, lockSeconds });
}
