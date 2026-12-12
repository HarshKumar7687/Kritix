import { Types } from "mongoose";
import { entityAttachmentListSchema, entityFileImageValueSchema, entityLocationSchema, jsonObjectSchema, type EntityFieldDefinition, type JsonValue } from "@kritix/shared";
import { AppRecordModel } from "../models/AppRecord.js";
import { EntityAutoNumberCounterModel } from "../models/EntityAutoNumberCounter.js";
import { EntityModel, type EntityShape } from "../models/Entity.js";
import { EntityRelationLinkModel } from "../models/EntityRelationLink.js";
import { relationLinkDocuments } from "./entityRelationshipSides.js";
import { EntityRelationshipModel } from "../models/EntityRelationship.js";
import { badRequest, conflict, notFound } from "../http/errors.js";
import { parseInput } from "../http/validation.js";
import { assertRecordValueHelps } from "./valueHelpService.js";

type RuntimeEntity = EntityShape & { _id: Types.ObjectId };
type RuntimeRecordData = Record<string, unknown>;
type PreparedData = { data: RuntimeRecordData; manyToMany: Map<string, Types.ObjectId[]> };

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string" && value.trim() === "" || Array.isArray(value) && value.length === 0;
}

function parseObjectId(value: unknown): Types.ObjectId | null {
  if (value instanceof Types.ObjectId) return value;
  return typeof value === "string" && /^[a-f\d]{24}$/i.test(value) ? new Types.ObjectId(value) : null;
}

function parseJsonText(value: unknown, label: string): unknown {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value) as unknown; }
  catch { throw badRequest(`${label} must contain valid JSON.`); }
}

async function allocateAutoNumber(appId: Types.ObjectId, entity: RuntimeEntity, field: EntityFieldDefinition): Promise<string | number> {
  const config = field.autoNumber;
  if (!config || (field.type !== "String" && field.type !== "Number")) throw badRequest(`${field.label} has invalid auto number settings.`);
  const filter = { appId, entityId: entity._id, fieldId: field.id };
  try {
    await EntityAutoNumberCounterModel.updateOne(filter, { $setOnInsert: { ...filter, value: config.startAt - 1 } }, { upsert: true });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
  const counter = await EntityAutoNumberCounterModel.findOneAndUpdate(filter, { $inc: { value: 1 } }, { new: true }).lean();
  if (!counter || !Number.isSafeInteger(counter.value)) throw conflict(`The auto number sequence for ${field.label} has reached its limit.`);
  return field.type === "Number" ? counter.value : `${config.prefix}${counter.value}${config.suffix}`;
}

export async function prepareRecordData(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  entity: RuntimeEntity,
  inputData: unknown,
  existing?: RuntimeRecordData,
  excludedRecordId?: Types.ObjectId,
): Promise<PreparedData> {
  const incoming = parseInput(jsonObjectSchema, inputData) as Record<string, JsonValue>;
  const fields = entity.fields ?? [];
  const fieldNames = new Set(fields.map((field) => field.name));
  for (const key of Object.keys(incoming)) if (!fieldNames.has(key)) throw badRequest(`“${key}” is not a field on ${entity.name}.`);

  const values: RuntimeRecordData = { ...(existing ?? {}), ...incoming };
  const normalized: RuntimeRecordData = {};
  const manyToMany = new Map<string, Types.ObjectId[]>();
  for (const field of fields) {
    let value = values[field.name];
    if (field.autoNumber) {
      if (existing && Object.hasOwn(existing, field.name)) value = existing[field.name];
      else {
        let generated: string | number;
        let attempts = 0;
        do {
          generated = await allocateAutoNumber(appId, entity, field);
          attempts += 1;
          if (attempts > 10_000) throw conflict(`Could not find an unused auto number for ${field.label}.`);
        } while (await AppRecordModel.exists({ appId, entityId: entity._id, [`data.${field.name}`]: generated }));
        value = generated;
      }
    } else if (value === undefined && existing === undefined && field.defaultValue !== undefined) {
      value = field.defaultValue;
    }

    if (isEmpty(value)) {
      if (field.required) throw badRequest(`${field.label} is required.`);
      if (field.type === "File/Image" && Object.hasOwn(incoming, field.name)) normalized[field.name] = "";
      if (field.type === "Attachment" && Array.isArray(value) && Object.hasOwn(incoming, field.name)) normalized[field.name] = [];
      if (field.type === "Relation" && field.relationshipType === "many-to-many" && field.relationshipId && Object.hasOwn(incoming, field.name)) manyToMany.set(field.relationshipId, []);
      continue;
    }

    switch (field.type) {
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
        const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
        if (!Number.isFinite(number)) throw badRequest(`${field.label} must be a finite number.`);
        if (field.validation?.min !== undefined && number < field.validation.min) throw badRequest(`${field.label} must be at least ${field.validation.min}.`);
        if (field.validation?.max !== undefined && number > field.validation.max) throw badRequest(`${field.label} must be at most ${field.validation.max}.`);
        normalized[field.name] = number;
        break;
      }
      case "Boolean": {
        const booleanValue = value === true || value === "true" || value === "on" || value === "1" || value === "yes"
          ? true
          : value === false || value === "false" || value === "off" || value === "0" || value === "no" ? false : undefined;
        if (booleanValue === undefined) throw badRequest(`${field.label} must be true or false.`);
        normalized[field.name] = booleanValue;
        break;
      }
      case "Date": {
        if ((typeof value !== "string" && typeof value !== "number") || !Number.isFinite(Date.parse(String(value)))) throw badRequest(`${field.label} must be a valid date.`);
        normalized[field.name] = new Date(String(value)).toISOString();
        break;
      }
      case "Object": {
        const parsed = parseJsonText(value, field.label);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw badRequest(`${field.label} must be an object.`);
        normalized[field.name] = parsed;
        break;
      }
      case "Array": {
        const parsed = parseJsonText(value, field.label);
        if (!Array.isArray(parsed)) throw badRequest(`${field.label} must be an array.`);
        normalized[field.name] = parsed;
        break;
      }
      case "Relation": {
        if (!field.relationEntityId) throw badRequest(`${field.label} has no target entity configured.`);
        const rawIds = field.relationMany ? (Array.isArray(value) ? value : [value]) : [value];
        const ids = rawIds.map(parseObjectId);
        if (ids.some((id) => id === null)) throw badRequest(`${field.label} contains an invalid record id.`);
        const safeIds = ids as Types.ObjectId[];
        const relatedCount = safeIds.length ? await AppRecordModel.countDocuments({ appId, workspaceId, entityId: new Types.ObjectId(field.relationEntityId), _id: { $in: safeIds } }) : 0;
        if (relatedCount !== safeIds.length) throw badRequest(`${field.label} can only reference records from its target entity in this app.`);
        if (field.relationshipType === "many-to-many" && field.relationshipId) {
          manyToMany.set(field.relationshipId, safeIds);
        } else {
          normalized[field.name] = field.relationMany ? safeIds : safeIds[0]!;
        }
        break;
      }
    }

    const normalizedValue = normalized[field.name];
    if (field.unique && normalizedValue !== undefined && !(field.type === "Relation" && field.relationMany)) {
      const query = {
        appId,
        entityId: entity._id,
        [`data.${field.name}`]: normalizedValue,
        ...(excludedRecordId ? { _id: { $ne: excludedRecordId } } : {}),
      };
      if (await AppRecordModel.exists(query)) throw conflict(`${field.label} must be unique; another record already uses this value.`);
    }
  }
  await assertRecordValueHelps(appId, fields, normalized);
  return { data: normalized, manyToMany };
}

async function saveManyToManyValues(appId: Types.ObjectId, workspaceId: Types.ObjectId, values: Map<string, Types.ObjectId[]>, sourceRecordId: Types.ObjectId): Promise<void> {
  for (const [relationshipId, targetRecordIds] of values) {
    const relationObjectId = new Types.ObjectId(relationshipId);
    await EntityRelationLinkModel.deleteMany({ appId, relationshipId: relationObjectId, sourceRecordId });
    if (targetRecordIds.length) {
      await EntityRelationLinkModel.insertMany(relationLinkDocuments(appId, workspaceId, relationObjectId, sourceRecordId, targetRecordIds), { ordered: true });
    }
  }
}

export async function createRuntimeEntityRecord(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  entity: RuntimeEntity,
  data: unknown,
  ownership?: { createdByEndUserId?: Types.ObjectId | null; ownerEndUserId?: Types.ObjectId | null },
) {
  const prepared = await prepareRecordData(appId, workspaceId, entity, data);
  try {
    const record = await AppRecordModel.create({
      appId,
      workspaceId,
      entityId: entity._id,
      collectionName: entity.slug,
      data: prepared.data,
      createdBy: null,
      createdByEndUserId: ownership?.createdByEndUserId ?? null,
      ownerEndUserId: ownership?.ownerEndUserId ?? ownership?.createdByEndUserId ?? null,
    });
    try {
      await saveManyToManyValues(appId, workspaceId, prepared.manyToMany, record._id);
    } catch (error) {
      await AppRecordModel.deleteOne({ _id: record._id, appId, workspaceId }).catch(() => undefined);
      throw error;
    }
    return record;
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("A field marked unique already has this value.");
    throw error;
  }
}

export async function updateRuntimeEntityRecord(appId: Types.ObjectId, workspaceId: Types.ObjectId, entity: RuntimeEntity, recordId: string, data: unknown) {
  const id = new Types.ObjectId(recordId);
  const record = await AppRecordModel.findOne({ _id: id, appId, workspaceId, entityId: entity._id });
  if (!record) throw notFound("Record not found in this entity.");
  const prepared = await prepareRecordData(appId, workspaceId, entity, data, record.data, id);
  try {
    record.data = prepared.data;
    await record.save();
    await saveManyToManyValues(appId, workspaceId, prepared.manyToMany, id);
    return record;
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict("A field marked unique already has this value.");
    throw error;
  }
}

export async function deleteRuntimeEntityRecord(appId: Types.ObjectId, workspaceId: Types.ObjectId, entity: RuntimeEntity, recordId: string): Promise<void> {
  const id = new Types.ObjectId(recordId);
  const result = await AppRecordModel.deleteOne({ _id: id, appId, workspaceId, entityId: entity._id });
  if (result.deletedCount === 0) throw notFound("Record not found in this entity.");
  const incomingRelations = await EntityRelationshipModel.find({ appId, targetEntityId: entity._id, type: { $ne: "many-to-many" } }).lean();
  for (const relationship of incomingRelations) {
    const sourceEntity = await EntityModel.findOne({ _id: relationship.sourceEntityId, appId, workspaceId });
    if (!sourceEntity) continue;
    if (relationship.type === "one-to-one") {
      await AppRecordModel.updateMany({ appId, workspaceId, entityId: relationship.sourceEntityId, [`data.${relationship.fieldName}`]: id }, { $unset: { [`data.${relationship.fieldName}`]: "" } });
    } else {
      await AppRecordModel.updateMany({ appId, workspaceId, entityId: relationship.sourceEntityId, [`data.${relationship.fieldName}`]: id }, { $pull: { [`data.${relationship.fieldName}`]: id } });
    }
  }
  await EntityRelationLinkModel.deleteMany({ appId, workspaceId, $or: [{ sourceRecordId: id }, { targetRecordId: id }] });
}
