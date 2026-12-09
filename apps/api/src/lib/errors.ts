import type { NextFunction, Request, Response } from 'express';
import { ZodError } from '@trustlayer/validation';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = 'Authentication required') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = 'Insufficient permissions') {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends ApiError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ValidationError extends ApiError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class ConflictError extends ApiError {
  constructor(message = 'Resource conflict') {
    super(409, 'CONFLICT', message);
  }
}

export class PayloadTooLargeError extends ApiError {
  constructor(message = 'Payload exceeds maximum allowed size') {
    super(413, 'PAYLOAD_TOO_LARGE', message);
  }
}

function logServerError(err: unknown, req: Request): void {
  const errObj = err as
    | { code?: unknown; message?: unknown; name?: unknown }
    | undefined;
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'api_internal_error',
      method: req.method,
      path: req.originalUrl ?? req.path,
      errorName: err instanceof Error ? err.name : typeof err,
      ...(typeof errObj?.code === 'string' ? { errorCode: errObj.code } : {}),
      errorMessage: err instanceof Error ? err.message : String(err),
    }),
  );
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ApiError) {
    if (err.statusCode >= 500) {
      logServerError(err, req);
    }
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.flatten(),
      },
    });
    return;
  }

  logServerError(err, req);
  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}
