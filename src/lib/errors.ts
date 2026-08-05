// Base for the typed errors Route Handlers catch and turn into the response
// envelope's { error: { code, message } } shape (architecture.md API contract).
export class AppError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden") {
    super(message, "FORBIDDEN", 403);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Not signed in") {
    super(message, "UNAUTHORIZED", 401);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found") {
    super(message, "NOT_FOUND", 404);
  }
}

// Distinct from zod's VALIDATION_ERROR (422) — that's for malformed input shape; this
// is for input that's shaped correctly but couldn't actually be fulfilled (e.g. a
// pasted link with no parseable event date).
export class UnprocessableError extends AppError {
  constructor(message = "Couldn't process this request") {
    super(message, "UNPROCESSABLE", 422);
  }
}
