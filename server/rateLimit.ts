import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  timestamps: number[];
}

export interface RateLimitConfig {
  name: string;
  windowMs: number;
  maxRequests: number;
  dailyMaxRequests?: number;
  message?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function extractClientKey(req: Request): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return ip.replace(/^::ffff:/, '');
}

export function createRateLimiter(config: RateLimitConfig) {
  const windowBuckets = new Map<string, Bucket>();
  const dailyBuckets = new Map<string, Bucket>();
  let lastPrune = Date.now();

  function pruneIfNeeded(now: number) {
    if (now - lastPrune < 5 * 60 * 1000) return;
    lastPrune = now;
    for (const [key, bucket] of windowBuckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < config.windowMs);
      if (bucket.timestamps.length === 0) windowBuckets.delete(key);
    }
    for (const [key, bucket] of dailyBuckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < DAY_MS);
      if (bucket.timestamps.length === 0) dailyBuckets.delete(key);
    }
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    pruneIfNeeded(now);

    const key = `${config.name}:${extractClientKey(req)}`;

    const winBucket = windowBuckets.get(key) ?? { timestamps: [] };
    winBucket.timestamps = winBucket.timestamps.filter((ts) => now - ts < config.windowMs);

    const remainingWindow = Math.max(0, config.maxRequests - winBucket.timestamps.length);
    const resetSeconds = Math.ceil(
      ((winBucket.timestamps[0] ? winBucket.timestamps[0] + config.windowMs : now + config.windowMs) - now) / 1000
    );

    res.setHeader('RateLimit-Limit', String(config.maxRequests));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, remainingWindow - 1)));
    res.setHeader('RateLimit-Reset', String(Math.max(1, resetSeconds)));

    if (winBucket.timestamps.length >= config.maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, resetSeconds)));
      res.status(429).json({
        error:
          config.message ||
          'Too many requests. Please wait a few minutes before trying again.',
      });
      return;
    }

    if (config.dailyMaxRequests) {
      const dayBucket = dailyBuckets.get(key) ?? { timestamps: [] };
      dayBucket.timestamps = dayBucket.timestamps.filter((ts) => now - ts < DAY_MS);
      if (dayBucket.timestamps.length >= config.dailyMaxRequests) {
        const dayRetry = Math.ceil(((dayBucket.timestamps[0] + DAY_MS) - now) / 1000);
        res.setHeader('Retry-After', String(Math.max(60, dayRetry)));
        res.status(429).json({
          error: 'Daily AI advisor quota reached for this connection. Please try again tomorrow.',
        });
        return;
      }
      dayBucket.timestamps.push(now);
      dailyBuckets.set(key, dayBucket);
    }

    winBucket.timestamps.push(now);
    windowBuckets.set(key, winBucket);
    next();
  };
}

export const aiChatRateLimiter = createRateLimiter({
  name: 'ai-hair-chat',
  windowMs: 10 * 60 * 1000, // 10 minutes
  maxRequests: 10,
  dailyMaxRequests: 40,
  message: 'AI Hair Advisor rate limit reached (10 messages per 10 minutes). Please pause briefly.',
});

export const bookingWriteRateLimiter = createRateLimiter({
  name: 'booking-write',
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many booking requests. Please wait a moment and try again.',
});
