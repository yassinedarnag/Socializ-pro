import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { classifyDbError } from '../db/helpers.ts';
import { logger } from '../lib/logger.ts';
import { HttpError, type RequestWithMeta } from './security.ts';

/**
 * Wraps async Express handlers so rejected promises forward cleanly to errorHandler.
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** Some addresses end with a secret (webhooks, private links). It does not belong in the log. */
const loggedPath = (path: string) => path.replace(/[\w-]{32,}/g, '…');

/**
 * Express global error-handling middleware. Never leaks stack traces or raw secrets in production.
 */
export const globalErrorHandler: ErrorRequestHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestId = (req as RequestWithMeta).requestId;

  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(requestId ? { requestId } : {}),
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  // Handle malformed JSON request bodies from express.json()
  if (
    err instanceof SyntaxError &&
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      error: 'Malformed JSON request body.',
      code: 'INVALID_JSON',
      ...(requestId ? { requestId } : {}),
    });
    return;
  }

  // Handle oversized request bodies
  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    res.status(413).json({
      error: 'Request payload exceeds the maximum allowed size.',
      code: 'PAYLOAD_TOO_LARGE',
      ...(requestId ? { requestId } : {}),
    });
    return;
  }

  const dbClassified = classifyDbError(err);
  if (dbClassified.isDatabaseError) {
    logger.error('Database error handled globally', {
      requestId,
      method: req.method,
      path: loggedPath(req.path),
      code: dbClassified.code,
      err,
    });
    res.status(dbClassified.httpStatus).json({
      error: dbClassified.message,
      ...(dbClassified.code ? { code: dbClassified.code } : {}),
      ...(requestId ? { requestId } : {}),
    });
    return;
  }

  logger.error('Unhandled API error', {
    requestId,
    method: req.method,
    path: loggedPath(req.path),
    err,
  });

  res.status(500).json({
    error: 'An unexpected server error occurred. Please try again later.',
    code: 'INTERNAL_ERROR',
    ...(requestId ? { requestId } : {}),
  });
};
