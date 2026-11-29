import { NextResponse } from "next/server";
import { ZodError } from "zod";

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "INVALID_TOKEN"
  | "SESSION_EXPIRED"
  | "FORBIDDEN"
  | "EMAIL_NOT_VERIFIED"
  | "ACCOUNT_SUSPENDED"
  | "ROLE_SELF_ASSIGNMENT_FORBIDDEN"
  | "CSRF_ORIGIN_MISMATCH"
  | "EMAIL_ALREADY_EXISTS"
  | "USER_NOT_FOUND"
  | "NOT_FOUND"
  | "CONFLICT"
  | "EVIDENCE_BUNDLE_LOCKED"
  | "EVIDENCE_HASH_MISMATCH"
  | "NON_QUALIFYING_EVIDENCE"
  | "RATE_LIMIT_EXCEEDED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Invalid request payload.") {
    super(400, "VALIDATION_ERROR", message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    code: Extract<
      ApiErrorCode,
      "UNAUTHENTICATED" | "INVALID_TOKEN" | "SESSION_EXPIRED"
    > = "UNAUTHENTICATED",
    message = "Authentication required.",
  ) {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    code: Extract<
      ApiErrorCode,
      | "FORBIDDEN"
      | "EMAIL_NOT_VERIFIED"
      | "ACCOUNT_SUSPENDED"
      | "ROLE_SELF_ASSIGNMENT_FORBIDDEN"
      | "CSRF_ORIGIN_MISMATCH"
      | "NON_QUALIFYING_EVIDENCE"
    > = "FORBIDDEN",
    message = "You do not have permission to perform this action.",
  ) {
    super(403, code, message);
  }
}

export class ConflictError extends AppError {
  constructor(
    code: Extract<
      ApiErrorCode,
      "EMAIL_ALREADY_EXISTS" | "CONFLICT" | "EVIDENCE_BUNDLE_LOCKED" | "EVIDENCE_HASH_MISMATCH"
    > = "CONFLICT",
    message = "Resource already exists.",
  ) {
    super(409, code, message);
  }
}

export class NotFoundError extends AppError {
  constructor(
    code: Extract<ApiErrorCode, "USER_NOT_FOUND" | "NOT_FOUND"> = "NOT_FOUND",
    message = "Requested resource was not found.",
  ) {
    super(404, code, message);
  }
}

export class RateLimitError extends AppError {
  constructor(retryAfterSeconds: number) {
    super(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Too many authentication attempts. Please wait before retrying.",
      {
        "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))),
      },
    );
  }
}

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    issues?: Array<{ path: string; message: string }>;
  };
}

/**
 * Converts any thrown error into a sanitized JSON response without stack traces or internal leaks.
 */
export function toErrorResponse(error: unknown): NextResponse<ApiErrorBody> {
  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      {
        status: error.status,
        headers: error.headers,
      },
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          issues: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      },
      { status: 400 },
    );
  }

  if (error instanceof SyntaxError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Malformed JSON request body.",
        },
      },
      { status: 400 },
    );
  }

  console.error("[API_INTERNAL_ERROR]", error instanceof Error ? error.message : "Unknown error");

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      },
    },
    { status: 500 },
  );
}
