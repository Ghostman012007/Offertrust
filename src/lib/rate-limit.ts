import { RateLimitError } from "@/lib/errors";

export interface RateLimitRule {
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
}

const MAX_BUCKETS = 10_000;

/**
 * Sliding-window in-memory rate limiter with bounded bucket eviction.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();

  public check(key: string, rule: RateLimitRule, nowMs = Date.now()): RateLimitResult {
    const windowStart = nowMs - rule.windowMs;
    let entry = this.buckets.get(key);

    if (!entry) {
      if (this.buckets.size >= MAX_BUCKETS) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.buckets.delete(oldestKey);
        }
      }
      entry = { timestamps: [] };
      this.buckets.set(key, entry);
    }

    entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);

    if (entry.timestamps.length >= rule.maxRequests) {
      const oldestInWindow = entry.timestamps[0] ?? nowMs;
      const resetAt = oldestInWindow + rule.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - nowMs) / 1000));
      return {
        allowed: false,
        limit: rule.maxRequests,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      };
    }

    entry.timestamps.push(nowMs);
    const oldestInWindow = entry.timestamps[0] ?? nowMs;
    return {
      allowed: true,
      limit: rule.maxRequests,
      remaining: Math.max(0, rule.maxRequests - entry.timestamps.length),
      resetAt: oldestInWindow + rule.windowMs,
      retryAfterSeconds: 0,
    };
  }

  public reset(): void {
    this.buckets.clear();
  }
}

export const authRateLimiter = new SlidingWindowRateLimiter();

export const AUTH_RATE_LIMITS = {
  register: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
  session: { maxRequests: 15, windowMs: 15 * 60 * 1000 },
  logout: { maxRequests: 30, windowMs: 15 * 60 * 1000 },
  me: { maxRequests: 60, windowMs: 60 * 1000 },
  "consent-request": { maxRequests: 30, windowMs: 15 * 60 * 1000 },
  "fraud-report": { maxRequests: 20, windowMs: 15 * 60 * 1000 },
  appeal: { maxRequests: 15, windowMs: 15 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export function extractClientIdentifier(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }
  return "unknown-client";
}

export function enforceRateLimit(
  request: Request,
  bucketName: keyof typeof AUTH_RATE_LIMITS,
  limiter: SlidingWindowRateLimiter = authRateLimiter,
): RateLimitResult {
  const ip = extractClientIdentifier(request);
  const result = limiter.check(`${bucketName}:${ip}`, AUTH_RATE_LIMITS[bucketName]);
  if (!result.allowed) {
    throw new RateLimitError(result.retryAfterSeconds);
  }
  return result;
}
