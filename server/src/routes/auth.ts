import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { UserModel, type UserRole } from "../models/User.js";
import { WorkspaceModel } from "../models/Workspace.js";
import { authenticate, getAuthContext, issueAccessToken } from "../middleware/authenticate.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { conflict, HttpError, notFound } from "../http/errors.js";
import { parseInput } from "../http/validation.js";

const router = Router();

const registerSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(6).max(128),
    name: z.string().trim().min(1).max(120),
    workspaceName: z.string().trim().min(1).max(120),
  })
  .strict();

const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();

function publicUser(user: {
  _id: { toString(): string };
  email: string;
  name: string;
  role: UserRole;
  workspaces: Array<{ toString(): string }>;
  createdAt: Date;
}) {
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role,
    workspaceIds: user.workspaces.map((workspaceId) => workspaceId.toString()),
    createdAt: user.createdAt,
  };
}

router.post(
  "/register",
  asyncHandler(async (request, response) => {
    const input = parseInput(registerSchema, request.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await UserModel.create({
      email: input.email.toLowerCase(),
      passwordHash,
      name: input.name,
      role: "builder",
      workspaces: [],
    });

    let workspaceId: string | undefined;
    try {
      const workspace = await WorkspaceModel.create({
        name: input.workspaceName,
        ownerId: user._id,
        members: [{ userId: user._id, role: "owner", joinedAt: new Date() }],
        planTier: "free",
      });
      workspaceId = workspace._id.toString();
      user.workspaces.push(workspace._id);
      await user.save();
    } catch (error) {
      const cleanup: Array<Promise<unknown>> = [UserModel.deleteOne({ _id: user._id })];
      if (workspaceId) cleanup.push(WorkspaceModel.deleteOne({ _id: workspaceId }));
      await Promise.allSettled(cleanup);
      throw error;
    }

    const createdUser = await UserModel.findById(user._id).select("email name role workspaces createdAt").lean();
    if (!createdUser) throw conflict("The account was created but could not be loaded.");
    response.status(201).json({
      data: {
        accessToken: issueAccessToken(user._id.toString(), user.role),
        tokenType: "Bearer",
        user: publicUser(createdUser),
      },
    });
  }),
);

router.post(
  "/login",
  asyncHandler(async (request, response) => {
    const input = parseInput(loginSchema, request.body);
    const user = await UserModel.findOne({ email: input.email.toLowerCase() }).select("+passwordHash");
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    }

    response.status(200).json({
      data: {
        accessToken: issueAccessToken(user._id.toString(), user.role),
        tokenType: "Bearer",
        user: publicUser(user),
      },
    });
  }),
);

router.get(
  "/me",
  authenticate,
  asyncHandler(async (request, response) => {
    const auth = getAuthContext(request);
    const user = await UserModel.findById(auth.userId).select("email name role workspaces createdAt").lean();
    if (!user) throw notFound("Account not found.");
    response.status(200).json({ data: { user: publicUser(user) } });
  }),
);

export const authRouter = router;
