export class AppError extends Error {
  constructor(message, { status = 500, code = "INTERNAL_ERROR", cause } = {}) {
    super(message, { cause });
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
  }
}

export class NotFoundError extends AppError {
  constructor(resource) {
    super(`${resource} not found`, { status: 404, code: "NOT_FOUND" });
  }
}

export class ValidationError extends AppError {
  constructor(message, details = []) {
    super(message, { status: 400, code: "VALIDATION_ERROR" });
    this.details = details;
  }
}

export class PersistenceError extends AppError {
  constructor(message, cause) {
    super(message, { status: 503, code: "PERSISTENCE_ERROR", cause });
  }
}

export class AuthenticationError extends AppError {
  constructor(message = "Authentication required") {
    super(message, { status: 401, code: "UNAUTHENTICATED" });
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "Insufficient permission") {
    super(message, { status: 403, code: "FORBIDDEN" });
  }
}
