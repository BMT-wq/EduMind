import { isIP } from "node:net";
import { AppError } from "./errors";

type Bucket = { count: number; resetAt: number };

/** Auth endpoint limits (A-17 hardening). */
export const LOGIN_RATE_LIMIT = 10;
export const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
export const FORGOT_RATE_LIMIT = 5;
export const FORGOT_RATE_WINDOW_MS = 15 * 60 * 1000;

const MAX_BUCKETS = 5000;
const SWEEP_INTERVAL_MS = 60_000;
const buckets = new Map<string, Bucket>();
let lastSweepAt = 0;

function sweepExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  lastSweepAt = now;
}

/**
 * In-memory fixed-window rate limiter.
 * shortcut: buckets are per Node.js process and reset on restart; single-instance
 * MVP only. Move to a shared store (Redis/PostgreSQL) before running multiple
 * processes, replicas or serverless instances. See docs/DEPLOYMENT.md.
 */
export function assertRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): void {
  if (now - lastSweepAt >= SWEEP_INTERVAL_MS) sweepExpired(now);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (!bucket && buckets.size >= MAX_BUCKETS) {
      sweepExpired(now);
      if (buckets.size >= MAX_BUCKETS) {
        let oldestKey: string | null = null;
        let oldestReset = Number.POSITIVE_INFINITY;
        for (const [k, b] of buckets) {
          if (b.resetAt < oldestReset) {
            oldestReset = b.resetAt;
            oldestKey = k;
          }
        }
        if (oldestKey) buckets.delete(oldestKey);
      }
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (bucket.count >= limit) {
    throw new AppError(429, "RATE_LIMITED", "Bạn thao tác quá nhiều lần. Vui lòng thử lại sau ít phút.");
  }
  bucket.count += 1;
}

/**
 * Trusted proxy contract: exactly one reverse proxy appends the real peer IP as
 * the LAST X-Forwarded-For entry, and the app port is not exposed directly.
 * Returns null when TRUST_PROXY is off or the header is missing/invalid.
 */
export function clientIp(request: Request): string | null {
  if (process.env.TRUST_PROXY !== "true") return null;
  const last = request.headers.get("x-forwarded-for")?.split(",").pop()?.trim();
  return last && isIP(last) ? last : null;
}

/**
 * Falls back to the normalized account in production when no trusted IP exists,
 * so unrelated users never share one bucket. With neither IP nor account:
 * fail closed in production, use a local-dev bucket otherwise. No PII is logged.
 */
export function clientRateKey(request: Request, scope: string, account?: string): string {
  const ip = clientIp(request);
  if (ip) return `${scope}:ip:${ip}`;
  const normalizedAccount = account?.trim().toLowerCase();
  if (normalizedAccount) return `${scope}:account:${normalizedAccount}`;
  if (process.env.NODE_ENV === "production") {
    throw new AppError(500, "RATE_LIMIT_CONFIG", "Cấu hình giới hạn tần suất chưa sẵn sàng.");
  }
  return `${scope}:local`;
}

/** Test helper only. */
export function resetRateLimits(): void {
  buckets.clear();
  lastSweepAt = 0;
}

/** Test helper only. */
export function rateLimitBucketCount(): number {
  return buckets.size;
}
