import { Types } from "mongoose";
import { WorkspaceModel, type WorkspaceDocument, type WorkspaceRole } from "../models/Workspace.js";
import type { AuthContext } from "../middleware/authenticate.js";
import { forbidden, notFound } from "../http/errors.js";

export async function requireWorkspaceAccess(
  workspaceId: string | Types.ObjectId,
  auth: AuthContext,
  allowedRoles: WorkspaceRole[],
): Promise<WorkspaceDocument> {
  const workspace = await WorkspaceModel.findById(workspaceId);
  if (!workspace) throw notFound("Workspace not found.");
  if (auth.role === "admin") return workspace;

  const membership = workspace.members.find((member) => member.userId.toString() === auth.userId);
  if (!membership) throw forbidden("You are not a member of this workspace.");
  if (!allowedRoles.includes(membership.role)) throw forbidden("Your workspace role does not allow this action.");
  return workspace;
}

export const workspaceReaders: WorkspaceRole[] = ["owner", "admin", "editor", "viewer"];
export const workspaceEditors: WorkspaceRole[] = ["owner", "admin", "editor"];
