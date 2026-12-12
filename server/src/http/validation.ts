import { z, ZodError, type ZodTypeAny } from "zod";
import { validateAppAst, type AppAst } from "@kritix/shared";
import { badRequest } from "./errors.js";

export function parseInput<TSchema extends ZodTypeAny>(schema: TSchema, value: unknown): z.output<TSchema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    throw badRequest("Request validation failed.", details);
  }
  return result.data;
}

export function parseAppAst(value: unknown): AppAst {
  try {
    return validateAppAst(value);
  } catch (error) {
    if (error instanceof ZodError) {
      throw badRequest(
        "The app AST is invalid.",
        error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      );
    }
    if (error instanceof Error) throw badRequest(error.message);
    throw badRequest("The app AST is invalid.");
  }
}

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Expected a valid MongoDB object id.");
export const slugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "Use a lowercase URL slug.");
export const collectionNameSchema = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/, "Invalid collection name.");
