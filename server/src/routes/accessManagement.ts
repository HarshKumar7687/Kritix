import { Router } from "express";
import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import { appPagesSchema, createAppRoleInputSchema, createEndUserAccountInputSchema, setAppDataPermissionInputSchema, setAppPagePermissionInputSchema, updateAppRoleInputSchema, updateEndUserAccountInputSchema } from "@kritix/shared";
import { z } from "zod";
import { AppModel } from "../models/App.js";
import { AppPagePermissionModel, type AppPagePermissionShape } from "../models/AppPagePermission.js";
import { AppRoleModel, type AppRoleShape } from "../models/AppRole.js";
import { AppDataPermissionModel } from "../models/AppDataPermission.js";
import { AppNotificationModel } from "../models/AppNotification.js";
import { EntityModel } from "../models/Entity.js";
import { EndUserAccountModel } from "../models/EndUserAccount.js";
import { authenticate, getAuthContext } from "../middleware/authenticate.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { badRequest, conflict, notFound } from "../http/errors.js";
import { objectIdSchema, parseInput } from "../http/validation.js";
import { requireAppCreator } from "../security/appCreator.js";

const router = Router();
router.use(authenticate);

const appParamsSchema = z.object({ appId: objectIdSchema }).strict();
const roleParamsSchema = appParamsSchema.extend({ roleId: objectIdSchema }).strict();
const accountParamsSchema = appParamsSchema.extend({ accountId: objectIdSchema }).strict();
const permissionParamsSchema = appParamsSchema.extend({ permissionId: objectIdSchema }).strict();

function slugifyRole(value: string): string {
  const base = value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 54);
  return `role-${base || "custom"}`;
}

function roleView(role: AppRoleShape & { _id: Types.ObjectId }) {
  return {
    id: role._id.toString(), appId: role.appId.toString(), workspaceId: role.workspaceId.toString(),
    name: role.name, slug: role.slug, description: role.description, createdBy: role.createdBy.toString(),
    createdAt: role.createdAt.toISOString(), updatedAt: role.updatedAt.toISOString(),
  };
}

function accountView(account: {
  _id: Types.ObjectId; appId: Types.ObjectId; workspaceId: Types.ObjectId; name: string; email: string;
  roleIds: Types.ObjectId[]; isActive: boolean; passwordChangedAt?: Date | null; createdAt: Date; updatedAt: Date;
}) {
  return {
    id: account._id.toString(), appId: account.appId.toString(), workspaceId: account.workspaceId.toString(),
    name: account.name, email: account.email, roleIds: account.roleIds.map((roleId) => roleId.toString()),
    isActive: account.isActive, mustChangePassword: !account.passwordChangedAt, createdAt: account.createdAt.toISOString(), updatedAt: account.updatedAt.toISOString(),
  };
}

function permissionView(permission: AppPagePermissionShape & { _id: Types.ObjectId }) {
  return {
    id: permission._id.toString(), appId: permission.appId.toString(), workspaceId: permission.workspaceId.toString(),
    roleId: permission.roleId.toString(), pageId: permission.pageId, canView: permission.canView,
    createdAt: permission.createdAt.toISOString(), updatedAt: permission.updatedAt.toISOString(),
  };
}

function dataPermissionView(permission: { _id: Types.ObjectId; appId: Types.ObjectId; workspaceId: Types.ObjectId; roleId: Types.ObjectId; entityId: Types.ObjectId; canRead: boolean; canCreate: boolean; canUpdate: boolean; canDelete: boolean; ownRecordsOnly?: boolean; ownerField?: string; readFields: string[]; writeFields: string[]; recordFilters: unknown; createdAt: Date; updatedAt: Date }) {
  return {
    id: permission._id.toString(), appId: permission.appId.toString(), workspaceId: permission.workspaceId.toString(),
    roleId: permission.roleId.toString(), entityId: permission.entityId.toString(),
    canRead: permission.canRead, canCreate: permission.canCreate, canUpdate: permission.canUpdate, canDelete: permission.canDelete,
    ownRecordsOnly: Boolean(permission.ownRecordsOnly),
    ...(permission.ownerField ? { ownerField: permission.ownerField } : {}),
    readFields: permission.readFields, writeFields: permission.writeFields, recordFilters: permission.recordFilters,
    createdAt: permission.createdAt.toISOString(), updatedAt: permission.updatedAt.toISOString(),
  };
}

async function loadManageableApp(request: import("express").Request, appId: string) {
  const app = await AppModel.findById(appId);
  if (!app) throw notFound("App not found.");
  requireAppCreator(app, getAuthContext(request));
  return app;
}

async function validateRoleIds(appId: Types.ObjectId, roleIds: string[]): Promise<Types.ObjectId[]> {
  const uniqueIds = [...new Set(roleIds)].map((id) => new Types.ObjectId(id));
  const count = uniqueIds.length ? await AppRoleModel.countDocuments({ appId, _id: { $in: uniqueIds } }) : 0;
  if (count !== uniqueIds.length) throw badRequest("Every assigned role must belong to this app.");
  return uniqueIds;
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

router.get("/apps/:appId/roles", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const roles = await AppRoleModel.find({ appId: app._id, workspaceId: app.workspaceId }).sort({ name: 1 }).lean();
  response.status(200).json({ data: { roles: roles.map((role) => roleView(role as AppRoleShape & { _id: Types.ObjectId })) } });
}));

router.post("/apps/:appId/roles", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const input = parseInput(createAppRoleInputSchema, request.body);
  try {
    const role = await AppRoleModel.create({
      appId: app._id,
      workspaceId: app.workspaceId,
      name: input.name,
      slug: slugifyRole(input.name),
      ...(input.description !== undefined ? { description: input.description } : {}),
  createdBy: new Types.ObjectId(getAuthContext(request).userId)
});response.status(201).json({ data: { role: roleView(role) } });
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("A role with a similar name already exists in this app.");
    throw error;
  }
}));

router.patch("/apps/:appId/roles/:roleId", asyncHandler(async (request, response) => {
  const params = parseInput(roleParamsSchema, request.params);
  const app = await loadManageableApp(request, params.appId);
  const input = parseInput(updateAppRoleInputSchema, request.body);
  const role = await AppRoleModel.findOne({ _id: new Types.ObjectId(params.roleId), appId: app._id, workspaceId: app.workspaceId });
  if (!role) throw notFound("Role not found in this app.");
  if (input.name !== undefined) { role.name = input.name; role.slug = slugifyRole(input.name); }
  if (input.description !== undefined) role.description = input.description;
  try {
    await role.save();
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("A role with a similar name already exists in this app.");
    throw error;
  }
  response.status(200).json({ data: { role: roleView(role) } });
}));

router.delete("/apps/:appId/roles/:roleId", asyncHandler(async (request, response) => {
  const params = parseInput(roleParamsSchema, request.params);
  const app = await loadManageableApp(request, params.appId);
  const role = await AppRoleModel.findOne({ _id: new Types.ObjectId(params.roleId), appId: app._id, workspaceId: app.workspaceId });
  if (!role) throw notFound("Role not found in this app.");
  await Promise.all([
    AppPagePermissionModel.deleteMany({ appId: app._id, roleId: role._id }),
    AppDataPermissionModel.deleteMany({ appId: app._id, roleId: role._id }),
    EndUserAccountModel.updateMany({ appId: app._id, roleIds: role._id }, { $pull: { roleIds: role._id } }),
    AppRoleModel.deleteOne({ _id: role._id, appId: app._id }),
  ]);
  response.status(204).end();
}));

router.get("/apps/:appId/end-users", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const accounts = await EndUserAccountModel.find({ appId: app._id, workspaceId: app.workspaceId }).sort({ createdAt: -1 }).limit(500).lean();
  response.status(200).json({ data: { accounts: accounts.map((account) => accountView(account as Parameters<typeof accountView>[0])) } });
}));

router.post("/apps/:appId/end-users", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const input = parseInput(createEndUserAccountInputSchema, request.body);
  const roleIds = await validateRoleIds(app._id, input.roleIds);
  try {
    const account = await EndUserAccountModel.create({ appId: app._id, workspaceId: app.workspaceId, name: input.name, email: input.email.toLowerCase(), passwordHash: await bcrypt.hash(input.password, 12), roleIds, createdBy: new Types.ObjectId(getAuthContext(request).userId) });
    response.status(201).json({ data: { account: accountView(account) } });
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("An account with that email already exists in this app.");
    throw error;
  }
}));

router.patch("/apps/:appId/end-users/:accountId", asyncHandler(async (request, response) => {
  const params = parseInput(accountParamsSchema, request.params);
  const app = await loadManageableApp(request, params.appId);
  const input = parseInput(updateEndUserAccountInputSchema, request.body);
  const account = await EndUserAccountModel.findOne({ _id: new Types.ObjectId(params.accountId), appId: app._id, workspaceId: app.workspaceId });
  if (!account) throw notFound("End-user account not found in this app.");
  if (input.name !== undefined) account.name = input.name;
  if (input.email !== undefined) account.email = input.email.toLowerCase();
  if (input.password !== undefined) { account.passwordHash = await bcrypt.hash(input.password, 12); account.passwordChangedAt = null; }
  if (input.roleIds !== undefined) account.roleIds = await validateRoleIds(app._id, input.roleIds);
  if (input.isActive !== undefined) account.isActive = input.isActive;
  try {
    await account.save();
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("An account with that email already exists in this app.");
    throw error;
  }
  response.status(200).json({ data: { account: accountView(account) } });
}));

router.delete("/apps/:appId/end-users/:accountId", asyncHandler(async (request, response) => {
  const params = parseInput(accountParamsSchema, request.params);
  const app = await loadManageableApp(request, params.appId);
  const accountId = new Types.ObjectId(params.accountId);
  const result = await EndUserAccountModel.deleteOne({ _id: accountId, appId: app._id, workspaceId: app.workspaceId });
  if (result.deletedCount === 0) throw notFound("End-user account not found in this app.");
  await AppNotificationModel.deleteMany({ appId: app._id, recipientEndUserId: accountId });
  response.status(204).end();
}));

router.get("/apps/:appId/page-permissions", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const permissions = await AppPagePermissionModel.find({ appId: app._id, workspaceId: app.workspaceId }).sort({ roleId: 1, pageId: 1 }).lean();
  response.status(200).json({ data: { permissions: permissions.map((permission) => permissionView(permission as AppPagePermissionShape & { _id: Types.ObjectId })) } });
}));

router.put("/apps/:appId/page-permissions", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const input = parseInput(setAppPagePermissionInputSchema, request.body);
  const role = await AppRoleModel.findOne({ _id: new Types.ObjectId(input.roleId), appId: app._id, workspaceId: app.workspaceId });
  if (!role) throw badRequest("Choose a role from this app.");
  const parsedPages = appPagesSchema.safeParse(app.pages);
  if (!parsedPages.success || !parsedPages.data.some((page) => page.id === input.pageId)) throw badRequest("Choose a page that exists in this app.");
  const permission = await AppPagePermissionModel.findOneAndUpdate(
    { appId: app._id, roleId: role._id, pageId: input.pageId },
    { $set: { workspaceId: app.workspaceId, canView: input.canView, createdBy: new Types.ObjectId(getAuthContext(request).userId) } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  response.status(200).json({ data: { permission: permissionView(permission as AppPagePermissionShape & { _id: Types.ObjectId }) } });
}));

router.delete("/apps/:appId/page-permissions/:permissionId", asyncHandler(async (request, response) => {
  const params = parseInput(permissionParamsSchema, request.params);
  const app = await loadManageableApp(request, params.appId);
  const result = await AppPagePermissionModel.deleteOne({ _id: new Types.ObjectId(params.permissionId), appId: app._id, workspaceId: app.workspaceId });
  if (result.deletedCount === 0) throw notFound("Page permission not found in this app.");
  response.status(204).end();
}));

router.get("/apps/:appId/data-permissions", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const permissions = await AppDataPermissionModel.find({ appId: app._id, workspaceId: app.workspaceId }).sort({ roleId: 1, entityId: 1 }).lean();
  response.status(200).json({ data: { permissions: permissions.map((permission) => dataPermissionView(permission as unknown as Parameters<typeof dataPermissionView>[0])) } });
}));

router.put("/apps/:appId/data-permissions", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await loadManageableApp(request, appId);
  const input = parseInput(setAppDataPermissionInputSchema, request.body);
  const [role, entity] = await Promise.all([
    AppRoleModel.findOne({ _id: new Types.ObjectId(input.roleId), appId: app._id, workspaceId: app.workspaceId }),
    EntityModel.findOne({ _id: new Types.ObjectId(input.entityId), appId: app._id, workspaceId: app.workspaceId }),
  ]);
  if (!role) throw badRequest("Choose a role from this app.");
  if (!entity) throw badRequest("Choose an entity from this app.");
  const fieldNames = new Set((entity.fields ?? []).map((field) => field.name));
  const allFields = [...input.readFields, ...input.writeFields, ...input.recordFilters.map((filter) => filter.field), ...(input.ownerField ? [input.ownerField] : [])];
  const unknownField = allFields.find((field) => !fieldNames.has(field));
  if (unknownField) throw badRequest(`“${unknownField}” is not a field on ${entity.name}.`);
  const updateSet: Record<string, unknown> = {
    workspaceId: app.workspaceId,
    canRead: input.canRead,
    canCreate: input.canCreate,
    canUpdate: input.canUpdate,
    canDelete: input.canDelete,
    ownRecordsOnly: input.ownRecordsOnly,
    readFields: [...new Set(input.readFields)],
    writeFields: [...new Set(input.writeFields)],
    recordFilters: input.recordFilters,
    createdBy: new Types.ObjectId(getAuthContext(request).userId),
  };
  if (input.ownRecordsOnly && input.ownerField) updateSet.ownerField = input.ownerField;
  const permission = await AppDataPermissionModel.findOneAndUpdate(
    { appId: app._id, roleId: role._id, entityId: entity._id },
    {
      $set: updateSet,
      ...(input.ownRecordsOnly && input.ownerField ? {} : { $unset: { ownerField: "" } }),
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  response.status(200).json({ data: { permission: dataPermissionView(permission as unknown as Parameters<typeof dataPermissionView>[0]) } });
}));

router.delete("/apps/:appId/data-permissions/:permissionId", asyncHandler(async (request, response) => {
  const params = parseInput(permissionParamsSchema, request.params);
  const app = await loadManageableApp(request, params.appId);
  const result = await AppDataPermissionModel.deleteOne({ _id: new Types.ObjectId(params.permissionId), appId: app._id, workspaceId: app.workspaceId });
  if (result.deletedCount === 0) throw notFound("Data permission not found in this app.");
  response.status(204).end();
}));

export const accessManagementRouter = router;
