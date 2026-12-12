import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import type { Request } from "express";
import { Types } from "mongoose";
import { EndUserAccountModel, type EndUserAccountShape } from "../models/EndUserAccount.js";
import type { AppShape } from "../models/App.js";
import { env } from "../config/env.js";
import { forbidden, unauthorized } from "../http/errors.js";

const tokenAudience = "kritix-end-user";
const tokenLifetime = "12h" as NonNullable<SignOptions["expiresIn"]>;

type RuntimeApp = AppShape & { _id: Types.ObjectId };
export type EndUserAccountDocument = EndUserAccountShape & { _id: Types.ObjectId };

export function issueEndUserAccessToken(accountId: string, appId: string): string {
  return jwt.sign(
    { tokenType: "end-user", appId },
    env.JWT_SECRET,
    { subject: accountId, issuer: "kritix-api", audience: tokenAudience, expiresIn: tokenLifetime },
  );
}

export async function optionalEndUser(request: Request, app: RuntimeApp): Promise<EndUserAccountDocument | null> {
  const authorization = request.header("authorization");
  if (!authorization) return null;
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  if (!match?.[1]) throw unauthorized("A valid end-user Bearer token is required.");

  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(match[1], env.JWT_SECRET, { issuer: "kritix-api", audience: tokenAudience });
  } catch {
    throw unauthorized("The end-user session is invalid or expired.");
  }
  if (typeof decoded === "string" || typeof decoded.sub !== "string" || decoded.tokenType !== "end-user" || typeof decoded.appId !== "string") {
    throw unauthorized("The end-user session is invalid.");
  }
  if (decoded.appId !== app._id.toString()) throw forbidden("This end-user session belongs to a different app.");

  const account = await EndUserAccountModel.findOne({ _id: decoded.sub, appId: app._id, workspaceId: app.workspaceId, isActive: true }).lean();
  if (!account) throw unauthorized("The end-user account is no longer active.");
  return account as EndUserAccountDocument;
}
