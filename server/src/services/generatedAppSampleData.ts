import { Types } from "mongoose";
import type { EntityFieldDefinition, RelationshipType } from "@kritix/shared";
import type { AppRecordShape } from "../models/AppRecord.js";
import type { EntityRelationLinkShape } from "../models/EntityRelationLink.js";
import type { EntityAutoNumberCounterShape } from "../models/EntityAutoNumberCounter.js";
import type { EntityShape } from "../models/Entity.js";

export const generatedSampleRecordCount = 5;

type SeedableEntity = Pick<EntityShape, "name" | "slug" | "fields"> & { _id: Types.ObjectId };
type SeedableRelationship = {
  _id: Types.ObjectId;
  sourceEntityId: Types.ObjectId;
  targetEntityId: Types.ObjectId;
  type: RelationshipType;
  fieldName: string;
};

type GeneratedSampleRecord = Omit<Pick<AppRecordShape, "appId" | "workspaceId" | "entityId" | "collectionName" | "data" | "createdBy" | "ownerEndUserId">, "entityId" | "createdBy"> & {
  _id: Types.ObjectId;
  entityId: Types.ObjectId;
  createdBy: Types.ObjectId;
};
type GeneratedSampleLink = Pick<EntityRelationLinkShape, "appId" | "workspaceId" | "relationshipId" | "sourceRecordId" | "targetRecordId">;
type GeneratedCounter = Pick<EntityAutoNumberCounterShape, "appId" | "entityId" | "fieldId" | "value">;

export type GeneratedAppSampleData = {
  records: GeneratedSampleRecord[];
  links: GeneratedSampleLink[];
  counters: GeneratedCounter[];
};

function sampleValue(entity: SeedableEntity, field: EntityFieldDefinition, index: number): unknown {
  const ordinal = index + 1;
  if (field.autoNumber) {
    const value = field.autoNumber.startAt + index;
    return field.type === "Number" ? value : `${field.autoNumber.prefix}${value}${field.autoNumber.suffix}`;
  }
  if (field.primaryKey) {
    switch (field.type) {
      case "Number": return ordinal;
      case "Boolean": throw new Error(`Cannot create five unique sample records for ${entity.name}: Boolean primary keys have only two unique values.`);
      case "Date": return new Date(Date.UTC(2025, 0, ordinal)).toISOString();
      case "Email": return `sample-${ordinal}@example.invalid`;
      case "String": return `${entity.slug}-${ordinal}`;
      default: throw new Error(`Cannot generate a sample primary key for ${entity.name}.${field.name} (${field.type}).`);
    }
  }
  if (field.unique && field.type === "Boolean") {
    throw new Error(`Cannot create five unique sample records for ${entity.name}.${field.name}: Boolean fields have only two unique values.`);
  }
  switch (field.type) {
    case "String": return field.unique ? `sample-${ordinal}` : `${field.label} sample ${ordinal}`;
    case "Email": return `${entity.slug}.${field.name}.${ordinal}@example.invalid`;
    case "Number": return ordinal;
    case "Boolean": return index % 2 === 0;
    case "Date": return new Date(Date.UTC(2025, 0, ordinal)).toISOString();
    case "Object": return { sample: true, ordinal, entity: entity.name };
    case "Array": return [`${field.label} sample ${ordinal}`];
    case "File/Image": return `https://example.invalid/${encodeURIComponent(entity.slug)}/${field.name}-${ordinal}.png`;
    case "Location": return { latitude: 0, longitude: 0, address: `${field.label} sample ${ordinal}` };
    case "Attachment":
    case "Relation":
      throw new Error(`Cannot generate sample values for ${entity.name}.${field.name} (${field.type}) from the generated app plan.`);
  }
}

function relatedIndexes(
  relationship: SeedableRelationship,
  sourceIndex: number,
  sourceEntityId: Types.ObjectId,
  targetEntityId: Types.ObjectId,
): number[] {
  const targetIsSelf = sourceEntityId.equals(targetEntityId);
  if (relationship.type === "one-to-one") {
    return [targetIsSelf ? (sourceIndex + 1) % generatedSampleRecordCount : sourceIndex];
  }
  if (relationship.type === "one-to-many") {
    const first = sourceIndex % generatedSampleRecordCount;
    const second = (sourceIndex + 1) % generatedSampleRecordCount;
    return targetIsSelf
      ? [second, (sourceIndex + 2) % generatedSampleRecordCount]
      : [...new Set([first, second])];
  }
  return Array.from({ length: generatedSampleRecordCount }, (_, index) => index)
    .filter((targetIndex) => !targetIsSelf || targetIndex !== sourceIndex);
}

export function buildGeneratedAppSampleData(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  createdBy: Types.ObjectId,
  entities: SeedableEntity[],
  relationships: SeedableRelationship[],
): GeneratedAppSampleData {
  const entitiesById = new Map(entities.map((entity) => [entity._id.toString(), entity]));
  const recordIdsByEntity = new Map(entities.map((entity) => [
    entity._id.toString(),
    Array.from({ length: generatedSampleRecordCount }, () => new Types.ObjectId()),
  ]));
  const records: GeneratedSampleRecord[] = [];
  const countersByField = new Map<string, GeneratedCounter>();

  for (const entity of entities) {
    const recordIds = recordIdsByEntity.get(entity._id.toString())!;
    for (let index = 0; index < generatedSampleRecordCount; index += 1) {
      const data: Record<string, unknown> = {};
      for (const field of entity.fields) {
        if (field.type === "Relation") continue;
        if (field.autoNumber) {
          const key = `${entity._id.toString()}:${field.id}`;
          countersByField.set(key, {
            appId,
            entityId: entity._id,
            fieldId: field.id,
            value: field.autoNumber.startAt + generatedSampleRecordCount - 1,
          });
        }
        data[field.name] = field.defaultValue !== undefined && !field.primaryKey && !field.autoNumber && !field.unique
          ? field.defaultValue
          : sampleValue(entity, field, index);
      }
      records.push({
        _id: recordIds[index]!,
        appId,
        workspaceId,
        entityId: entity._id,
        collectionName: entity.slug,
        data,
        createdBy,
      });
    }
  }

  const links: GeneratedSampleLink[] = [];
  for (const relationship of relationships) {
    const sourceEntity = entitiesById.get(relationship.sourceEntityId.toString());
    const targetEntity = entitiesById.get(relationship.targetEntityId.toString());
    const sourceRecordIds = recordIdsByEntity.get(relationship.sourceEntityId.toString());
    const targetRecordIds = recordIdsByEntity.get(relationship.targetEntityId.toString());
    const relationField = sourceEntity?.fields.find((field) => field.relationshipId === relationship._id.toString());
    if (!sourceEntity || !targetEntity || !sourceRecordIds || !targetRecordIds || !relationField) {
      throw new Error(`Cannot seed generated relationship "${relationship.fieldName}": its entity or Relation field is missing.`);
    }

    for (let sourceIndex = 0; sourceIndex < generatedSampleRecordCount; sourceIndex += 1) {
      const targetIndexes = relatedIndexes(relationship, sourceIndex, sourceEntity._id, targetEntity._id);
      if (relationship.type === "many-to-many") {
        for (const targetIndex of targetIndexes) {
          links.push({
            appId,
            workspaceId,
            relationshipId: relationship._id,
            sourceRecordId: sourceRecordIds[sourceIndex]!,
            targetRecordId: targetRecordIds[targetIndex]!,
          });
        }
      } else {
        const record = records.find((item) => item._id.equals(sourceRecordIds[sourceIndex]!));
        if (!record) throw new Error(`Cannot seed generated relationship "${relationship.fieldName}": source record is missing.`);
        record.data[relationship.fieldName] = relationField.relationMany
          ? targetIndexes.map((targetIndex) => targetRecordIds[targetIndex]!)
          : targetRecordIds[targetIndexes[0]!]!;
      }
    }
  }

  return { records, links, counters: [...countersByField.values()] };
}

export async function persistGeneratedAppSampleData(
  data: GeneratedAppSampleData,
  models: {
    records: { insertMany: (records: GeneratedSampleRecord[], options: { ordered: true }) => Promise<unknown> };
    links: { insertMany: (links: GeneratedSampleLink[], options: { ordered: true }) => Promise<unknown> };
    counters: {
      updateOne: (
        filter: Pick<EntityAutoNumberCounterShape, "appId" | "entityId" | "fieldId">,
        update: { $set: Pick<EntityAutoNumberCounterShape, "value"> },
        options: { upsert: true },
      ) => Promise<unknown>;
    };
  },
): Promise<void> {
  if (data.records.length > 0) await models.records.insertMany(data.records, { ordered: true });
  if (data.links.length > 0) await models.links.insertMany(data.links, { ordered: true });
  for (const counter of data.counters) {
    await models.counters.updateOne(
      { appId: counter.appId, entityId: counter.entityId, fieldId: counter.fieldId },
      { $set: { value: counter.value } },
      { upsert: true },
    );
  }
}
