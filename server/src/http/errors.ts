export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const badRequest = (message: string, details?: unknown): HttpError =>
  new HttpError(400, "BAD_REQUEST", message, details);

export const unauthorized = (message = "Authentication is required."): HttpError =>
  new HttpError(401, "UNAUTHENTICATED", message);

export const forbidden = (message = "You do not have permission to perform this action."): HttpError =>
  new HttpError(403, "FORBIDDEN", message);

export const notFound = (message = "The requested resource was not found."): HttpError =>
  new HttpError(404, "NOT_FOUND", message);

export const conflict = (message: string): HttpError => new HttpError(409, "CONFLICT", message);
