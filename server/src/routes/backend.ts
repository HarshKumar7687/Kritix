import { randomUUID } from "node:crypto";
import { Router } from "express";
import { Types } from "mongoose";
import {
  createEntityFieldInputSchema,
  createEntityInputSchema,
  createRelationshipInputSchema,
  createValueHelpInputSchema,
  entityFieldNameSchema,
  entityFieldSchema,
  entityFieldsSchema,
  entityAttachmentListSchema,
  entityFileImageValueSchema,
  entityLocationSchema,
  entityPrimaryKeyTypes,
  jsonObjectSchema,
  updateEntityFieldInputSchema,
  updateEntityInputSchema,
  updateRelationshipInputSchema,
  updateValueHelpInputSchema,
  type EntityFieldDefinition,
  type EntityFieldType,
  type EntityPrimaryKeyType,
  type EntityRelationship,
  type JsonValue,
  type RelationshipType,
} from "@kritix/shared";
import { z } from "zod";
import { AppModel } from "../models/App.js";
import { AppRecordModel } from "../models/AppRecord.js";
import { EntityModel, type EntityShape } from "../models/Entity.js";
import { EntityAutoNumberCounterModel } from "../models/EntityAutoNumberCounter.js";
import { EntityRelationshipModel, type EntityRelationshipShape } from "../models/EntityRelationship.js";
import { EntityRelationLinkModel } from "../models/EntityRelationLink.js";
import { relationLinkDocuments, relationshipSidesForEntity } from "../services/entityRelationshipSides.js";
import { AppDataPermissionModel } from "../models/AppDataPermission.js";
import { AppWorkflowModel } from "../models/AppWorkflow.js";
import { AppValueHelpModel, type AppValueHelpShape } from "../models/AppValueHelp.js";
import { EndUserAccountModel } from "../models/EndUserAccount.js";
import { assertFieldValueHelpCompatible, assertRecordValueHelps, formatValueHelpQueryLabel, valueHelpView } from "../services/valueHelpService.js";
import { entityRecordRateLimit } from "../middleware/rateLimits.js";
import { authenticate, getAuthContext } from "../middleware/authenticate.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { badRequest, conflict, notFound } from "../http/errors.js";
import { objectIdSchema, parseInput } from "../http/validation.js";
import { requireWorkspaceAccess, workspaceEditors, workspaceReaders } from "../security/workspaceAccess.js";
import { requireAppCreator } from "../security/appCreator.js";
import { runEntityWorkflows } from "../services/workflowEngine.js";
import { emitRecordChangeNotifications } from "../services/appNotifications.js";

const router = Router();
router.use(authenticate);

const appParams = z.object({ appId: objectIdSchema }).strict();
const entityParams = appParams.extend({ entityId: objectIdSchema }).strict();
const fieldParams = entityParams.extend({ fieldId: z.string().uuid() }).strict();
const relationshipParams = appParams.extend({ relationshipId: objectIdSchema }).strict();
const valueHelpParams = appParams.extend({ valueHelpId: objectIdSchema }).strict();
const recordParams = entityParams.extend({ recordId: objectIdSchema }).strict();
const recordListQuery = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(),
  filterField: entityFieldNameSchema.optional(),
  filterValue: z.string().max(500).optional(),
  sortBy: entityFieldNameSchema.optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  includeRelations: z.enum(["true", "false"]).default("true"),
}).strict();
const relationshipUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sourceEntityId: objectIdSchema,
  targetEntityId: objectIdSchema,
  type: z.enum(["one-to-one", "one-to-many", "many-to-many"]),
  fieldName: entityFieldNameSchema,
  inverseFieldName: entityFieldNameSchema.optional(),
}).strict();
const recordBodySchema = z.object({
  data: jsonObjectSchema,
  ownerEndUserId: objectIdSchema.nullable().optional(),
}).strict();

function slugifyEntity(value: string, stableId: string = randomUUID()): string {
  const base = value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 54) || "entity";
  return `${base}_${stableId.replaceAll("-", "").slice(-8)}`;
}

function slugifyValueHelp(value: string, stableId: string = randomUUID()): string {
  const base = value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 54) || "value_help";
  return `${base}_${stableId.replaceAll("-", "").slice(-8)}`;
}

async function validateFieldValueHelpAssignment(appId: Types.ObjectId, field: EntityFieldDefinition): Promise<void> {
  if (!field.valueHelpId) return;
  const valueHelp = await AppValueHelpModel.findOne({ _id: new Types.ObjectId(field.valueHelpId), appId }).lean();
  if (!valueHelp) throw badRequest("Selected Value Help does not belong to this app.");
  assertFieldValueHelpCompatible(field, valueHelp);
}

function entityView(entity: EntityShape & { _id: Types.ObjectId }): EntityDefinitionView {
  return {
    id: entity._id.toString(), appId: entity.appId.toString(), name: entity.name, slug: entity.slug,
    fields: entity.fields ?? [], createdAt: entity.createdAt.toISOString(), updatedAt: entity.updatedAt.toISOString(),
  };
}

type EntityDefinitionView = {
  id: string; appId: string; name: string; slug: string; fields: EntityFieldDefinition[]; createdAt: string; updatedAt: string;
};

function relationshipView(relationship: EntityRelationshipShape & { _id: Types.ObjectId }): EntityRelationship {
  return {
    id: relationship._id.toString(), appId: relationship.appId.toString(), name: relationship.name,
    sourceEntityId: relationship.sourceEntityId.toString(), targetEntityId: relationship.targetEntityId.toString(),
    type: relationship.type, fieldName: relationship.fieldName, inverseFieldName: relationship.inverseFieldName,
    createdAt: relationship.createdAt.toISOString(), updatedAt: relationship.updatedAt.toISOString(),
  };
}

async function loadApp(request: import("express").Request, appId: string, editor = false) {
  const app = await AppModel.findById(appId);
  if (!app) throw notFound("App not found.");
  if (editor) requireAppCreator(app, getAuthContext(request));
  else await requireWorkspaceAccess(app.workspaceId, getAuthContext(request), workspaceReaders);
  return app;
}

async function loadEntity(appId: Types.ObjectId, entityId: string) {
  const entity = await EntityModel.findOne({ _id: new Types.ObjectId(entityId), appId });
  if (!entity) throw notFound("Entity not found in this app.");
  return entity;
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

function fieldRequirements(value: unknown): unknown {
  const normalized = primaryKeyRequirements(value);
  if (typeof normalized !== "object" || normalized === null || Array.isArray(normalized)) return normalized;
  const field = normalized as { autoNumber?: unknown };
  return field.autoNumber ? { ...normalized, required: true, unique: true } : normalized;
}

async function allocateAutoNumber(appId: Types.ObjectId, entity: EntityShape & { _id: Types.ObjectId }, field: EntityFieldDefinition): Promise<string | number> {
  const configuration = field.autoNumber;
  if (!configuration || (field.type !== "String" && field.type !== "Number")) throw badRequest(`${field.label} has invalid auto number settings.`);
  const filter = { appId, entityId: entity._id, fieldId: field.id };
  try {
    await EntityAutoNumberCounterModel.updateOne(filter, {
      $setOnInsert: { ...filter, value: configuration.startAt - 1 },
    }, { upsert: true });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
  const counter = await EntityAutoNumberCounterModel.findOneAndUpdate(filter, { $inc: { value: 1 } }, { new: true }).lean();
  if (!counter || !Number.isSafeInteger(counter.value)) throw conflict(`The auto number sequence for ${field.label} has reached its limit.`);
  return field.type === "Number" ? counter.value : `${configuration.prefix}${counter.value}${configuration.suffix}`;
}

async function materializeAutoNumbers(
  appId: Types.ObjectId,
  entity: EntityShape & { _id: Types.ObjectId },
  rawData: unknown,
  existing?: Record<string, unknown>,
): Promise<Record<string, JsonValue>> {
  const data = parseInput(jsonObjectSchema, rawData) as Record<string, JsonValue>;
  for (const field of entity.fields ?? []) {
    if (!field.autoNumber) continue;
    if (existing && Object.hasOwn(existing, field.name)) {
      data[field.name] = existing[field.name] as JsonValue;
      continue;
    }
    let generated: string | number;
    let attempts = 0;
    do {
      generated = await allocateAutoNumber(appId, entity, field);
      attempts += 1;
      if (attempts > 10_000) throw conflict(`Could not find an unused auto number for ${field.label}.`);
    } while (await AppRecordModel.exists({ appId, entityId: entity._id, [`data.${field.name}`]: generated }));
    data[field.name] = generated;
  }
  return data;
}

function uniqueIndexName(entityId: string, fieldName: string): string {
  return `uniq_${entityId}_${fieldName}`;
}

async function createFieldUniqueIndex(entityId: string, field: EntityFieldDefinition): Promise<void> {
  if (!field.unique || field.type === "Relation" && field.relationMany) return;
  const index = { appId: 1, entityId: 1, [`data.${field.name}`]: 1 };
  await AppRecordModel.collection.createIndex(index, {
    name: uniqueIndexName(entityId, field.name), unique: true,
    partialFilterExpression: { entityId: new Types.ObjectId(entityId), [`data.${field.name}`]: { $exists: true } },
  });
}

async function dropFieldUniqueIndex(entityId: string, fieldName: string): Promise<void> {
  await AppRecordModel.collection.dropIndex(uniqueIndexName(entityId, fieldName)).catch((error: unknown) => {
    if (!(typeof error === "object" && error !== null && "codeName" in error && (error as { codeName?: unknown }).codeName === "IndexNotFound")) throw error;
  });
}

function primaryKeyRequirements(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value) || (value as { primaryKey?: unknown }).primaryKey !== true) return value;
  return { ...value, required: true, unique: true };
}

function isPrimaryKeyType(type: EntityFieldType): type is EntityPrimaryKeyType {
  return entityPrimaryKeyTypes.includes(type as EntityPrimaryKeyType);
}

function coercePrimaryKeyValue(value: unknown, field: EntityFieldDefinition): unknown {
  if (!isPrimaryKeyType(field.type)) throw badRequest("Primary keys must use String, Number, Boolean, Date, or Email fields.");
  let next: unknown;
  switch (field.type) {
    case "String": next = typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : undefined; break;
    case "Number": {
      const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
      next = Number.isFinite(number) ? number : undefined;
      break;
    }
    case "Boolean":
      next = typeof value === "boolean" ? value : value === "true" || value === 1 ? true : value === "false" || value === 0 ? false : undefined;
      break;
    case "Date": {
      const timestamp = typeof value === "string" || typeof value === "number" ? Date.parse(String(value)) : Number.NaN;
      next = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
      break;
    }
    case "Email": next = typeof value === "string" ? value.trim() : undefined; break;
    default: next = undefined;
  }
  if (next === undefined || next === "") throw conflict(`Values in ${field.label} cannot be converted to the new primary key type.`);
  if (field.type === "Number" && (field.validation?.min !== undefined && (next as number) < field.validation.min || field.validation?.max !== undefined && (next as number) > field.validation.max)) throw conflict(`Converted values for ${field.label} would violate its number limits.`);
  if (typeof next === "string" && (field.validation?.minLength !== undefined && next.length < field.validation.minLength || field.validation?.maxLength !== undefined && next.length > field.validation.maxLength)) throw conflict(`Converted values for ${field.label} would violate its length limits.`);
  if (field.type === "Email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next as string)) throw conflict(`Values in ${field.label} must remain valid email addresses.`);
  return next;
}

async function ensurePrimaryKeyValues(entity: EntityShape & { _id: Types.ObjectId }, field: EntityFieldDefinition): Promise<void> {
  const property = `data.${field.name}`;
  const missing = await AppRecordModel.countDocuments({ appId: entity.appId, workspaceId: entity.workspaceId, entityId: entity._id, $or: [{ [property]: { $exists: false } }, { [property]: null }, { [property]: "" }] });
  if (missing > 0) throw conflict(`Fill in ${field.label} on every existing record before making it the primary key.`);
}

async function migratePrimaryKeyValues(entity: EntityShape & { _id: Types.ObjectId }, current: EntityFieldDefinition, updated: EntityFieldDefinition): Promise<void> {
  await ensurePrimaryKeyValues(entity, current);
  const records = await AppRecordModel.find({ appId: entity.appId, workspaceId: entity.workspaceId, entityId: entity._id }).select("_id data").lean();
  const values = new Set<string>();
  const changes = records.map((record) => {
    const before = record.data?.[current.name];
    if (before === undefined || before === null || before === "") throw conflict(`Fill in ${current.label} on every existing record before changing the primary key.`);
    const after = coercePrimaryKeyValue(before, updated);
    const identity = `${typeof after}:${String(after)}`;
    if (values.has(identity)) throw conflict(`Changing the primary key would create duplicate values in ${updated.label}.`);
    values.add(identity);
    return { id: record._id, before, after };
  });
  const write = (restore: boolean) => changes.map(({ id, before, after }) => ({
    updateOne: {
      filter: { _id: id, appId: entity.appId, entityId: entity._id },
      update: restore
        ? { $set: { [`data.${current.name}`]: before }, ...(current.name !== updated.name ? { $unset: { [`data.${updated.name}`]: "" as const } } : {}) }
        : { $set: { [`data.${updated.name}`]: after }, ...(current.name !== updated.name ? { $unset: { [`data.${current.name}`]: "" as const } } : {}) },
    },
  }));
  if (changes.length > 0) await AppRecordModel.bulkWrite(write(false), { ordered: true });
  try {
    await createFieldUniqueIndex(entity._id.toString(), updated);
    if (current.unique && (current.name !== updated.name || !updated.unique)) await dropFieldUniqueIndex(entity._id.toString(), current.name);
  } catch (error) {
    if (changes.length > 0) await AppRecordModel.bulkWrite(write(true), { ordered: true }).catch(() => undefined);
    if (updated.name !== current.name || !current.unique) await dropFieldUniqueIndex(entity._id.toString(), updated.name).catch(() => undefined);
    if (isDuplicateKey(error)) throw conflict(`Changing the primary key would create duplicate values in ${updated.label}.`);
    throw error;
  }
}

function emptyValue(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string" && value.trim() === "" || Array.isArray(value) && value.length === 0;
}

function asObjectId(value: unknown): Types.ObjectId | null {
  if (value instanceof Types.ObjectId) return value;
  if (typeof value === "string" && /^[a-f\d]{24}$/i.test(value)) return new Types.ObjectId(value);
  return null;
}

type ValidatedRecord = { data: Record<string, unknown>; manyToMany: Map<string, Types.ObjectId[]> };

async function validateRecordData(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  entity: EntityShape & { _id: Types.ObjectId },
  rawData: unknown,
  existing?: Record<string, unknown>,
  excludedRecordId?: Types.ObjectId,
): Promise<ValidatedRecord> {
  const incoming = parseInput(jsonObjectSchema, rawData) as Record<string, JsonValue>;
  const values: Record<string, unknown> = { ...(existing ?? {}), ...incoming };
  const allowedNames = new Set((entity.fields ?? []).map((field) => field.name));
  for (const key of Object.keys(incoming)) if (!allowedNames.has(key)) throw badRequest(`“${key}” is not a field on ${entity.name}.`);

  const normalized: Record<string, unknown> = {};
  const manyToMany = new Map<string, Types.ObjectId[]>();
  for (const field of entity.fields ?? []) {
    let value: unknown = values[field.name];
    if (value === undefined && existing === undefined && field.defaultValue !== undefined) value = field.defaultValue;
    if (emptyValue(value)) {
      if (field.required) throw badRequest(`${field.label} is required.`);
      if (field.type === "File/Image" && Object.hasOwn(incoming, field.name)) normalized[field.name] = "";
      if (field.type === "Attachment" && Array.isArray(value) && Object.hasOwn(incoming, field.name)) normalized[field.name] = [];
      if (field.type === "Relation" && field.relationshipType === "many-to-many" && field.relationshipId && Object.hasOwn(values, field.name)) manyToMany.set(field.relationshipId, []);
      continue;
    }

    switch (field.type satisfies EntityFieldType) {
      case "String":
      case "Email":
      {
        if (typeof value !== "string") throw badRequest(`${field.label} must be text.`);
        if (field.validation?.minLength !== undefined && value.length < field.validation.minLength) throw badRequest(`${field.label} is shorter than the minimum length.`);
        if (field.validation?.maxLength !== undefined && value.length > field.validation.maxLength) throw badRequest(`${field.label} is longer than the maximum length.`);
        if (field.type === "Email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) throw badRequest(`${field.label} must be a valid email address.`);
        normalized[field.name] = field.type === "Email" ? value.trim().toLowerCase() : value;
        break;
      }
      case "File/Image": {
        const imageValue = entityFileImageValueSchema.safeParse(value);
        if (!imageValue.success) throw badRequest(`${field.label} must be an image URL or up to 10 uploaded images.`);
        normalized[field.name] = imageValue.data;
        break;
      }
      case "Attachment": {
        const attachments = entityAttachmentListSchema.safeParse(value);
        if (!attachments.success) throw badRequest(`${field.label} must contain up to 10 valid image attachments, each no larger than 5 MB.`);
        normalized[field.name] = attachments.data;
        break;
      }
      case "Location": {
        const location = entityLocationSchema.safeParse(value);
        if (!location.success) throw badRequest(`${field.label} needs a latitude from -90 to 90 and a longitude from -180 to 180.`);
        normalized[field.name] = location.data;
        break;
      }
      case "Number": {
        if (typeof value !== "number" || !Number.isFinite(value)) throw badRequest(`${field.label} must be a finite number.`);
        if (field.validation?.min !== undefined && value < field.validation.min) throw badRequest(`${field.label} must be at least ${field.validation.min}.`);
        if (field.validation?.max !== undefined && value > field.validation.max) throw badRequest(`${field.label} must be at most ${field.validation.max}.`);
        normalized[field.name] = value;
        break;
      }
      case "Boolean":
        if (typeof value !== "boolean") throw badRequest(`${field.label} must be true or false.`);
        normalized[field.name] = value;
        break;
      case "Date": {
        if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw badRequest(`${field.label} must be a valid date.`);
        normalized[field.name] = new Date(value).toISOString();
        break;
      }
      case "Object":
        if (typeof value !== "object" || value === null || Array.isArray(value)) throw badRequest(`${field.label} must be an object.`);
        normalized[field.name] = value;
        break;
      case "Array":
        if (!Array.isArray(value)) throw badRequest(`${field.label} must be an array.`);
        normalized[field.name] = value;
        break;
      case "Relation": {
        const targetId = field.relationEntityId;
        if (!targetId) throw badRequest(`${field.label} has no target entity configured.`);
        const ids = field.relationMany ? value : [value];
        if (!Array.isArray(ids)) throw badRequest(`${field.label} must contain related record ids.`);
        const objectIds = ids.map(asObjectId);
        if (objectIds.some((id) => id === null)) throw badRequest(`${field.label} contains an invalid record id.`);
        const safeIds = objectIds as Types.ObjectId[];
        const targetCount = safeIds.length === 0 ? 0 : await AppRecordModel.countDocuments({ appId, workspaceId, entityId: new Types.ObjectId(targetId), _id: { $in: safeIds } });
        if (targetCount !== safeIds.length) throw badRequest(`${field.label} can only reference records from its target entity in this app.`);
        if (field.relationshipType === "many-to-many" && field.relationshipId) manyToMany.set(field.relationshipId, safeIds);
        else normalized[field.name] = field.relationMany ? safeIds : safeIds[0];
        break;
      }
    }

    if (field.unique && normalized[field.name] !== undefined && !(field.type === "Relation" && field.relationMany)) {
      const uniqueFilter = { appId, entityId: entity._id, [`data.${field.name}`]: normalized[field.name], ...(excludedRecordId ? { _id: { $ne: excludedRecordId } } : {}) };
      if (await AppRecordModel.exists(uniqueFilter)) throw conflict(`${field.label} must be unique; another record already uses this value.`);
    }
  }

  await assertRecordValueHelps(appId, entity.fields ?? [], normalized);
  return { data: normalized, manyToMany };
}

function idArray(value: unknown): Types.ObjectId[] {
  if (Array.isArray(value)) return value.map(asObjectId).filter((item): item is Types.ObjectId => item !== null);
  const id = asObjectId(value);
  return id ? [id] : [];
}

function recordView(record: { _id: Types.ObjectId; data: Record<string, unknown>; ownerEndUserId?: Types.ObjectId | null; createdAt: Date; updatedAt: Date }) {
  return {
    id: record._id.toString(),
    data: record.data,
    ...(record.ownerEndUserId ? { ownerEndUserId: record.ownerEndUserId.toString() } : {}),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

async function resolveRecordRelations(appId: Types.ObjectId, entity: EntityShape & { _id: Types.ObjectId }, records: Array<{ _id: Types.ObjectId; data: Record<string, unknown>; ownerEndUserId?: Types.ObjectId | null; createdAt: Date; updatedAt: Date }>) {
  const relationships = await EntityRelationshipModel.find({ appId, $or: [{ sourceEntityId: entity._id }, { targetEntityId: entity._id }] }).lean();
  return Promise.all(records.map(async (record) => {
    const resolved: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
    for (const relationship of relationships) {
      for (const side of relationshipSidesForEntity(relationship, entity._id)) {
        const relatedIds = relationship.type === "many-to-many"
          ? (await EntityRelationLinkModel.find({ appId, relationshipId: relationship._id, ...(side.sourceSide ? { sourceRecordId: record._id } : { targetRecordId: record._id }) }).select(side.sourceSide ? "targetRecordId" : "sourceRecordId").lean()).map((link) => side.sourceSide ? link.targetRecordId : link.sourceRecordId)
          : side.sourceSide ? idArray(record.data[relationship.fieldName])
            : (await AppRecordModel.find({ appId, entityId: relationship.sourceEntityId, [`data.${relationship.fieldName}`]: record._id }).select("_id").lean()).map((item) => item._id);
        const relatedRecords = relatedIds.length > 0 ? await AppRecordModel.find({ appId, entityId: side.relatedEntityId, _id: { $in: relatedIds } }).select("data createdAt updatedAt").lean() : [];
        const byId = new Map(relatedRecords.map((item) => [item._id.toString(), item]));
        resolved[side.fieldName] = relatedIds.flatMap((relatedId) => {
          const found = byId.get(relatedId.toString());
          return found ? [{ id: found._id.toString(), data: found.data }] : [];
        });
      }
    }
    return { ...recordView(record), relations: resolved };
  }));
}

async function setManyToManyLinks(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  relationshipValues: Map<string, Types.ObjectId[]>,
  sourceRecordId: Types.ObjectId,
): Promise<void> {
  for (const [relationshipId, targetIds] of relationshipValues) {
    const relationshipObjectId = new Types.ObjectId(relationshipId);
    await EntityRelationLinkModel.deleteMany({ appId, relationshipId: relationshipObjectId, sourceRecordId });
    if (targetIds.length) await EntityRelationLinkModel.insertMany(relationLinkDocuments(appId, workspaceId, relationshipObjectId, sourceRecordId, targetIds), { ordered: true });
  }
}

router.get("/apps/:appId/entities", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParams, request.params);
  const app = await loadApp(request, appId);
  const entities = await EntityModel.find({ appId: app._id }).sort({ name: 1 }).lean();
  const counts = await AppRecordModel.aggregate([{ $match: { appId: app._id, workspaceId: app.workspaceId, entityId: { $ne: null } } }, { $group: { _id: "$entityId", count: { $sum: 1 } } }]);
  const countByEntity = new Map(counts.map((item) => [String(item._id), item.count as number]));
  const entityRows = entities.map((entity) => ({
    ...entityView(entity as unknown as EntityShape & { _id: Types.ObjectId }),
    recordCount: countByEntity.get(entity._id.toString()) ?? 0,
  }));
  response.status(200).json({ data: { entities: entityRows } });
}));

router.post("/apps/:appId/entities", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParams, request.params);
  const app = await loadApp(request, appId, true);
  const input = parseInput(createEntityInputSchema, request.body);
  if (await EntityModel.exists({ appId: app._id, name: { $regex: `^${input.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } })) throw conflict("An entity with that name already exists in this app.");
  const entityId = new Types.ObjectId();
  const slug = slugifyEntity(input.name, entityId.toString());
  const keyLabel = input.primaryKey.name.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  const primaryKey: EntityFieldDefinition = { id: randomUUID(), name: input.primaryKey.name, label: keyLabel, type: input.primaryKey.type, required: true, unique: true, primaryKey: true };
  try {
    const entity = await EntityModel.create({ _id: entityId, appId: app._id, workspaceId: app.workspaceId, name: input.name, slug, fields: [primaryKey] });
    try { await createFieldUniqueIndex(entity._id.toString(), primaryKey); }
    catch (error) { await EntityModel.deleteOne({ _id: entity._id, appId: app._id }); throw error; }
    response.status(201).json({ data: { entity: entityView(entity) } });
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("An entity with that name already exists in this app.");
    throw error;
  }
}));

router.get("/apps/:appId/entities/:entityId", asyncHandler(async (request, response) => {
  const params = parseInput(entityParams, request.params);
  const app = await loadApp(request, params.appId);
  const entity = await loadEntity(app._id, params.entityId);
  const recordCount = await AppRecordModel.countDocuments({ appId: app._id, workspaceId: app.workspaceId, entityId: entity._id });
  const relationships = await EntityRelationshipModel.find({ appId: app._id, $or: [{ sourceEntityId: entity._id }, { targetEntityId: entity._id }] }).sort({ name: 1 }).lean();
  response.status(200).json({ data: { entity: { ...entityView(entity), recordCount }, relationships: relationships.map((item) => relationshipView(item as EntityRelationshipShape & { _id: Types.ObjectId })) } });
}));

router.patch("/apps/:appId/entities/:entityId", asyncHandler(async (request, response) => {
  const params = parseInput(entityParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const input = parseInput(updateEntityInputSchema, request.body);
  const entity = await loadEntity(app._id, params.entityId);
  if (await EntityModel.exists({ appId: app._id, _id: { $ne: entity._id }, name: { $regex: `^${input.name!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } })) throw conflict("An entity with that name already exists in this app.");
  entity.name = input.name!;
  entity.slug = slugifyEntity(input.name!, entity._id.toString());
  try {
    await entity.save();
    await AppRecordModel.updateMany({ appId: app._id, entityId: entity._id }, { $set: { collectionName: entity.slug } });
    response.status(200).json({ data: { entity: entityView(entity) } });
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("An entity with that name already exists in this app.");
    throw error;
  }
}));

router.delete("/apps/:appId/entities/:entityId", asyncHandler(async (request, response) => {
  const params = parseInput(entityParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const entity = await loadEntity(app._id, params.entityId);
  const relationships = await EntityRelationshipModel.find({ appId: app._id, $or: [{ sourceEntityId: entity._id }, { targetEntityId: entity._id }] }).lean();
  const relationshipIds = relationships.map((item) => item._id);
  await Promise.all((entity.fields ?? []).filter((field) => field.unique).map((field) => dropFieldUniqueIndex(entity._id.toString(), field.name)));
  await Promise.all(relationships.map((item) => dropFieldUniqueIndex(item.sourceEntityId.toString(), item.fieldName)));
  await EntityRelationLinkModel.deleteMany({ appId: app._id, relationshipId: { $in: relationshipIds } });
  await EntityRelationshipModel.deleteMany({ appId: app._id, _id: { $in: relationshipIds } });
  await AppRecordModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId, entityId: entity._id });
  await EntityAutoNumberCounterModel.deleteMany({ appId: app._id, entityId: entity._id });
  await Promise.all([
    AppDataPermissionModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId, entityId: entity._id }),
    AppWorkflowModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId, "trigger.entityId": entity._id }),
  ]);
  const deletedValueHelps = await AppValueHelpModel.find({ appId: app._id, sourceEntityId: entity._id }).select("_id").lean();
  const deletedValueHelpIds = new Set(deletedValueHelps.map((item) => item._id.toString()));
  if (deletedValueHelpIds.size > 0) {
    await AppValueHelpModel.deleteMany({ appId: app._id, _id: { $in: deletedValueHelps.map((item) => item._id) } });
  }
  const remaining = await EntityModel.find({ appId: app._id, _id: { $ne: entity._id } });
  for (const candidate of remaining) {
    const removedRelations = (candidate.fields ?? []).filter((field) => field.type === "Relation" && field.relationEntityId === entity._id.toString());
    candidate.fields = (candidate.fields ?? [])
      .filter((field) => !removedRelations.some((removed) => removed.id === field.id))
      .map((field) => {
        if (!field.valueHelpId || !deletedValueHelpIds.has(field.valueHelpId)) return field;
        const { valueHelpId: _removedVh, ...rest } = field;
        return rest;
      });
    await candidate.save();
    for (const field of removedRelations) await AppRecordModel.updateMany({ appId: app._id, entityId: candidate._id }, { $unset: { [`data.${field.name}`]: "" } });
  }
  await EntityModel.deleteOne({ _id: entity._id, appId: app._id });
  response.status(204).end();
}));

router.post("/apps/:appId/entities/:entityId/fields", asyncHandler(async (request, response) => {
  const params = parseInput(entityParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const entity = await loadEntity(app._id, params.entityId);
  const input = parseInput(createEntityFieldInputSchema, fieldRequirements(request.body));
  const field = entityFieldSchema.parse({ ...input, id: input.id ?? randomUUID() });
  if (field.type === "Relation" && (!field.relationEntityId || !await EntityModel.exists({ _id: field.relationEntityId, appId: app._id }))) throw badRequest("The related entity must belong to this app.");
  await validateFieldValueHelpAssignment(app._id, field);
  if ((entity.fields ?? []).some((item) => item.name.toLowerCase() === field.name.toLowerCase())) throw conflict("A field with that name already exists.");
  if (field.primaryKey) await ensurePrimaryKeyValues(entity, field);
  const previousFields = entity.fields ?? [];
  entity.fields = [...previousFields.map((current) => field.primaryKey && current.primaryKey ? { ...current, primaryKey: false } : current), field];
  await entity.save();
  try {
    await createFieldUniqueIndex(entity._id.toString(), field);
  } catch (error) {
    entity.fields = previousFields;
    await entity.save();
    if (isDuplicateKey(error)) throw conflict(`Existing records contain duplicate values for ${field.label}; make those values unique before adding this constraint.`);
    throw error;
  }
  response.status(201).json({ data: { entity: entityView(entity), field } });
}));

router.put("/apps/:appId/entities/:entityId/fields/:fieldId", asyncHandler(async (request, response) => {
  const params = parseInput(fieldParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const entity = await loadEntity(app._id, params.entityId);
  const input = parseInput(updateEntityFieldInputSchema, fieldRequirements(request.body));
  const index = (entity.fields ?? []).findIndex((field) => field.id === params.fieldId);
  if (index < 0) throw notFound("Field not found.");
  const current = entity.fields[index]!;
  if (current.relationshipId && (input.type !== "Relation" || input.relationEntityId !== current.relationEntityId || input.relationMany !== current.relationMany)) throw badRequest("Edit this relationship from the Relationships designer so its references stay consistent.");
  if (input.type === "Relation" && (!input.relationEntityId || !await EntityModel.exists({ _id: input.relationEntityId, appId: app._id }))) throw badRequest("The related entity must belong to this app.");
  if ((entity.fields ?? []).some((field, fieldIndex) => fieldIndex !== index && field.name.toLowerCase() === input.name.toLowerCase())) throw conflict("A field with that name already exists.");
  const updatedField = entityFieldSchema.parse({ ...input, id: current.id, ...(current.relationshipId ? { relationshipId: current.relationshipId, relationshipType: current.relationshipType } : {}) });
  await validateFieldValueHelpAssignment(app._id, updatedField);
  const previousFields = entity.fields;
  if (updatedField.primaryKey && !current.primaryKey) await ensurePrimaryKeyValues(entity, current);
  const nextFields = previousFields.map((field, fieldIndex) => {
    if (fieldIndex === index) return updatedField;
    return updatedField.primaryKey && field.primaryKey ? { ...field, primaryKey: false } : field;
  });
  entity.fields = entityFieldsSchema.parse(nextFields);
  await entity.save();
  try {
    const primaryKeyShapeChanged = updatedField.primaryKey && (current.name !== updatedField.name || current.type !== updatedField.type);
    if (primaryKeyShapeChanged) await migratePrimaryKeyValues(entity, current, updatedField);
    else {
      await createFieldUniqueIndex(entity._id.toString(), updatedField);
      if (current.unique && (current.name !== updatedField.name || !updatedField.unique)) await dropFieldUniqueIndex(entity._id.toString(), current.name);
    }
  } catch (error) {
    entity.fields = previousFields;
    await entity.save();
    if (updatedField.unique && (current.name !== updatedField.name || !current.unique)) await dropFieldUniqueIndex(entity._id.toString(), updatedField.name).catch(() => undefined);
    if (isDuplicateKey(error)) throw conflict(`Existing records contain duplicate values for ${updatedField.label}; resolve them before enabling unique values.`);
    throw error;
  }
  response.status(200).json({ data: { entity: entityView(entity), field: updatedField } });
}));

router.delete("/apps/:appId/entities/:entityId/fields/:fieldId", asyncHandler(async (request, response) => {
  const params = parseInput(fieldParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const entity = await loadEntity(app._id, params.entityId);
  const field = (entity.fields ?? []).find((item) => item.id === params.fieldId);
  if (!field) throw notFound("Field not found.");
  if (field.relationshipId) throw badRequest("Delete this relationship from the Relationships designer; its field is managed there.");
  entity.fields = (entity.fields ?? []).filter((item) => item.id !== params.fieldId);
  await entity.save();
  if (field.unique) await dropFieldUniqueIndex(entity._id.toString(), field.name);
  await EntityAutoNumberCounterModel.deleteOne({ appId: app._id, entityId: entity._id, fieldId: field.id });
  await AppRecordModel.updateMany({ appId: app._id, entityId: entity._id }, { $unset: { [`data.${field.name}`]: "" } });
  response.status(200).json({ data: { entity: entityView(entity) } });
}));

router.get("/apps/:appId/relationships", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParams, request.params);
  const app = await loadApp(request, appId);
  const relationships = await EntityRelationshipModel.find({ appId: app._id }).sort({ name: 1 }).lean();
  response.status(200).json({ data: { relationships: relationships.map((item) => relationshipView(item as EntityRelationshipShape & { _id: Types.ObjectId })) } });
}));

router.post("/apps/:appId/relationships", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParams, request.params);
  const app = await loadApp(request, appId, true);
  const input = parseInput(createRelationshipInputSchema, request.body);
  const source = await loadEntity(app._id, input.sourceEntityId);
  await loadEntity(app._id, input.targetEntityId);
  if ((source.fields ?? []).some((field) => field.name.toLowerCase() === input.fieldName.toLowerCase())) throw conflict("That reference field already exists on the source entity.");
  const relationId = new Types.ObjectId();
  const field: EntityFieldDefinition = {
    id: randomUUID(), name: input.fieldName, label: input.name, type: "Relation", required: false,
    unique: input.type === "one-to-one", relationEntityId: input.targetEntityId,
    relationMany: input.type !== "one-to-one", relationshipType: input.type, relationshipId: relationId.toString(),
  };
  const relationship = new EntityRelationshipModel({ _id: relationId, appId: app._id, workspaceId: app.workspaceId, ...input });
  try {
    await relationship.save();
    source.fields = [...(source.fields ?? []), field];
    await source.save();
    await createFieldUniqueIndex(source._id.toString(), field);
  } catch (error) {
    await EntityRelationshipModel.deleteOne({ _id: relationId, appId: app._id });
    source.fields = (source.fields ?? []).filter((item) => item.id !== field.id);
    await source.save();
    if (isDuplicateKey(error)) throw conflict("That relationship or reference field already exists.");
    throw error;
  }
  response.status(201).json({ data: { relationship: relationshipView(relationship), sourceEntity: entityView(source) } });
}));

router.put("/apps/:appId/relationships/:relationshipId", asyncHandler(async (request, response) => {
  const params = parseInput(relationshipParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const input = parseInput(updateRelationshipInputSchema, request.body);
  const relationship = await EntityRelationshipModel.findOne({ _id: new Types.ObjectId(params.relationshipId), appId: app._id });
  if (!relationship) throw notFound("Relationship not found in this app.");
  const oldSource = await loadEntity(app._id, relationship.sourceEntityId.toString());
  const newSource = await loadEntity(app._id, input.sourceEntityId);
  await loadEntity(app._id, input.targetEntityId);
  const changedShape = relationship.sourceEntityId.toString() !== input.sourceEntityId || relationship.targetEntityId.toString() !== input.targetEntityId || relationship.type !== input.type || relationship.fieldName !== input.fieldName;
  if (changedShape) {
    if (await AppRecordModel.exists({ appId: app._id, entityId: oldSource._id, [`data.${relationship.fieldName}`]: { $exists: true } })) throw conflict("This relationship already contains data. Clear its references before changing the entities, type, or field name.");
    if (relationship.type === "many-to-many" && await EntityRelationLinkModel.exists({ appId: app._id, relationshipId: relationship._id })) throw conflict("This relationship already contains linked records. Remove its links before changing its configuration.");
    if (newSource._id.toString() !== oldSource._id.toString() && (newSource.fields ?? []).some((field) => field.name.toLowerCase() === input.fieldName.toLowerCase())) throw conflict("That reference field already exists on the selected source entity.");
    oldSource.fields = (oldSource.fields ?? []).filter((field) => field.relationshipId !== relationship._id.toString());
    newSource.fields = (newSource.fields ?? []).filter((field) => field.relationshipId !== relationship._id.toString());
    const field: EntityFieldDefinition = { id: randomUUID(), name: input.fieldName, label: input.name, type: "Relation", required: false, unique: input.type === "one-to-one", relationEntityId: input.targetEntityId, relationMany: input.type !== "one-to-one", relationshipType: input.type, relationshipId: relationship._id.toString() };
    newSource.fields = [...newSource.fields, field];
    await oldSource.save();
    await newSource.save();
    await dropFieldUniqueIndex(oldSource._id.toString(), relationship.fieldName);
    await createFieldUniqueIndex(newSource._id.toString(), field);
    await EntityRelationLinkModel.deleteMany({ appId: app._id, relationshipId: relationship._id });
  } else {
    const field = (oldSource.fields ?? []).find((item) => item.relationshipId === relationship._id.toString());
    if (field) { field.label = input.name; await oldSource.save(); }
  }
  relationship.name = input.name;
  relationship.sourceEntityId = new Types.ObjectId(input.sourceEntityId);
  relationship.targetEntityId = new Types.ObjectId(input.targetEntityId);
  relationship.type = input.type as RelationshipType;
  relationship.fieldName = input.fieldName;
  if (input.inverseFieldName === undefined) delete relationship.inverseFieldName;
  else relationship.inverseFieldName = input.inverseFieldName;
  await relationship.save();
  response.status(200).json({ data: { relationship: relationshipView(relationship) } });
}));

router.delete("/apps/:appId/relationships/:relationshipId", asyncHandler(async (request, response) => {
  const params = parseInput(relationshipParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const relationship = await EntityRelationshipModel.findOne({ _id: new Types.ObjectId(params.relationshipId), appId: app._id });
  if (!relationship) throw notFound("Relationship not found in this app.");
  const source = await EntityModel.findOne({ _id: relationship.sourceEntityId, appId: app._id });
  if (source) { source.fields = (source.fields ?? []).filter((field) => field.relationshipId !== relationship._id.toString()); await source.save(); }
  await dropFieldUniqueIndex(relationship.sourceEntityId.toString(), relationship.fieldName);
  await EntityRelationLinkModel.deleteMany({ appId: app._id, relationshipId: relationship._id });
  await AppRecordModel.updateMany({ appId: app._id, entityId: relationship.sourceEntityId }, { $unset: { [`data.${relationship.fieldName}`]: "" } });
  await EntityRelationshipModel.deleteOne({ _id: relationship._id, appId: app._id });
  response.status(204).end();
}));

function queryValueForField(field: EntityFieldDefinition, value: string): unknown {
  switch (field.type) {
    case "Number": { const number = Number(value); if (!Number.isFinite(number)) throw badRequest(`Filter for ${field.label} must be a number.`); return number; }
    case "Boolean": if (value !== "true" && value !== "false") throw badRequest(`Filter for ${field.label} must be true or false.`); return value === "true";
    case "Date": if (!Number.isFinite(Date.parse(value))) throw badRequest(`Filter for ${field.label} must be a valid date.`); return new Date(value).toISOString();
    case "Relation": { const id = asObjectId(value); if (!id) throw badRequest(`Filter for ${field.label} must be a record id.`); return id; }
    default: return value;
  }
}

router.get("/apps/:appId/entities/:entityId/records", entityRecordRateLimit, asyncHandler(async (request, response) => {
  const params = parseInput(entityParams, request.params);
  const app = await loadApp(request, params.appId);
  const entity = await loadEntity(app._id, params.entityId);
  const query = parseInput(recordListQuery, request.query);
  const filter: Record<string, unknown> = { appId: app._id, workspaceId: app.workspaceId, entityId: entity._id };
  if (query.filterField && query.filterValue !== undefined) {
    const field = entity.fields.find((item) => item.name === query.filterField);
    if (!field) throw badRequest("The selected filter field does not exist on this entity.");
    filter[`data.${field.name}`] = queryValueForField(field, query.filterValue);
  }
  const searchableFields = entity.fields.filter((field) => ["String", "Email"].includes(field.type));
  if (query.search && searchableFields.length) {
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = searchableFields.map((field) => ({ [`data.${field.name}`]: { $regex: escaped, $options: "i" } }));
  }
  if (query.sortBy && !entity.fields.some((field) => field.name === query.sortBy)) throw badRequest("The selected sort field does not exist on this entity.");
  const sort: Record<string, 1 | -1> = query.sortBy ? { [`data.${query.sortBy}`]: query.sortOrder === "asc" ? 1 : -1, _id: 1 } : { createdAt: query.sortOrder === "asc" ? 1 : -1, _id: query.sortOrder === "asc" ? 1 : -1 };
  const total = await AppRecordModel.countDocuments(filter);
  const records = await AppRecordModel.find(filter).sort(sort).skip((query.page - 1) * query.pageSize).limit(query.pageSize).lean();
  const rows = query.includeRelations === "true" ? await resolveRecordRelations(app._id, entity, records) : records.map((record) => recordView(record));
  response.status(200).json({ data: { records: rows, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) } });
}));

router.post("/apps/:appId/entities/:entityId/records", entityRecordRateLimit, asyncHandler(async (request, response) => {
  const params = parseInput(entityParams, request.params);
  const app = await loadApp(request, params.appId);
  await requireWorkspaceAccess(app.workspaceId, getAuthContext(request), workspaceEditors);
  const entity = await loadEntity(app._id, params.entityId);
  const body = parseInput(recordBodySchema, request.body);
  let ownerEndUserId: Types.ObjectId | null = null;
  if (body.ownerEndUserId) {
    const endUser = await EndUserAccountModel.findOne({ _id: new Types.ObjectId(body.ownerEndUserId), appId: app._id, workspaceId: app.workspaceId }).select("_id").lean();
    if (!endUser) throw badRequest("Choose an end-user account belonging to this app.");
    ownerEndUserId = endUser._id;
  }
  const preparedData = await materializeAutoNumbers(app._id, entity, body.data);
  const { data, manyToMany } = await validateRecordData(app._id, app.workspaceId, entity, preparedData);
  try {
    const record = await AppRecordModel.create({ appId: app._id, workspaceId: app.workspaceId, entityId: entity._id, collectionName: entity.slug, data, createdBy: new Types.ObjectId(getAuthContext(request).userId), ownerEndUserId });
    await setManyToManyLinks(app._id, app.workspaceId, manyToMany, record._id);
    const [, workflowResult] = await Promise.all([
      emitRecordChangeNotifications({
        appId: app._id,
        workspaceId: app.workspaceId,
        entityName: entity.name,
        fields: entity.fields ?? [],
        action: "created",
        recordId: record._id,
        recordData: record.data,
        ownerEndUserId: record.ownerEndUserId ?? null,
      }),
      runEntityWorkflows({ appId: app._id, workspaceId: app.workspaceId, entityId: entity._id, entityName: entity.name, fields: entity.fields ?? [], event: "created", recordId: record._id, record: record.data, ownerEndUserId: record.ownerEndUserId ?? null }),
    ]);
    if (workflowResult.errors.length) console.error("Workflow execution failed:", workflowResult.errors.join("; "));
    response.status(201).json({ data: { record: { ...recordView(record), relations: await resolveRecordRelations(app._id, entity, [record]).then((rows) => rows[0]?.relations ?? {}) } } });
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("A field marked unique already has this value.");
    throw error;
  }
}));

router.get("/apps/:appId/entities/:entityId/records/:recordId", entityRecordRateLimit, asyncHandler(async (request, response) => {
  const params = parseInput(recordParams, request.params);
  const app = await loadApp(request, params.appId);
  const entity = await loadEntity(app._id, params.entityId);
  const record = await AppRecordModel.findOne({ _id: new Types.ObjectId(params.recordId), appId: app._id, workspaceId: app.workspaceId, entityId: entity._id }).lean();
  if (!record) throw notFound("Record not found in this entity.");
  const rows = await resolveRecordRelations(app._id, entity, [record]);
  response.status(200).json({ data: { record: rows[0] } });
}));

router.put("/apps/:appId/entities/:entityId/records/:recordId", entityRecordRateLimit, asyncHandler(async (request, response) => {
  const params = parseInput(recordParams, request.params);
  const app = await loadApp(request, params.appId);
  await requireWorkspaceAccess(app.workspaceId, getAuthContext(request), workspaceEditors);
  const entity = await loadEntity(app._id, params.entityId);
  const recordId = new Types.ObjectId(params.recordId);
  const existing = await AppRecordModel.findOne({ _id: recordId, appId: app._id, workspaceId: app.workspaceId, entityId: entity._id });
  if (!existing) throw notFound("Record not found in this entity.");
  const body = parseInput(recordBodySchema, request.body);
  if (body.ownerEndUserId !== undefined) {
    if (body.ownerEndUserId === null) {
      existing.ownerEndUserId = null;
    } else {
      const endUser = await EndUserAccountModel.findOne({ _id: new Types.ObjectId(body.ownerEndUserId), appId: app._id, workspaceId: app.workspaceId }).select("_id").lean();
      if (!endUser) throw badRequest("Choose an end-user account belonging to this app.");
      existing.ownerEndUserId = endUser._id;
    }
  }
  const preparedData = await materializeAutoNumbers(app._id, entity, body.data, existing.data);
  const { data, manyToMany } = await validateRecordData(app._id, app.workspaceId, entity, preparedData, existing.data, recordId);
  try {
    existing.data = data;
    await existing.save();
    await setManyToManyLinks(app._id, app.workspaceId, manyToMany, recordId);
    const [, workflowResult] = await Promise.all([
      emitRecordChangeNotifications({
        appId: app._id,
        workspaceId: app.workspaceId,
        entityName: entity.name,
        fields: entity.fields ?? [],
        action: "updated",
        recordId,
        recordData: existing.data,
        ownerEndUserId: existing.ownerEndUserId ?? null,
        createdByEndUserId: existing.createdByEndUserId ?? null,
      }),
      runEntityWorkflows({ appId: app._id, workspaceId: app.workspaceId, entityId: entity._id, entityName: entity.name, fields: entity.fields ?? [], event: "updated", recordId, record: existing.data, ownerEndUserId: existing.ownerEndUserId ?? null, createdByEndUserId: existing.createdByEndUserId ?? null }),
    ]);
    if (workflowResult.errors.length) console.error("Workflow execution failed:", workflowResult.errors.join("; "));
    const rows = await resolveRecordRelations(app._id, entity, [existing]);
    response.status(200).json({ data: { record: rows[0] } });
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("A field marked unique already has this value.");
    throw error;
  }
}));

router.delete("/apps/:appId/entities/:entityId/records/:recordId", entityRecordRateLimit, asyncHandler(async (request, response) => {
  const params = parseInput(recordParams, request.params);
  const app = await loadApp(request, params.appId);
  await requireWorkspaceAccess(app.workspaceId, getAuthContext(request), workspaceEditors);
  const entity = await loadEntity(app._id, params.entityId);
  const recordId = new Types.ObjectId(params.recordId);
  const recordToDelete = await AppRecordModel.findOne({ _id: recordId, appId: app._id, workspaceId: app.workspaceId, entityId: entity._id }).lean();
  const result = await AppRecordModel.deleteOne({ _id: recordId, appId: app._id, workspaceId: app.workspaceId, entityId: entity._id });
  if (result.deletedCount === 0) throw notFound("Record not found in this entity.");
  const incomingRelations = await EntityRelationshipModel.find({ appId: app._id, targetEntityId: entity._id, type: { $ne: "many-to-many" } }).lean();
  for (const relationship of incomingRelations) {
    if (relationship.type === "one-to-one") {
      await AppRecordModel.updateMany({ appId: app._id, entityId: relationship.sourceEntityId, [`data.${relationship.fieldName}`]: recordId }, { $unset: { [`data.${relationship.fieldName}`]: "" } });
    } else {
      await AppRecordModel.updateMany({ appId: app._id, entityId: relationship.sourceEntityId, [`data.${relationship.fieldName}`]: recordId }, { $pull: { [`data.${relationship.fieldName}`]: recordId } });
    }
  }
  await EntityRelationLinkModel.deleteMany({ appId: app._id, $or: [{ sourceRecordId: recordId }, { targetRecordId: recordId }] });
  if (recordToDelete) {
    const [, workflowResult] = await Promise.all([
      emitRecordChangeNotifications({
        appId: app._id,
        workspaceId: app.workspaceId,
        entityName: entity.name,
        fields: entity.fields ?? [],
        action: "deleted",
        recordId,
        recordData: recordToDelete.data,
        ownerEndUserId: recordToDelete.ownerEndUserId ?? null,
        createdByEndUserId: recordToDelete.createdByEndUserId ?? null,
      }),
      runEntityWorkflows({ appId: app._id, workspaceId: app.workspaceId, entityId: entity._id, entityName: entity.name, fields: entity.fields ?? [], event: "deleted", recordId, record: recordToDelete.data, ownerEndUserId: recordToDelete.ownerEndUserId ?? null, createdByEndUserId: recordToDelete.createdByEndUserId ?? null }),
    ]);
    if (workflowResult.errors.length) console.error("Workflow execution failed:", workflowResult.errors.join("; "));
  }
  response.status(204).end();
}));

router.get("/apps/:appId/value-helps", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParams, request.params);
  const app = await loadApp(request, appId);
  const valueHelps = await AppValueHelpModel.find({ appId: app._id, workspaceId: app.workspaceId }).sort({ name: 1 }).lean();
  response.status(200).json({ data: { valueHelps: valueHelps.map((item) => valueHelpView(item as AppValueHelpShape & { _id: Types.ObjectId })) } });
}));

router.post("/apps/:appId/value-helps", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParams, request.params);
  const app = await loadApp(request, appId, true);
  const input = parseInput(createValueHelpInputSchema, request.body);
  if (await AppValueHelpModel.exists({ appId: app._id, name: { $regex: `^${input.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } })) {
    throw conflict("A Value Help with that name already exists in this app.");
  }
  let sourceEntityObjectId: Types.ObjectId | null = null;
  if (input.type === "vhQuery") {
    const sourceEntity = await loadEntity(app._id, input.sourceEntityId!);
    sourceEntityObjectId = sourceEntity._id;
    const fields = sourceEntity.fields ?? [];
    if (!fields.some((f) => f.name === input.displayField)) throw badRequest(`“${input.displayField}” is not a field on ${sourceEntity.name}.`);
    if (input.secondaryField && !fields.some((f) => f.name === input.secondaryField)) throw badRequest(`“${input.secondaryField}” is not a field on ${sourceEntity.name}.`);
  }
  const id = new Types.ObjectId();
  const created = await AppValueHelpModel.create({
    _id: id,
    appId: app._id,
    workspaceId: app.workspaceId,
    name: input.name,
    slug: slugifyValueHelp(input.name, id.toString()),
    type: input.type,
    ...(input.description ? { description: input.description } : {}),
    options: input.type === "vhConfig" ? input.options : [],
    sourceEntityId: sourceEntityObjectId,
    displayField: input.type === "vhQuery" ? input.displayField! : null,
    secondaryField: input.type === "vhQuery" ? (input.secondaryField ?? null) : null,
  });
  response.status(201).json({ data: { valueHelp: valueHelpView(created) } });
}));

router.put("/apps/:appId/value-helps/:valueHelpId", asyncHandler(async (request, response) => {
  const params = parseInput(valueHelpParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const existing = await AppValueHelpModel.findOne({ _id: new Types.ObjectId(params.valueHelpId), appId: app._id, workspaceId: app.workspaceId });
  if (!existing) throw notFound("Value Help not found.");
  const input = parseInput(updateValueHelpInputSchema, request.body);
  if (await AppValueHelpModel.exists({ appId: app._id, _id: { $ne: existing._id }, name: { $regex: `^${input.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } })) {
    throw conflict("A Value Help with that name already exists in this app.");
  }

  let sourceEntityObjectId: Types.ObjectId | null = null;
  if (input.type === "vhQuery") {
    const sourceEntity = await loadEntity(app._id, input.sourceEntityId!);
    sourceEntityObjectId = sourceEntity._id;
    const fields = sourceEntity.fields ?? [];
    if (!fields.some((f) => f.name === input.displayField)) throw badRequest(`“${input.displayField}” is not a field on ${sourceEntity.name}.`);
    if (input.secondaryField && !fields.some((f) => f.name === input.secondaryField)) throw badRequest(`“${input.secondaryField}” is not a field on ${sourceEntity.name}.`);
  }

  const appEntities = await EntityModel.find({ appId: app._id }).lean();
  const nextShape = {
    name: input.name,
    type: input.type,
    sourceEntityId: sourceEntityObjectId,
  };
  for (const entity of appEntities) {
    for (const field of entity.fields ?? []) {
      if (field.valueHelpId === existing._id.toString()) {
        assertFieldValueHelpCompatible(field, nextShape);
      }
    }
  }

  existing.name = input.name;
  existing.slug = slugifyValueHelp(input.name, existing._id.toString());
  existing.type = input.type;
  existing.description = input.description;
  existing.options = input.type === "vhConfig" ? input.options : [];
  existing.sourceEntityId = sourceEntityObjectId;
  existing.displayField = input.type === "vhQuery" ? input.displayField! : null;
  existing.secondaryField = input.type === "vhQuery" ? (input.secondaryField ?? null) : null;
  await existing.save();
  response.status(200).json({ data: { valueHelp: valueHelpView(existing) } });
}));

router.delete("/apps/:appId/value-helps/:valueHelpId", asyncHandler(async (request, response) => {
  const params = parseInput(valueHelpParams, request.params);
  const app = await loadApp(request, params.appId, true);
  const deleted = await AppValueHelpModel.findOneAndDelete({ _id: new Types.ObjectId(params.valueHelpId), appId: app._id, workspaceId: app.workspaceId });
  if (!deleted) throw notFound("Value Help not found.");
  const targetId = deleted._id.toString();
  const entities = await EntityModel.find({ appId: app._id });
  for (const entity of entities) {
    const hasRef = (entity.fields ?? []).some((field) => field.valueHelpId === targetId);
    if (!hasRef) continue;
    entity.fields = (entity.fields ?? []).map((field) => {
      if (field.valueHelpId !== targetId) return field;
      const { valueHelpId: _removed, ...rest } = field;
      return rest;
    });
    await entity.save();
  }
  response.status(204).end();
}));

router.get("/apps/:appId/value-helps/:valueHelpId/options", asyncHandler(async (request, response) => {
  const params = parseInput(valueHelpParams, request.params);
  const app = await loadApp(request, params.appId);
  const valueHelp = await AppValueHelpModel.findOne({ _id: new Types.ObjectId(params.valueHelpId), appId: app._id, workspaceId: app.workspaceId }).lean();
  if (!valueHelp) throw notFound("Value Help not found.");
  if (valueHelp.type === "vhConfig") {
    response.status(200).json({
      data: {
        type: "vhConfig",
        options: (valueHelp.options ?? []).map((option) => ({
          value: option.value,
          label: option.label || option.value,
        })),
      },
    });
    return;
  }
  const sourceEntity = valueHelp.sourceEntityId ? await EntityModel.findOne({ _id: valueHelp.sourceEntityId, appId: app._id }).lean() : null;
  if (!sourceEntity) {
    response.status(200).json({ data: { type: "vhQuery", primaryKeyField: null, displayField: valueHelp.displayField ?? null, options: [] } });
    return;
  }
  const primaryKeyField = (sourceEntity.fields ?? []).find((field) => field.primaryKey === true)?.name ?? null;
  const records = await AppRecordModel.find({ appId: app._id, workspaceId: app.workspaceId, entityId: sourceEntity._id })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  response.status(200).json({
    data: {
      type: "vhQuery",
      entityName: sourceEntity.name,
      primaryKeyField,
      displayField: valueHelp.displayField ?? null,
      options: records.map((record) => ({
        value: record._id.toString(),
        label: formatValueHelpQueryLabel(
          record.data as Record<string, unknown>,
          valueHelp.displayField,
          valueHelp.secondaryField,
          primaryKeyField,
          record._id.toString(),
        ),
        ...(primaryKeyField && record.data?.[primaryKeyField] !== undefined
          ? { primaryKeyValue: String(record.data[primaryKeyField]) }
          : {}),
      })),
    },
  });
}));

export const backendRouter = router;
