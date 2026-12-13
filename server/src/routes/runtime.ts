import { Router } from "express";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Types, type QueryFilter } from "mongoose";
import { entityFieldNameSchema, entityQueryInputSchema, jsonObjectSchema, type EntityFieldDefinition, type EntityQueryFilter } from "@kritix/shared";
import { defaultAppPages } from "@kritix/shared";
import { endUserChangePasswordInputSchema, endUserLoginInputSchema, appPagesSchema, type AppPage } from "@kritix/shared";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { AppModel } from "../models/App.js";
import { AppRecordModel, type AppRecordShape } from "../models/AppRecord.js";
import { EntityModel, type EntityShape } from "../models/Entity.js";
import { EntityRelationshipModel } from "../models/EntityRelationship.js";
import { EntityRelationLinkModel } from "../models/EntityRelationLink.js";
import { relationshipSidesForEntity } from "../services/entityRelationshipSides.js";
import { authenticate, getAuthContext } from "../middleware/authenticate.js";
import { assetUploadRateLimit, endUserAuthRateLimit } from "../middleware/rateLimits.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { badRequest, forbidden, HttpError, notFound, unauthorized } from "../http/errors.js";
import { collectionNameSchema, objectIdSchema, parseInput, slugSchema } from "../http/validation.js";
import { requireAppCreator } from "../security/appCreator.js";
import { requireWorkspaceAccess, workspaceEditors } from "../security/workspaceAccess.js";
import { issueEndUserAccessToken, optionalEndUser, type EndUserAccountDocument } from "../security/endUserAuth.js";
import { AppPagePermissionModel } from "../models/AppPagePermission.js";
import { AppDataPermissionModel } from "../models/AppDataPermission.js";
import { EndUserAccountModel } from "../models/EndUserAccount.js";
import type { AppDocument } from "../models/App.js";
import { allowedRuntimePageIds } from "../services/runtimePageAccess.js";
import { createRuntimeEntityRecord, deleteRuntimeEntityRecord, updateRuntimeEntityRecord } from "../services/runtimeEntityRecords.js";
import { runEntityWorkflows } from "../services/workflowEngine.js";
import { emitRecordChangeNotifications, notificationView } from "../services/appNotifications.js";
import { buildRecordOwnershipConstraint } from "../services/runtimeDataOwnership.js";
import { maskRuntimeRecordData as maskRecordData, runtimeRecordView as recordView, type RuntimeEntityRecord } from "../services/runtimeRecordView.js";
import { AppNotificationModel, type AppNotificationShape } from "../models/AppNotification.js";
import { AppValueHelpModel } from "../models/AppValueHelp.js";
import { formatValueHelpQueryLabel } from "../services/valueHelpService.js";
import { getAppAssetsBucket, supportedImageTypes } from "../assets/gridFs.js";
import { imageSignatureMatches } from "../assets/imageValidation.js";
import { setRuntimePageCachePolicy } from "../services/runtimePageCache.js";
import { getCachedJson, runtimeAppCacheKey, setCachedJson } from "../services/redisClient.js";

const router = Router();

const collectionParamsSchema = z.object({ appSlug: slugSchema, collectionName: collectionNameSchema }).strict();
const liveAppParamsSchema = z.object({ appSlug: slugSchema }).strict();
const livePageQuerySchema = z.object({ page: z.string().trim().min(1).max(64).optional() }).strict();
const entityQueryParamsSchema = z.object({ appSlug: slugSchema, entityName: z.string().trim().min(1).max(80) }).strict();
const entityAssetParamsSchema = entityQueryParamsSchema.extend({ fieldName: entityFieldNameSchema }).strict();
const runtimeImageTypeSchema = z.enum(supportedImageTypes);
const runtimeImageMaxBytes = 5 * 1024 * 1024;
const entityActionInputSchema = z.object({
  action: z.enum(["create", "update", "delete"]),
  recordId: objectIdSchema.optional(),
  data: jsonObjectSchema.optional(),
}).strict().superRefine((input, context) => {
  if (input.action !== "create" && !input.recordId) context.addIssue({ code: "custom", path: ["recordId"], message: "Update and delete actions need a record id." });
});
const recordParamsSchema = collectionParamsSchema.extend({ recordId: objectIdSchema }).strict();
const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  before: objectIdSchema.optional(),
}).strict();
const recordBodySchema = z.object({ data: jsonObjectSchema }).strict();

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function objectId(value: unknown): Types.ObjectId | null {
  if (value instanceof Types.ObjectId) return value;
  if (typeof value === "string" && /^[a-f\\d]{24}$/i.test(value)) return new Types.ObjectId(value);
  return null;
}

function queryScalar(field: EntityFieldDefinition, value: unknown): unknown {
  if (value === null) return null;
  switch (field.type) {
    case "String":
    case "Email":
    case "File/Image":
      if (typeof value !== "string") throw badRequest(`${field.label} query values must be text.`);
      return field.type === "Email" ? value.toLowerCase() : value;
    case "Number":
      if (typeof value !== "number" || !Number.isFinite(value)) throw badRequest(`${field.label} query values must be finite numbers.`);
      return value;
    case "Boolean":
      if (typeof value !== "boolean") throw badRequest(`${field.label} query values must be true or false.`);
      return value;
    case "Date": {
      if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw badRequest(`${field.label} query values must be valid dates.`);
      return new Date(value).toISOString();
    }
    case "Relation": {
      const id = objectId(value);
      if (!id) throw badRequest(`${field.label} query values must be record ids.`);
      return id;
    }
    default:
      throw badRequest(`${field.label} does not support scalar query filters.`);
  }
}

function queryCondition(field: EntityFieldDefinition, filter: EntityQueryFilter): unknown {
  if (filter.operator === "contains") {
    if (field.type !== "String" && field.type !== "Email" && field.type !== "File/Image") throw badRequest(`Contains is only supported for text fields such as ${field.label}.`);
    return { $regex: escapeRegExp(filter.value as string), $options: "i" };
  }
  if (filter.operator === "gt" || filter.operator === "lt") {
    if (!(["String", "Email", "Number", "Date"].includes(field.type))) throw badRequest(`${filter.operator} is not supported for ${field.label}.`);
    const value = queryScalar(field, filter.value);
    return { [`$${filter.operator}`]: value };
  }
  if (filter.operator === "in") {
    const values = filter.value as unknown[];
    if (field.type === "Relation" && field.relationMany !== true && values.length > 100) throw badRequest(`The ${field.label} filter contains too many values.`);
    return { $in: values.map((value) => queryScalar(field, value)) };
  }
  return { [`$${filter.operator}`]: queryScalar(field, filter.value) };
}

async function entityQueryCondition(appId: Types.ObjectId, workspaceId: Types.ObjectId, field: EntityFieldDefinition, filter: EntityQueryFilter): Promise<unknown> {
  if (field.type !== "Relation" || field.relationshipType !== "many-to-many" || !field.relationshipId) return queryCondition(field, filter);
  if (filter.operator !== "eq" && filter.operator !== "ne" && filter.operator !== "in") throw badRequest(`${field.label} supports only equality filters for many-to-many relations.`);
  const rawIds = filter.operator === "in" ? filter.value as unknown[] : [filter.value];
  const targetIds = rawIds.map((value) => queryScalar(field, value) as Types.ObjectId);
  const links = targetIds.length ? await EntityRelationLinkModel.find({ appId, workspaceId, relationshipId: new Types.ObjectId(field.relationshipId), targetRecordId: { $in: targetIds } }).select("sourceRecordId").lean() : [];
  const sourceIds = [...new Map(links.map((link) => [link.sourceRecordId.toString(), link.sourceRecordId])).values()];
  return filter.operator === "ne" ? { $nin: sourceIds } : { $in: sourceIds };
}

function recordIds(value: unknown): Types.ObjectId[] {
  const values = Array.isArray(value) ? value : [value];
  return values.map(objectId).filter((id): id is Types.ObjectId => id !== null);
}

type RuntimeAccess = { protected: boolean; account: EndUserAccountDocument | null; allowedPageIds: Set<string>; roleIds: string[] };
type RuntimePermissionRule = {
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  ownRecordsOnly?: boolean;
  ownerField?: string | undefined;
  readFields: string[];
  writeFields: string[];
  recordFilters: EntityQueryFilter[];
};
type RuntimeDataPolicy = {
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  ownRecordsOnly: boolean;
  readFields: Set<string>;
  writeFields: Set<string>;
  recordConstraint: Record<string, unknown>;
  createConstraint: Record<string, unknown>;
  updateConstraint: Record<string, unknown>;
  deleteConstraint: Record<string, unknown>;
};

async function policyRecordConstraint(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  fields: EntityFieldDefinition[],
  permissions: Array<{ recordFilters: EntityQueryFilter[]; ownRecordsOnly?: boolean | undefined; ownerField?: string | undefined }>,
  account: EndUserAccountDocument | null,
): Promise<Record<string, unknown>> {
  const fieldMap = new Map(fields.map((field) => [field.name, field]));
  const branches: Array<Record<string, unknown>> = [];
  for (const permission of permissions) {
    const conditions: Array<Record<string, unknown>> = [];
    for (const condition of permission.recordFilters) {
      const field = fieldMap.get(condition.field);
      if (!field) { conditions.push({ _id: { $exists: false } }); continue; }
      conditions.push({ [`data.${field.name}`]: await entityQueryCondition(appId, workspaceId, field, condition) });
    }
    if (permission.ownRecordsOnly) {
      conditions.push(buildRecordOwnershipConstraint(account, fields, permission.ownerField));
    }
    branches.push(conditions.length === 0 ? {} : conditions.length === 1 ? conditions[0]! : { $and: conditions });
  }
  if (branches.length === 0) return { _id: { $exists: false } };
  if (branches.some((branch) => Object.keys(branch).length === 0)) return {};
  return branches.length === 1 ? branches[0]! : { $or: branches };
}

async function runtimeDataPolicy(app: Pick<AppDocument, "_id" | "workspaceId">, entityId: Types.ObjectId, fields: EntityFieldDefinition[], access: RuntimeAccess): Promise<RuntimeDataPolicy | null> {
  const configured = await AppDataPermissionModel.find({ appId: app._id, workspaceId: app.workspaceId, entityId }).lean();
  if (configured.length === 0) return null;
  if (!access.account) throw unauthorized("Sign in to access this entity.");
  const roles = new Set(access.roleIds);
  const matching = configured.filter((permission) => roles.has(permission.roleId.toString())) as unknown as RuntimePermissionRule[];
  if (matching.length === 0) throw forbidden("Your roles do not have access to this entity.");
  const readRules = matching.filter((permission) => permission.canRead);
  const createRules = matching.filter((permission) => permission.canCreate);
  const updateRules = matching.filter((permission) => permission.canUpdate);
  const deleteRules = matching.filter((permission) => permission.canDelete);
  const [recordConstraint, createConstraint, updateConstraint, deleteConstraint] = await Promise.all([
    policyRecordConstraint(app._id, app.workspaceId, fields, readRules, access.account),
    policyRecordConstraint(app._id, app.workspaceId, fields, createRules, access.account),
    policyRecordConstraint(app._id, app.workspaceId, fields, updateRules, access.account),
    policyRecordConstraint(app._id, app.workspaceId, fields, deleteRules, access.account),
  ]);
  return {
    canRead: readRules.length > 0,
    canCreate: createRules.length > 0,
    canUpdate: updateRules.length > 0,
    canDelete: deleteRules.length > 0,
    ownRecordsOnly: readRules.length > 0 && readRules.every((permission) => Boolean(permission.ownRecordsOnly)),
    readFields: new Set(matching.flatMap((permission) => permission.readFields)),
    writeFields: new Set(matching.flatMap((permission) => permission.writeFields)),
    recordConstraint,
    createConstraint,
    updateConstraint,
    deleteConstraint,
  };
}

function applyConstraint(filter: Record<string, unknown>, constraint: Record<string, unknown>): Record<string, unknown> {
  if (Object.keys(constraint).length === 0) return filter;
  const current = Array.isArray(filter.$and) ? filter.$and as unknown[] : [];
  return { ...filter, $and: [...current, constraint] };
}

function applyRecordConstraint(filter: Record<string, unknown>, policy: RuntimeDataPolicy | null): Record<string, unknown> {
  if (!policy) return filter;
  return applyConstraint(filter, policy.recordConstraint);
}

function assertWritableFields(data: Record<string, unknown>, policy: RuntimeDataPolicy | null): void {
  if (!policy) return;
  const restricted = Object.keys(data).find((field) => !policy.writeFields.has(field));
  if (restricted) throw forbidden(`Your roles cannot write the “${restricted}” field.`);
}

async function resolveEntityRelations(appId: Types.ObjectId, workspaceId: Types.ObjectId, entity: EntityShape & { _id: Types.ObjectId }, records: RuntimeEntityRecord[], access?: RuntimeAccess, sourcePolicy: RuntimeDataPolicy | null = null): Promise<Array<ReturnType<typeof recordView> & { relations: Record<string, Array<{ id: string; data: Record<string, unknown> }>> }>> {
  const relationships = await EntityRelationshipModel.find({ appId, $or: [{ sourceEntityId: entity._id }, { targetEntityId: entity._id }] }).lean();
  return Promise.all(records.map(async (record) => {
    const relations: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
    if (sourcePolicy && !sourcePolicy.canRead) return { ...recordView(record), relations };
    for (const relationship of relationships) {
      for (const side of relationshipSidesForEntity(relationship, entity._id)) {
        const permissionFieldName = relationship.sourceEntityId.equals(relationship.targetEntityId) ? relationship.fieldName : side.fieldName;
        if (sourcePolicy && !sourcePolicy.readFields.has(permissionFieldName)) continue;
        let relatedIds: Types.ObjectId[];
        if (relationship.type === "many-to-many") {
          const links = await EntityRelationLinkModel.find({ appId, workspaceId, relationshipId: relationship._id, ...(side.sourceSide ? { sourceRecordId: record._id } : { targetRecordId: record._id }) }).select(side.sourceSide ? "targetRecordId" : "sourceRecordId").lean();
          relatedIds = links.map((link) => side.sourceSide ? link.targetRecordId : link.sourceRecordId);
        } else if (side.sourceSide) {
          relatedIds = recordIds(record.data[relationship.fieldName]);
        } else {
          const inverseRecords = await AppRecordModel.find({ appId, workspaceId, entityId: relationship.sourceEntityId, [`data.${relationship.fieldName}`]: record._id }).select("_id").lean();
          relatedIds = inverseRecords.map((item) => item._id);
        }
        if (relatedIds.length === 0) { relations[side.fieldName] = []; continue; }
        let relatedPolicy: RuntimeDataPolicy | null = null;
        if (access) {
          const relatedEntityDoc = await EntityModel.findOne({ _id: side.relatedEntityId, appId, workspaceId }).select("fields").lean<{ fields?: EntityFieldDefinition[] }>();
          if (!relatedEntityDoc) { relations[side.fieldName] = []; continue; }
          try {
            relatedPolicy = await runtimeDataPolicy({ _id: appId, workspaceId }, side.relatedEntityId, relatedEntityDoc.fields ?? [], access);
          } catch {
            relations[side.fieldName] = [];
            continue;
          }
          if (relatedPolicy && !relatedPolicy.canRead) { relations[side.fieldName] = []; continue; }
        }
        const relatedFilter = applyRecordConstraint({ appId, workspaceId, entityId: side.relatedEntityId, _id: { $in: relatedIds } }, relatedPolicy) as QueryFilter<AppRecordShape>;
        const relatedRecords = await AppRecordModel.find(relatedFilter).lean();
        relations[side.fieldName] = relatedRecords.map((item) => {
          const masked = maskRecordData(item as RuntimeEntityRecord, relatedPolicy);
          return { id: item._id.toString(), data: masked.data };
        });
      }
    }
    return { ...recordView(record), relations };
  }));
}

function groupValueLabel(value: unknown): string {
  if (value === undefined || value === null || value === "") return "Not set";
  if (value instanceof Types.ObjectId) return value.toString();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "Other";
}

async function relationGroupLabels(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  field: EntityFieldDefinition,
  groupKeys: unknown[],
  access: RuntimeAccess,
): Promise<Map<string, string>> {
  if (field.type !== "Relation" || !field.relationEntityId) return new Map();
  const relatedEntityId = objectId(field.relationEntityId);
  if (!relatedEntityId) return new Map();
  const relatedEntity = await EntityModel.findOne({ _id: relatedEntityId, appId, workspaceId });
  if (!relatedEntity) return new Map();
  const relatedFields = relatedEntity.fields ?? [];
  const labelField = relatedFields.find((candidate) => ["name", "title", "label"].includes(candidate.name.toLowerCase()))
    ?? relatedFields.find((candidate) => candidate.primaryKey === true);
  if (!labelField) return new Map();

  let policy: RuntimeDataPolicy | null;
  try {
    policy = await runtimeDataPolicy({ _id: appId, workspaceId }, relatedEntityId, relatedFields, access);
  } catch {
    return new Map();
  }
  if (policy && (!policy.canRead || !policy.readFields.has(labelField.name))) return new Map();

  const relatedIds = groupKeys.map(objectId).filter((id): id is Types.ObjectId => id !== null);
  if (!relatedIds.length) return new Map();
  const filter = applyRecordConstraint({ appId, workspaceId, entityId: relatedEntityId, _id: { $in: relatedIds } }, policy) as QueryFilter<AppRecordShape>;
  const records = await AppRecordModel.find(filter).select({ _id: 1, [`data.${labelField.name}`]: 1 }).lean();
  return new Map(records.map((record) => [record._id.toString(), groupValueLabel(record.data[labelField.name])]));
}

async function publishedApp(appSlug: string) {
  const cacheKey = runtimeAppCacheKey(appSlug);
  const cached = await getCachedJson<Record<string, unknown>>(cacheKey);
  if (cached) {
    return AppModel.hydrate(cached);
  }
  const app = await AppModel.findOne({ slug: appSlug, isPublished: true });
  if (!app) throw notFound("Published app not found.");
  await setCachedJson(cacheKey, app.toObject(), 300);
  return app;
}

function appPages(app: AppDocument): AppPage[] {
  const parsed = appPagesSchema.safeParse(app.pages);
  if (parsed.success && parsed.data.length > 0) return parsed.data;
  return defaultAppPages(app.ast);
}

async function authorizeRuntimeRequest(request: import("express").Request, app: AppDocument): Promise<RuntimeAccess> {
  const permissionsConfigured = Boolean(await AppPagePermissionModel.exists({ appId: app._id, workspaceId: app.workspaceId }));
  const account = await optionalEndUser(request, app);
  if (account && !account.passwordChangedAt) throw forbidden("Change your temporary password before opening this app.");
  if (!permissionsConfigured) return { protected: false, account, allowedPageIds: new Set(), roleIds: account?.roleIds.map((id) => id.toString()) ?? [] };
  if (!account) throw unauthorized("Sign in to access this app.");

  const pages = appPages(app);
  const pageIds = pages.map((page) => page.id);
  const permissions = await AppPagePermissionModel.find({
    appId: app._id,
    workspaceId: app.workspaceId,
    roleId: { $in: account.roleIds },
    pageId: { $in: pageIds },
    canView: true,
  }).select("roleId pageId canView").lean();
  const allowedPageIds = allowedRuntimePageIds(
    account.roleIds.map((id) => id.toString()),
    permissions.map((permission) => ({ roleId: permission.roleId.toString(), pageId: permission.pageId, canView: permission.canView })),
  );
  if (allowedPageIds.size === 0) throw forbidden("Your account does not have access to any pages in this app.");
  return { protected: true, account, allowedPageIds, roleIds: account.roleIds.map((id) => id.toString()) };
}

router.post(
  "/:appSlug/auth/login",
  endUserAuthRateLimit,
  asyncHandler(async (request, response) => {
    const { appSlug } = parseInput(liveAppParamsSchema, request.params);
    const input = parseInput(endUserLoginInputSchema, request.body);
    const app = await publishedApp(appSlug);
    const account = await EndUserAccountModel.findOne({
      appId: app._id,
      workspaceId: app.workspaceId,
      email: input.email.toLowerCase(),
      isActive: true,
    }).select("+passwordHash");
    if (!account || !(await bcrypt.compare(input.password, account.passwordHash))) {
      throw unauthorized("The email or password is incorrect.");
    }

    const pages = appPages(app);
    const configured = Boolean(await AppPagePermissionModel.exists({ appId: app._id, workspaceId: app.workspaceId }));
    const permissions = configured ? await AppPagePermissionModel.find({
      appId: app._id,
      workspaceId: app.workspaceId,
      roleId: { $in: account.roleIds },
      pageId: { $in: pages.map((page) => page.id) },
      canView: true,
    }).select("roleId pageId canView").lean() : [];
    const pageIds = configured
      ? [...allowedRuntimePageIds(
        account.roleIds.map((id) => id.toString()),
        permissions.map((permission) => ({ roleId: permission.roleId.toString(), pageId: permission.pageId, canView: permission.canView })),
      )]
      : pages.map((page) => page.id);
    const mustChangePassword = !account.passwordChangedAt;
    if (pageIds.length === 0 && !mustChangePassword) throw forbidden("This account does not have access to any pages in this app.");

    response.setHeader("Cache-Control", "no-store");
    response.status(200).json({ data: {
      accessToken: issueEndUserAccessToken(account._id.toString(), app._id.toString()),
      user: { id: account._id.toString(), name: account.name, email: account.email },
      pageIds,
      mustChangePassword,
    } });
  }),
);

router.post(
  "/:appSlug/auth/change-password",
  endUserAuthRateLimit,
  asyncHandler(async (request, response) => {
    const { appSlug } = parseInput(liveAppParamsSchema, request.params);
    const input = parseInput(endUserChangePasswordInputSchema, request.body);
    const app = await publishedApp(appSlug);
    const session = await optionalEndUser(request, app);
    if (!session) throw unauthorized("Sign in before changing your password.");
    const account = await EndUserAccountModel.findOne({ _id: session._id, appId: app._id, workspaceId: app.workspaceId, isActive: true }).select("+passwordHash");
    if (!account || !(await bcrypt.compare(input.currentPassword, account.passwordHash))) throw unauthorized("The current password is incorrect.");
    if (await bcrypt.compare(input.newPassword, account.passwordHash)) throw badRequest("Choose a new password that differs from the current password.");
    account.passwordHash = await bcrypt.hash(input.newPassword, 12);
    account.passwordChangedAt = new Date();
    await account.save();
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json({ data: { mustChangePassword: false } });
  }),
);

router.get(
  "/:appSlug",
  asyncHandler(async (request, response) => {
    const { appSlug } = parseInput(liveAppParamsSchema, request.params);
    const { page: requestedPageSlug } = parseInput(livePageQuerySchema, request.query);
    const app = await publishedApp(appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    const allPages = appPages(app);
    const visiblePages = access.protected ? allPages.filter((page) => access.allowedPageIds.has(page.id)) : allPages;
    let selectedPage: AppPage | undefined;
    if (requestedPageSlug) {
      selectedPage = allPages.find((page) => page.slug === requestedPageSlug);
      if (!selectedPage) throw notFound("Page not found in this app.");
      if (access.protected && !access.allowedPageIds.has(selectedPage.id)) throw forbidden("Your role cannot view this page.");
    } else {
      selectedPage = visiblePages.find((page) => page.slug === "home") ?? visiblePages[0];
    }
    if (!selectedPage) throw forbidden("Your account does not have access to any pages in this app.");
    setRuntimePageCachePolicy(response);
    response.status(200).json({
      data: {
        app: {
          name: app.name,
          slug: app.slug,
          activeTheme: app.activeTheme,
          version: app.version,
          ast: selectedPage.ast,
          pages: visiblePages,
        },
        user: access.account ? { id: access.account._id.toString(), name: access.account.name, email: access.account.email } : null,
      },
    });
  }),
);

router.get(
  "/:appSlug/notifications",
  asyncHandler(async (request, response) => {
    const { appSlug } = parseInput(liveAppParamsSchema, request.params);
    const app = await publishedApp(appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    if (!access.account) throw unauthorized("Sign in to view notifications.");
    const [notifications, unreadCount] = await Promise.all([
      AppNotificationModel.find({ appId: app._id, workspaceId: app.workspaceId, recipientEndUserId: access.account._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      AppNotificationModel.countDocuments({ appId: app._id, workspaceId: app.workspaceId, recipientEndUserId: access.account._id, isRead: false }),
    ]);
    response.status(200).json({
      data: {
        notifications: notifications.map((item) => notificationView(item as unknown as AppNotificationShape & { _id: Types.ObjectId })),
        unreadCount,
      },
    });
  }),
);

router.post(
  "/:appSlug/notifications/read-all",
  asyncHandler(async (request, response) => {
    const { appSlug } = parseInput(liveAppParamsSchema, request.params);
    const app = await publishedApp(appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    if (!access.account) throw unauthorized("Sign in to update notifications.");
    await AppNotificationModel.updateMany(
      { appId: app._id, workspaceId: app.workspaceId, recipientEndUserId: access.account._id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } },
    );
    response.status(200).json({ data: { unreadCount: 0 } });
  }),
);

router.patch(
  "/:appSlug/notifications/:notificationId/read",
  asyncHandler(async (request, response) => {
    const params = parseInput(liveAppParamsSchema.extend({ notificationId: objectIdSchema }).strict(), request.params);
    const app = await publishedApp(params.appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    if (!access.account) throw unauthorized("Sign in to update notifications.");
    const updated = await AppNotificationModel.findOneAndUpdate(
      { _id: new Types.ObjectId(params.notificationId), appId: app._id, workspaceId: app.workspaceId, recipientEndUserId: access.account._id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true },
    ).lean();
    if (!updated) throw notFound("Notification not found.");
    const unreadCount = await AppNotificationModel.countDocuments({ appId: app._id, workspaceId: app.workspaceId, recipientEndUserId: access.account._id, isRead: false });
    response.status(200).json({
      data: {
        notification: notificationView(updated as unknown as AppNotificationShape & { _id: Types.ObjectId }),
        unreadCount,
      },
    });
  }),
);

router.delete(
  "/:appSlug/notifications/:notificationId",
  asyncHandler(async (request, response) => {
    const params = parseInput(liveAppParamsSchema.extend({ notificationId: objectIdSchema }).strict(), request.params);
    const app = await publishedApp(params.appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    if (!access.account) throw unauthorized("Sign in to delete notifications.");
    const result = await AppNotificationModel.deleteOne({
      _id: new Types.ObjectId(params.notificationId),
      appId: app._id,
      workspaceId: app.workspaceId,
      recipientEndUserId: access.account._id,
    });
    if (result.deletedCount === 0) throw notFound("Notification not found.");
    response.status(204).end();
  }),
);

router.post(
  "/:appSlug/entities/:entityName/assets/:fieldName",
  assetUploadRateLimit,
  asyncHandler(async (request, response) => {
    const { appSlug, entityName, fieldName } = parseInput(entityAssetParamsSchema, request.params);
    const contentType = request.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    const parsedContentType = runtimeImageTypeSchema.safeParse(contentType);
    if (!parsedContentType.success) throw badRequest("Upload a JPEG, PNG, WebP, GIF, or AVIF image.");
    const declaredLength = request.get("content-length");
    if (declaredLength !== undefined) {
      const byteLength = Number(declaredLength);
      if (!Number.isSafeInteger(byteLength) || byteLength < 0) throw badRequest("The image upload size is invalid.");
      if (byteLength > runtimeImageMaxBytes) throw new HttpError(413, "IMAGE_TOO_LARGE", "Images must be 5 MB or smaller.");
    }

    const app = await publishedApp(appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    const escapedName = escapeRegExp(entityName);
    const entity = await EntityModel.findOne({ appId: app._id, workspaceId: app.workspaceId, $or: [{ slug: entityName.toLowerCase() }, { name: { $regex: `^${escapedName}$`, $options: "i" } }] });
    if (!entity) throw notFound("Entity not found in this app.");
    const runtimeEntity = entity as EntityShape & { _id: Types.ObjectId };
    const field = (runtimeEntity.fields ?? []).find((item) => item.name === fieldName);
    if (!field || !["File/Image", "Attachment"].includes(field.type)) throw badRequest("Choose an image field to upload to.");
    const policy = await runtimeDataPolicy(app, runtimeEntity._id, runtimeEntity.fields ?? [], access);
    if (policy && !policy.canCreate && !policy.canUpdate) throw forbidden("Your roles cannot upload files to this entity.");
    if (policy && !policy.writeFields.has(fieldName)) throw forbidden(`Your roles cannot upload to the “${field.label}” field.`);

    const encodedFilename = request.get("x-file-name");
    let filename = "image";
    if (encodedFilename) {
      try { filename = decodeURIComponent(encodedFilename).trim().normalize("NFKC"); }
      catch { throw badRequest("The image filename is invalid."); }
    }
    if (!filename || filename.length > 180 || /[\\/\u0000-\u001f\u007f]/.test(filename) || filename === "." || filename === "..") {
      throw badRequest("Choose an image filename up to 180 characters without path separators.");
    }

    const bucket = getAppAssetsBucket();
    const assetId = new Types.ObjectId();
    let uploadedBytes = 0;
    const signature = Buffer.alloc(16);
    let signatureLength = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        uploadedBytes += chunk.length;
        if (uploadedBytes > runtimeImageMaxBytes) {
          callback(new HttpError(413, "IMAGE_TOO_LARGE", "Images must be 5 MB or smaller."));
          return;
        }
        if (signatureLength < signature.length) {
          const headerPart = chunk.subarray(0, signature.length - signatureLength);
          headerPart.copy(signature, signatureLength);
          signatureLength += headerPart.length;
        }
        callback(null, chunk);
      },
    });
    const upload = bucket.openUploadStreamWithId(assetId, filename, {
      metadata: { appId: app._id.toString(), workspaceId: app.workspaceId.toString(), contentType: parsedContentType.data },
    });
    try {
      await pipeline(request, limiter, upload);
    } catch (error) {
      await bucket.delete(assetId).catch(() => undefined);
      throw error;
    }
    if (uploadedBytes === 0 || !imageSignatureMatches(parsedContentType.data, signature.subarray(0, signatureLength))) {
      await bucket.delete(assetId).catch(() => undefined);
      throw badRequest(uploadedBytes === 0 ? "The image file is empty." : "The image contents do not match the selected file type.");
    }

    const id = assetId.toHexString();
    response.status(201).json({ data: { asset: { id, name: filename, url: `/api/assets/${id}`, contentType: parsedContentType.data, size: uploadedBytes } } });
  }),
);

router.post(
  "/:appSlug/entities/:entityName/actions",
  asyncHandler(async (request, response) => {
    const { appSlug, entityName } = parseInput(entityQueryParamsSchema, request.params);
    const input = parseInput(entityActionInputSchema, request.body);
    const app = await publishedApp(appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    const escapedName = escapeRegExp(entityName);
    const entity = await EntityModel.findOne({ appId: app._id, workspaceId: app.workspaceId, $or: [{ slug: entityName.toLowerCase() }, { name: { $regex: `^${escapedName}$`, $options: "i" } }] });
    if (!entity) throw notFound("Entity not found in this app.");
    const runtimeEntity = entity as EntityShape & { _id: Types.ObjectId };
    const policy = await runtimeDataPolicy(app, runtimeEntity._id, runtimeEntity.fields ?? [], access);

    if (policy && input.action === "create" && !policy.canCreate) throw forbidden("Your roles cannot create records in this entity.");
    if (policy && input.action === "update" && !policy.canUpdate) throw forbidden("Your roles cannot update records in this entity.");
    if (policy && input.action === "delete" && !policy.canDelete) throw forbidden("Your roles cannot delete records in this entity.");
    if (input.action !== "delete") assertWritableFields(input.data ?? {}, policy);
    if (input.action !== "create" && policy) {
      const actionConstraint = input.action === "update" ? policy.updateConstraint : policy.deleteConstraint;
      const visibleRecord = await AppRecordModel.exists(applyConstraint({ appId: app._id, workspaceId: app.workspaceId, entityId: runtimeEntity._id, _id: new Types.ObjectId(input.recordId!) }, actionConstraint) as QueryFilter<AppRecordShape>);
      if (!visibleRecord) throw notFound("Record not found or your role does not allow this action on it.");
    }

    if (input.action === "delete") {
      const recordToDelete = await AppRecordModel.findOne({ _id: new Types.ObjectId(input.recordId!), appId: app._id, workspaceId: app.workspaceId, entityId: runtimeEntity._id }).lean();
      await deleteRuntimeEntityRecord(app._id, app.workspaceId, runtimeEntity, input.recordId!);
      const [autoNotifications, workflowResult] = await Promise.all([
        recordToDelete
          ? emitRecordChangeNotifications({
            appId: app._id,
            workspaceId: app.workspaceId,
            entityName: runtimeEntity.name,
            fields: runtimeEntity.fields ?? [],
            action: "deleted",
            recordId: recordToDelete._id,
            recordData: recordToDelete.data,
            actorAccount: access.account,
            ownerEndUserId: recordToDelete.ownerEndUserId ?? null,
            createdByEndUserId: recordToDelete.createdByEndUserId ?? null,
          })
          : Promise.resolve([]),
        recordToDelete
          ? runEntityWorkflows({
            appId: app._id,
            workspaceId: app.workspaceId,
            entityId: runtimeEntity._id,
            entityName: runtimeEntity.name,
            fields: runtimeEntity.fields ?? [],
            event: "deleted",
            recordId: recordToDelete._id,
            record: recordToDelete.data,
            actorAccount: access.account,
            ownerEndUserId: recordToDelete.ownerEndUserId ?? null,
            createdByEndUserId: recordToDelete.createdByEndUserId ?? null,
          })
          : Promise.resolve({ errors: [], actorNotifications: [] }),
      ]);
      if (workflowResult.errors.length) console.error("Workflow execution failed:", workflowResult.errors.join("; "));
      response.status(200).json({
        data: {
          success: true,
          notifications: [...autoNotifications, ...workflowResult.actorNotifications],
          workflowWarnings: workflowResult.errors.length ? ["A workflow could not complete. Contact the app administrator."] : [],
        },
      });
      return;
    }

    const record = input.action === "create"
      ? await createRuntimeEntityRecord(app._id, app.workspaceId, runtimeEntity, input.data ?? {}, {
        createdByEndUserId: access.account?._id ?? null,
        ownerEndUserId: access.account?._id ?? null,
      })
      : await updateRuntimeEntityRecord(app._id, app.workspaceId, runtimeEntity, input.recordId!, input.data ?? {});
    if (input.action === "create" && policy && Object.keys(policy.createConstraint).length > 0) {
      const allowed = await AppRecordModel.exists(applyConstraint({ appId: app._id, workspaceId: app.workspaceId, entityId: runtimeEntity._id, _id: record._id }, policy.createConstraint) as QueryFilter<AppRecordShape>);
      if (!allowed) {
        await deleteRuntimeEntityRecord(app._id, app.workspaceId, runtimeEntity, record._id.toString());
        throw forbidden("The new record does not match your role’s record access filters.");
      }
    }
    const [autoNotifications, workflowResult] = await Promise.all([
      emitRecordChangeNotifications({
        appId: app._id,
        workspaceId: app.workspaceId,
        entityName: runtimeEntity.name,
        fields: runtimeEntity.fields ?? [],
        action: input.action === "create" ? "created" : "updated",
        recordId: record._id,
        recordData: record.data,
        actorAccount: access.account,
        ownerEndUserId: record.ownerEndUserId ?? null,
        createdByEndUserId: record.createdByEndUserId ?? null,
      }),
      runEntityWorkflows({
        appId: app._id,
        workspaceId: app.workspaceId,
        entityId: runtimeEntity._id,
        entityName: runtimeEntity.name,
        fields: runtimeEntity.fields ?? [],
        event: input.action === "create" ? "created" : "updated",
        recordId: record._id,
        record: record.data,
        actorAccount: access.account,
        ownerEndUserId: record.ownerEndUserId ?? null,
        createdByEndUserId: record.createdByEndUserId ?? null,
      }),
    ]);
    if (workflowResult.errors.length) console.error("Workflow execution failed:", workflowResult.errors.join("; "));
    const rows = await resolveEntityRelations(app._id, app.workspaceId, runtimeEntity, [maskRecordData(record as RuntimeEntityRecord, policy)], access, policy);
    response.status(input.action === "create" ? 201 : 200).json({
      data: {
        success: true,
        record: rows[0],
        notifications: [...autoNotifications, ...workflowResult.actorNotifications],
        workflowWarnings: workflowResult.errors.length ? ["A workflow could not complete. Contact the app administrator."] : [],
      },
    });
  }),
);

async function resolveRuntimeFieldMetadata(
  app: AppDocument,
  entity: EntityShape & { _id: Types.ObjectId },
  access: RuntimeAccess,
  policy: RuntimeDataPolicy | null,
) {
  const fields = entity.fields ?? [];
  const vhIds = fields
    .map((field) => field.valueHelpId)
    .filter((id): id is string => typeof id === "string" && /^[a-f\d]{24}$/i.test(id));
  const valueHelps = vhIds.length > 0
    ? await AppValueHelpModel.find({ _id: { $in: vhIds.map((id) => new Types.ObjectId(id)) }, appId: app._id }).lean()
    : [];
  const vhById = new Map(valueHelps.map((vh) => [vh._id.toString(), vh]));

  const resolvedOptionsByVhId = new Map<string, {
    id: string;
    name: string;
    type: "vhConfig" | "vhQuery";
    displayField?: string | undefined;
    secondaryField?: string | undefined;
    options: Array<{ value: string; label: string }>;
  }>();

  for (const vh of valueHelps) {
    const vhId = vh._id.toString();
    if (vh.type === "vhConfig") {
      resolvedOptionsByVhId.set(vhId, {
        id: vhId,
        name: vh.name,
        type: "vhConfig",
        options: (vh.options ?? []).map((option) => ({
          value: option.value,
          label: option.label || option.value,
        })),
      });
      continue;
    }

    const sourceEntity = vh.sourceEntityId
      ? await EntityModel.findOne({ _id: vh.sourceEntityId, appId: app._id, workspaceId: app.workspaceId }).lean()
      : null;
    if (!sourceEntity) {
      resolvedOptionsByVhId.set(vhId, {
        id: vhId,
        name: vh.name,
        type: "vhQuery",
        ...(vh.displayField ? { displayField: vh.displayField } : {}),
        ...(vh.secondaryField ? { secondaryField: vh.secondaryField } : {}),
        options: [],
      });
      continue;
    }

    let targetPolicy: RuntimeDataPolicy | null = null;
    let canReadTarget = true;
    try {
      targetPolicy = await runtimeDataPolicy(app, sourceEntity._id, sourceEntity.fields ?? [], access);
      if (targetPolicy && !targetPolicy.canRead) canReadTarget = false;
    } catch {
      canReadTarget = false;
    }

    if (!canReadTarget) {
      resolvedOptionsByVhId.set(vhId, {
        id: vhId,
        name: vh.name,
        type: "vhQuery",
        ...(vh.displayField ? { displayField: vh.displayField } : {}),
        ...(vh.secondaryField ? { secondaryField: vh.secondaryField } : {}),
        options: [],
      });
      continue;
    }

    const primaryKeyField = (sourceEntity.fields ?? []).find(
      (field) => field.primaryKey === true && (!targetPolicy || targetPolicy.readFields.has(field.name)),
    )?.name ?? null;
    const filter = applyRecordConstraint(
      { appId: app._id, workspaceId: app.workspaceId, entityId: sourceEntity._id },
      targetPolicy,
    ) as QueryFilter<AppRecordShape>;
    const targetRecords = await AppRecordModel.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    const maskedRecords = (targetRecords as RuntimeEntityRecord[]).map((record) => maskRecordData(record, targetPolicy));

    resolvedOptionsByVhId.set(vhId, {
      id: vhId,
      name: vh.name,
      type: "vhQuery",
      ...(vh.displayField ? { displayField: vh.displayField } : {}),
      ...(vh.secondaryField ? { secondaryField: vh.secondaryField } : {}),
      options: maskedRecords.map((record) => ({
        value: record._id.toString(),
        label: formatValueHelpQueryLabel(
          record.data,
          vh.displayField,
          vh.secondaryField,
          primaryKeyField,
          record._id.toString(),
        ),
      })),
    });
  }

  return fields.flatMap((field) => {
    const readable = !policy || policy.readFields.has(field.name);
    const writable = !policy || policy.writeFields.has(field.name);
    if (!readable && !writable) return [];
    const valueHelp = field.valueHelpId ? resolvedOptionsByVhId.get(field.valueHelpId) : undefined;
    return [{
      id: field.id,
      name: field.name,
      label: field.label,
      type: field.type,
      required: field.required,
      primaryKey: field.primaryKey === true,
      ...(field.autoNumber ? { autoNumber: field.autoNumber } : {}),
      ...(field.relationMany !== undefined ? { relationMany: field.relationMany } : {}),
      ...(valueHelp ? { valueHelp } : {}),
      readable,
      writable,
    }];
  });
}

router.get(
  "/:appSlug/entities/:entityName/fields",
  asyncHandler(async (request, response) => {
    const { appSlug, entityName } = parseInput(entityQueryParamsSchema, request.params);
    const app = await publishedApp(appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    const escapedName = escapeRegExp(entityName);
    const entity = await EntityModel.findOne({ appId: app._id, workspaceId: app.workspaceId, $or: [{ slug: entityName.toLowerCase() }, { name: { $regex: `^${escapedName}$`, $options: "i" } }] });
    if (!entity) throw notFound("Entity not found in this app.");
    const runtimeEntity = entity as EntityShape & { _id: Types.ObjectId };
    const policy = await runtimeDataPolicy(app, runtimeEntity._id, runtimeEntity.fields ?? [], access);
    if (policy && !policy.canRead && !policy.canCreate && !policy.canUpdate) {
      throw forbidden("Your roles do not have access to this entity.");
    }
    const fields = await resolveRuntimeFieldMetadata(app, runtimeEntity, access, policy);
    response.status(200).json({ data: { fields } });
  }),
);

router.post(
  "/:appSlug/query/:entityName",
  asyncHandler(async (request, response) => {
    const { appSlug, entityName } = parseInput(entityQueryParamsSchema, request.params);
    const input = parseInput(entityQueryInputSchema, request.body);
    const app = await publishedApp(appSlug);
    const access = await authorizeRuntimeRequest(request, app);
    const escapedName = escapeRegExp(entityName);
    const entity = await EntityModel.findOne({ appId: app._id, workspaceId: app.workspaceId, $or: [{ slug: entityName.toLowerCase() }, { name: { $regex: `^${escapedName}$`, $options: "i" } }] });
    if (!entity) throw notFound("Entity not found in this app.");

    const fields = new Map((entity.fields ?? []).map((field) => [field.name, field]));
    const policy = await runtimeDataPolicy(app, entity._id, entity.fields ?? [], access);
    if (policy && !policy.canRead) throw forbidden("Your roles cannot read records in this entity.");
    const groupByField = input.groupBy ? fields.get(input.groupBy) : undefined;
    if (input.groupBy && !groupByField) throw badRequest(`“${input.groupBy}” is not a field on ${entity.name}.`);
    if (groupByField && !["String", "Email", "Number", "Boolean", "Date", "Relation"].includes(groupByField.type)) {
      throw badRequest(`${groupByField.label} cannot be used to group chart records.`);
    }
    if (groupByField && policy && !policy.readFields.has(groupByField.name)) throw forbidden(`Your roles cannot group by the “${groupByField.label}” field.`);
    const filterConditions: Array<Record<string, unknown>> = [];
    for (const condition of input.filters) {
      const field = fields.get(condition.field);
      if (!field) throw badRequest(`“${condition.field}” is not a field on ${entity.name}.`);
      if (policy && !policy.readFields.has(field.name)) throw forbidden(`Your roles cannot query the “${field.label}” field.`);
      filterConditions.push({ [`data.${field.name}`]: await entityQueryCondition(app._id, app.workspaceId, field, condition) });
    }
    const filter: Record<string, unknown> = {
      appId: app._id,
      workspaceId: app.workspaceId,
      entityId: entity._id,
      ...(input.recordId ? { _id: new Types.ObjectId(input.recordId) } : {}),
    };
    if (filterConditions.length > 0) filter.$and = filterConditions;
    const constrainedFilter = applyRecordConstraint(filter, policy);

    const direction = input.sortOrder === "asc" ? 1 : -1;
    const sort: Record<string, 1 | -1> = input.sortBy ? { [`data.${input.sortBy}`]: direction, _id: direction } : { createdAt: direction, _id: direction };
    if (input.sortBy && !fields.has(input.sortBy)) throw badRequest(`“${input.sortBy}” is not a field on ${entity.name}.`);
    if (input.sortBy && policy && !policy.readFields.has(input.sortBy)) throw forbidden(`Your roles cannot sort by the “${input.sortBy}” field.`);
    const mongoFilter = constrainedFilter as QueryFilter<AppRecordShape>;
    if (groupByField) {
      const groups = await AppRecordModel.aggregate<{ _id: unknown; value: number }>([
        { $match: mongoFilter },
        { $group: { _id: `$data.${groupByField.name}`, value: { $sum: 1 } } },
        { $sort: { value: -1, _id: 1 } },
        { $limit: 12 },
      ]);
      const labels = await relationGroupLabels(app._id, app.workspaceId, groupByField, groups.map((group) => group._id), access);
      response.status(200).json({ data: {
        groups: groups.map((group) => ({
          label: groupByField.type === "Relation" && group._id instanceof Types.ObjectId
            ? labels.get(group._id.toString()) ?? group._id.toString()
            : groupValueLabel(group._id),
          value: group.value,
        })),
      } });
      return;
    }
    const [total, records] = await Promise.all([
      AppRecordModel.countDocuments(mongoFilter),
      AppRecordModel.find(mongoFilter).sort(sort).skip((input.page - 1) * input.pageSize).limit(input.pageSize).lean(),
    ]);
    const visibleRecords = (records as RuntimeEntityRecord[]).map((record) => maskRecordData(record, policy));
    const rows = input.includeRelations
      ? await resolveEntityRelations(app._id, app.workspaceId, entity as EntityShape & { _id: Types.ObjectId }, visibleRecords, access, policy)
      : visibleRecords.map((record) => recordView(record));
    const fieldMetadata = await resolveRuntimeFieldMetadata(app, entity as EntityShape & { _id: Types.ObjectId }, access, policy);
    const primaryKeyField = (entity.fields ?? []).find((field) => field.primaryKey === true && (!policy || policy.readFields.has(field.name)))?.name ?? null;
    response.status(200).json({ data: {
      records: rows,
      total,
      page: input.page,
      pageSize: input.pageSize,
      totalPages: Math.max(1, Math.ceil(total / input.pageSize)),
      fields: fieldMetadata,
      primaryKeyField,
      canRead: !policy || policy.canRead,
      canCreate: !policy || policy.canCreate,
      canUpdate: !policy || policy.canUpdate,
      canDelete: !policy || policy.canDelete,
      ownRecordsOnly: policy?.ownRecordsOnly ?? false,
    } });
  }),
);

router.get(
  "/:appSlug/:collectionName",
  asyncHandler(async (request, response) => {
    const { appSlug, collectionName } = parseInput(collectionParamsSchema, request.params);
    const { limit, before } = parseInput(listQuerySchema, request.query);
    const app = await publishedApp(appSlug);
    await authorizeRuntimeRequest(request, app);

    const filter: QueryFilter<AppRecordShape> = {
      appId: app._id,
      workspaceId: app.workspaceId,
      collectionName,
      entityId: null,
    };
    if (before) {
      const cursor = await AppRecordModel.findOne({
        _id: new Types.ObjectId(before),
        appId: app._id,
        workspaceId: app.workspaceId,
        collectionName,
        entityId: null,
      })
        .select("createdAt")
        .lean();
      if (!cursor) throw badRequest("The pagination cursor is invalid for this collection.");
      filter.$or = [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(before) } },
      ];
    }

    const records = await AppRecordModel.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
    const hasMore = records.length > limit;
    const page = hasMore ? records.slice(0, limit) : records;
    response.status(200).json({
      data: page.map((record) => recordView(record as AppRecordShape & { _id: Types.ObjectId })),
      nextCursor: hasMore ? page.at(-1)?._id.toString() ?? null : null,
    });
  }),
);

router.post(
  "/:appSlug/:collectionName",
  asyncHandler(async (request, response) => {
    const { appSlug, collectionName } = parseInput(collectionParamsSchema, request.params);
    const { data } = parseInput(recordBodySchema, request.body);
    const app = await publishedApp(appSlug);
    await authorizeRuntimeRequest(request, app);
    const record = await AppRecordModel.create({
      appId: app._id,
      workspaceId: app.workspaceId,
      collectionName,
      entityId: null,
      data,
      createdBy: null,
    });
    response.status(201).json({ data: { record: recordView(record) } });
  }),
);

router.get(
  "/:appSlug/:collectionName/:recordId",
  asyncHandler(async (request, response) => {
    const { appSlug, collectionName, recordId } = parseInput(recordParamsSchema, request.params);
    const app = await publishedApp(appSlug);
    await authorizeRuntimeRequest(request, app);
    const record = await AppRecordModel.findOne({
      _id: new Types.ObjectId(recordId),
      appId: app._id,
      workspaceId: app.workspaceId,
      collectionName,
      entityId: null,
    }).lean();
    if (!record) throw notFound("Record not found.");
    response.status(200).json({ data: { record: recordView(record as AppRecordShape & { _id: Types.ObjectId }) } });
  }),
);

router.put(
  "/:appSlug/:collectionName/:recordId",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appSlug, collectionName, recordId } = parseInput(recordParamsSchema, request.params);
    const { data } = parseInput(recordBodySchema, request.body);
    const app = await publishedApp(appSlug);
    const auth = getAuthContext(request);
    await requireWorkspaceAccess(app.workspaceId, auth, workspaceEditors);
    const record = await AppRecordModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(recordId),
        appId: app._id,
        workspaceId: app.workspaceId,
        collectionName,
        entityId: null,
      },
      { $set: { data } },
      { new: true, runValidators: true },
    );
    if (!record) throw notFound("Record not found.");
    response.status(200).json({ data: { record: recordView(record) } });
  }),
);

router.delete(
  "/:appSlug/:collectionName/:recordId",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appSlug, collectionName, recordId } = parseInput(recordParamsSchema, request.params);
    const app = await publishedApp(appSlug);
    const auth = getAuthContext(request);
    await requireWorkspaceAccess(app.workspaceId, auth, workspaceEditors);
    const result = await AppRecordModel.deleteOne({
      _id: new Types.ObjectId(recordId),
      appId: app._id,
      workspaceId: app.workspaceId,
      collectionName,
      entityId: null,
    });
    if (result.deletedCount === 0) throw notFound("Record not found.");
    response.status(204).end();
  }),
);

export const runtimeRouter = router;
