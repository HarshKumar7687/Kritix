import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import type { Request, RequestHandler } from "express";
import type { UserRole } from "../models/User.js";
import { UserModel } from "../models/User.js";
import { env } from "../config/env.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { forbidden, unauthorized } from "../http/errors.js";

export interface AuthContext {
  userId: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function issueAccessToken(userId: string, role: UserRole): string {
  const expiresIn = env.JWT_EXPIRES_IN as NonNullable<SignOptions["expiresIn"]>;
  return jwt.sign(
    { role },
    env.JWT_SECRET,
    {
      subject: userId,
      issuer: "kritix-api",
      audience: "kritix-client",
      expiresIn,
    },
  );
}

export const authenticate: RequestHandler = asyncHandler(async (request, _response, next) => {
  const authorization = request.header("authorization");
  const match = authorization?.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  if (!match?.[1]) throw unauthorized("A valid Bearer access token is required.");

  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(match[1], env.JWT_SECRET, { issuer: "kritix-api", audience: "kritix-client" });
  } catch {
    throw unauthorized("The access token is invalid or expired.");
  }
  if (typeof decoded === "string" || typeof decoded.sub !== "string") {
    throw unauthorized("The access token is invalid.");
  }

  const user = await UserModel.findById(decoded.sub).select("role").lean();
  if (!user) throw unauthorized("The account for this access token no longer exists.");
  request.auth = { userId: user._id.toString(), role: user.role };
  next();
});

export function getAuthContext(request: Request): AuthContext {
  if (!request.auth) throw unauthorized();
  return request.auth;
}

export function requireGlobalRole(...roles: UserRole[]): RequestHandler {
  return (request, _response, next) => {
    try {
      const auth = getAuthContext(request);
      if (!roles.includes(auth.role)) throw forbidden("Your account role does not allow this action.");
      next();
    } catch (error) {
      next(error);
    }
  };
}
