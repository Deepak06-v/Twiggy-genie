import type { NextFunction, Request, Response } from "express";
import { TwiggyError } from "@twiggy/shared";

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitStore {
  readonly kind: "redis-rest" | "memory";
  increment(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>;
}

/**
 * Shared Redis REST store (compatible with Upstash / Redis HTTP proxies via REDIS_REST_URL + REDIS_REST_TOKEN).
 */
class RedisRestRateLimitStore implements RateLimitStore {
  public readonly kind = "redis-rest" as const;
  private readonly url: string;
  private readonly token: string;

  constructor(url: string, token: string) {
    this.url = url.replace(/\/$/, "");
    this.token = token;
  }

  async increment(key: string, windowMs: number): Promise<{ count: number; resetAt: number }> {
    const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
    const resp = await fetch(`${this.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, String(windowSec), "NX"],
        ["TTL", key],
      ]),
    });
    if (!resp.ok) {
      throw new Error(`Redis rate-limit backend returned HTTP ${resp.status}`);
    }
    const results = (await resp.json()) as Array<{ result?: number }>;
    const count = Number(results[0]?.result ?? 1);
    const ttl = Number(results[2]?.result ?? windowSec);
    return { count, resetAt: Date.now() + Math.max(1, ttl) * 1000 };
  }
}

class InMemoryRateLimitStore implements RateLimitStore {
  public readonly kind = "memory" as const;
  private readonly buckets = new Map<string, Bucket>();

  constructor() {
    const timer = setInterval(() => {
      const now = Date.now();
      for (const [key, bucket] of this.buckets.entries()) {
        if (bucket.resetAt <= now) this.buckets.delete(key);
      }
    }, 60_000);
    timer.unref();
  }

  async increment(key: string, windowMs: number): Promise<{ count: number; resetAt: number }> {
    const now = Date.now();
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= now) {
      const bucket = { count: 1, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
      return bucket;
    }
    current.count++;
    return current;
  }
}

let sharedStore: RateLimitStore | null = null;
let warnedMemoryFallback = false;

export function getRateLimitStore(): RateLimitStore {
  if (sharedStore) return sharedStore;
  const redisUrl = (process.env.REDIS_REST_URL ?? "").trim();
  const redisToken = (process.env.REDIS_REST_TOKEN ?? "").trim();
  if (redisUrl && redisToken) {
    sharedStore = new RedisRestRateLimitStore(redisUrl, redisToken);
    return sharedStore;
  }
  if (process.env.REQUIRE_REDIS_RATE_LIMIT === "true") {
    throw new Error(
      "REQUIRE_REDIS_RATE_LIMIT=true, but REDIS_REST_URL / REDIS_REST_TOKEN are not configured.",
    );
  }
  if (process.env.NODE_ENV === "production" && !warnedMemoryFallback) {
    warnedMemoryFallback = true;
    console.warn(
      "[rate-limit] WARNING: Using in-memory fallback rate limiter. Configure REDIS_REST_URL and REDIS_REST_TOKEN for distributed production rate limiting.",
    );
  }
  sharedStore = new InMemoryRateLimitStore();
  return sharedStore;
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number; name: string }) {
  const store = getRateLimitStore();

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      const key = `twg:rl:${options.name}:${ip}`;
      const { count, resetAt } = await store.increment(key, options.windowMs);

      res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
      res.setHeader("X-RateLimit-Remaining", String(Math.max(0, options.maxRequests - count)));
      res.setHeader("X-RateLimit-Store", store.kind);
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))));

      if (count > options.maxRequests) {
        return next(
          new TwiggyError(
            "RATE_LIMITED",
            `Rate limit exceeded for ${options.name}. Please wait before retrying.`,
            429,
          ),
        );
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
