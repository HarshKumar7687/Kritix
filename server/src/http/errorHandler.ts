import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { HttpError } from "./errors.js";
import { env } from "../config/env.js";

export const notFoundHandler: RequestHandler = (_request, _response, next) => {
  next(new HttpError(404, "NOT_FOUND", "The requested endpoint was not found."));
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
  if (response.destroyed || response.headersSent) return;
  let normalized: HttpError;
  if (error instanceof HttpError) {
    normalized = error;
  } else if (error instanceof ZodError) {
    normalized = new HttpError(400, "BAD_REQUEST", "Request validation failed.");
  } else if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    normalized = new HttpError(400, "BAD_REQUEST", "The submitted data is invalid.");
  } else if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
    normalized = new HttpError(409, "CONFLICT", "A resource with those unique values already exists.");
  } else if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.too.large") {
    normalized = new HttpError(413, "PAYLOAD_TOO_LARGE", "The request body exceeds the 1 MB limit.");
  } else if (typeof error === "object" && error !== null && "status" in error && typeof error.status === "number" && error.status >= 400 && error.status < 500) {
    normalized = new HttpError(error.status, "BAD_REQUEST", "The request could not be processed.");
  } else {
    normalized = new HttpError(500, "INTERNAL_SERVER_ERROR", "An unexpected server error occurred.");
    if (env.NODE_ENV !== "test") console.error(error);
  }

  const body: { error: { code: string; message: string; details?: unknown } } = {
    error: { code: normalized.code, message: normalized.message },
  };
  if (normalized.details !== undefined && normalized.statusCode < 500) body.error.details = normalized.details;
  response.status(normalized.statusCode).json(body);
};
