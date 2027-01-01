import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export interface RequestWithMeta extends Request {
  requestId?: string;
  rawBody?: Buffer;
}

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly details?: Record<string, unknown>;

  constructor(statusCode: number, message: string, options: { code?: string; details?: Record<string, unknown> } = {}) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = options.code;
    this.details = options.details;
  }
}

/**
 * Captures raw HTTP request bytes during express.json() parsing so HMAC
 * webhook signatures are verified against exact wire bytes.
 */
export function captureRawBody(req: Request, _res: Response, buf: Buffer): void {
  if (buf && buf.length > 0) {
    (req as RequestWithMeta).rawBody = Buffer.from(buf);
  }
}

/**
 * Applies iframe-safe security headers, assigns a correlation X-Request-Id,
 * and appends Server-Timing duration metadata.
 */
export function securityHeadersAndTiming(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const startNs = process.hrtime.bigint();
    const rawHeader = req.header('x-request-id');
    const requestId =
      rawHeader && /^[a-zA-Z0-9._-]{1,64}$/.test(rawHeader)
        ? rawHeader
        : crypto.randomUUID();

    (req as RequestWithMeta).requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
    }

    const origWriteHead = res.writeHead.bind(res);
    (res as unknown as { writeHead: (...args: unknown[]) => Response }).writeHead = (...args: unknown[]) => {
      const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      if (!res.headersSent) {
        res.setHeader('Server-Timing', `app;dur=${durMs.toFixed(1)}`);
      }
      return origWriteHead(...(args as Parameters<typeof origWriteHead>));
    };

    next();
  };
}

export interface RateLimiterController {
  middleware: (bucket: string, maxPerWindow: number) => RequestHandler;
  stopCleanup: () => void;
  getTrackedBucketCount: () => number;
}

/**
 * Creates a bounded in-memory sliding-window rate limiter keyed by authenticated UID or client IP.
 */
export function createRateLimiter(options: { windowMs?: number; maxKeys?: number } = {}): RateLimiterController {
  const windowMs = Math.max(1000, options.windowMs ?? 60_000);
  const maxKeys = Math.max(100, options.maxKeys ?? 10_000);
  const rateBuckets = new Map<string, number[]>();

  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of rateBuckets) {
      const kept = timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, kept);
    }
  }, Math.min(windowMs, 60_000));
  cleanupTimer.unref();

  const middleware = (bucket: string, maxPerWindow: number): RequestHandler => {
    return (req: Request, res: Response, next: NextFunction) => {
      const authUser = (req as Request & { user?: { uid?: string } }).user?.uid;
      const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
      const key = `${bucket}:${authUser || rawIp}`;
      const now = Date.now();
      const windowStart = now - windowMs;

      const hits = (rateBuckets.get(key) || []).filter((t) => t > windowStart);
      res.setHeader('RateLimit-Limit', String(maxPerWindow));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, maxPerWindow - hits.length - 1)));
      if (hits.length >= maxPerWindow) {
        const retryAfterSec = Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          error: 'Rate limit exceeded. Please wait briefly before retrying.',
          code: 'RATE_LIMITED',
          requestId: (req as RequestWithMeta).requestId,
        });
        return;
      }

      if (!rateBuckets.has(key) && rateBuckets.size >= maxKeys) {
        const oldestKey = rateBuckets.keys().next().value;
        if (oldestKey !== undefined) rateBuckets.delete(oldestKey);
      }

      hits.push(now);
      rateBuckets.set(key, hits);
      next();
    };
  };

  return {
    middleware,
    stopCleanup: () => clearInterval(cleanupTimer),
    getTrackedBucketCount: () => rateBuckets.size,
  };
}
