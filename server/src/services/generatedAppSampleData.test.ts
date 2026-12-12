import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import { entityAttachmentListSchema, entityFileImageValueSchema, entityLocationSchema, type EntityFieldDefinition } from "@kritix/shared";
import type { EntityShape } from "../models/Entity.js";
import { buildGeneratedAppSampleData, generatedSampleRecordCount, persistGeneratedAppSampleData } from "./generatedAppSampleData.js";

function field(name: string, type: EntityFieldDefinition["type"], options: Partial<EntityFieldDefinition> = {}): EntityFieldDefinition {
  return {
    id: new Types.ObjectId().toString(),
    name,
    label: name.replace(/[A-Z]/g, (letter) => ` ${letter}`).trim(),
    type,
    required: true,
    unique: false,
    ...options,
  };
}

function entity(name: string, fields: EntityFieldDefinition[]) {
  return {
    _id: new Types.ObjectId(),
    name,
    slug: name.toLowerCase(),
    fields,
  } satisfies Pick<EntityShape, "name" | "slug" | "fields"> & { _id: Types.ObjectId };
}

test("builds five typed synthetic records for every entity with connected relations", () => {
  const appId = new Types.ObjectId();
  const workspaceId = new Types.ObjectId();
  const creatorId = new Types.ObjectId();
  const hero = entity("Hero", [
    field("heroId", "String", { primaryKey: true, unique: true }),
    field("code", "String", { unique: true, autoNumber: { prefix: "H-", suffix: "", startAt: 10 } }),
    field("email", "Email", { unique: true }),
    field("level", "Number"),
    field("active", "Boolean"),
    field("joined", "Date"),
    field("profile", "Object"),
    field("tags", "Array"),
    field("avatar", "File/Image"),
    field("base", "Location"),
  ]);
  const ability = entity("Ability", [
    field("abilityId", "Number", { primaryKey: true, unique: true }),
    field("name", "String", { unique: true }),
  ]);
  const team = entity("Team", [
    field("teamId", "String", { primaryKey: true, unique: true }),
    field("name", "String"),
    field("defaultUniqueName", "String", { unique: true, defaultValue: "shared-default" }),
  ]);
  const manyToManyId = new Types.ObjectId();
  const oneToManyId = new Types.ObjectId();
  const selfRelationId = new Types.ObjectId();
  const oneToOneId = new Types.ObjectId();
  hero.fields.push(
    field("abilities", "Relation", { relationEntityId: ability._id.toString(), relationMany: true, relationshipType: "many-to-many", relationshipId: manyToManyId.toString() }),
    field("teams", "Relation", { relationEntityId: team._id.toString(), relationMany: true, relationshipType: "one-to-many", relationshipId: oneToManyId.toString() }),
    field("reports", "Relation", { relationEntityId: hero._id.toString(), relationMany: true, relationshipType: "one-to-many", relationshipId: selfRelationId.toString() }),
  );
  team.fields.push(field("lead", "Relation", { relationEntityId: hero._id.toString(), relationMany: false, relationshipType: "one-to-one", relationshipId: oneToOneId.toString() }));

  const sampleData = buildGeneratedAppSampleData(appId, workspaceId, creatorId, [hero, ability, team], [
    { _id: manyToManyId, sourceEntityId: hero._id, targetEntityId: ability._id, type: "many-to-many", fieldName: "abilities" },
    { _id: oneToManyId, sourceEntityId: hero._id, targetEntityId: team._id, type: "one-to-many", fieldName: "teams" },
    { _id: selfRelationId, sourceEntityId: hero._id, targetEntityId: hero._id, type: "one-to-many", fieldName: "reports" },
    { _id: oneToOneId, sourceEntityId: team._id, targetEntityId: hero._id, type: "one-to-one", fieldName: "lead" },
  ]);

  assert.equal(sampleData.records.length, 3 * generatedSampleRecordCount);
  for (const entityItem of [hero, ability, team]) {
    const records = sampleData.records.filter((record) => record.entityId.equals(entityItem._id));
    assert.equal(records.length, generatedSampleRecordCount);
    assert.equal(new Set(records.map((record) => String(record.data[entityItem.fields[0]!.name]))).size, generatedSampleRecordCount);
    assert.ok(records.every((record) => record.createdBy.equals(creatorId)));
  }

  const heroRecords = sampleData.records.filter((record) => record.entityId.equals(hero._id));
  assert.equal(new Set(heroRecords.map((record) => record.data.email)).size, generatedSampleRecordCount);
  assert.equal(new Set(sampleData.records.filter((record) => record.entityId.equals(team._id)).map((record) => record.data.defaultUniqueName)).size, generatedSampleRecordCount);
  assert.deepEqual(heroRecords.map((record) => record.data.code), ["H-10", "H-11", "H-12", "H-13", "H-14"]);
  assert.ok(heroRecords.every((record) => typeof record.data.level === "number" && typeof record.data.active === "boolean"));
  assert.ok(heroRecords.every((record) => typeof record.data.joined === "string" && Array.isArray(record.data.tags)));
  assert.ok(heroRecords.every((record) => typeof record.data.profile === "object" && record.data.profile !== null));
  assert.ok(heroRecords.every((record) => record.data.avatar === "" && entityFileImageValueSchema.safeParse(record.data.avatar).success));
  assert.ok(heroRecords.every((record) => entityLocationSchema.safeParse(record.data.base).success));
  assert.ok(sampleData.counters.some((counter) => counter.entityId.equals(hero._id) && counter.fieldId === hero.fields.find((item) => item.name === "code")!.id && counter.value === 14));

  const abilityIds = new Set(sampleData.records.filter((record) => record.entityId.equals(ability._id)).map((record) => record._id.toString()));
  const heroIds = new Set(heroRecords.map((record) => record._id.toString()));
  const teamIds = new Set(sampleData.records.filter((record) => record.entityId.equals(team._id)).map((record) => record._id.toString()));
  assert.equal(sampleData.links.length, generatedSampleRecordCount * generatedSampleRecordCount);
  assert.ok(sampleData.links.every((link) => heroIds.has(link.sourceRecordId.toString()) && abilityIds.has(link.targetRecordId.toString())));
  assert.ok(heroRecords.every((record) => Array.isArray(record.data.teams) && (record.data.teams as Types.ObjectId[]).every((id) => teamIds.has(id.toString()))));
  assert.ok(heroRecords.every((record) => (record.data.reports as Types.ObjectId[]).length === 2 && !(record.data.reports as Types.ObjectId[]).some((id) => id.equals(record._id))));
  assert.ok(sampleData.records.filter((record) => record.entityId.equals(team._id)).every((record) => heroIds.has(String(record.data.lead))));
});

test("keeps self one-to-one sample references distinct and unique", () => {
  const recordEntity = entity("Person", [field("personId", "String", { primaryKey: true, unique: true })]);
  const relationId = new Types.ObjectId();
  recordEntity.fields.push(field("partner", "Relation", {
    relationEntityId: recordEntity._id.toString(),
    relationMany: false,
    relationshipType: "one-to-one",
    relationshipId: relationId.toString(),
    unique: true,
  }));
  const sampleData = buildGeneratedAppSampleData(
    new Types.ObjectId(),
    new Types.ObjectId(),
    new Types.ObjectId(),
    [recordEntity],
    [{ _id: relationId, sourceEntityId: recordEntity._id, targetEntityId: recordEntity._id, type: "one-to-one", fieldName: "partner" }],
  );
  const recordIds = new Set(sampleData.records.map((record) => record._id.toString()));
  const partnerIds = sampleData.records.map((record) => String(record.data.partner));
  assert.equal(new Set(partnerIds).size, generatedSampleRecordCount);
  assert.ok(partnerIds.every((id, index) => id !== sampleData.records[index]!._id.toString() && recordIds.has(id)));
});

test("rejects impossible five-row unique boolean fields instead of creating partial sample data", () => {
  const dataEntity = entity("Flag", [
    field("flagId", "String", { primaryKey: true, unique: true }),
    field("enabled", "Boolean", { unique: true }),
  ]);
  assert.throws(
    () => buildGeneratedAppSampleData(new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId(), [dataEntity], []),
    /Cannot create five unique sample records.*Boolean fields have only two unique values/,
  );
});

test("persists records, relationship links, and auto-number counters in order and surfaces failures", async () => {
  const appId = new Types.ObjectId();
  const workspaceId = new Types.ObjectId();
  const creatorId = new Types.ObjectId();
  const hero = entity("Hero", [field("heroId", "String", { primaryKey: true, unique: true })]);
  const ability = entity("Ability", [field("abilityId", "String", { primaryKey: true, unique: true })]);
  const relationId = new Types.ObjectId();
  hero.fields.push(field("abilities", "Relation", { relationEntityId: ability._id.toString(), relationMany: true, relationshipType: "many-to-many", relationshipId: relationId.toString() }));
  const sampleData = buildGeneratedAppSampleData(appId, workspaceId, creatorId, [hero, ability], [
    { _id: relationId, sourceEntityId: hero._id, targetEntityId: ability._id, type: "many-to-many", fieldName: "abilities" },
  ]);
  const calls: string[] = [];
  await persistGeneratedAppSampleData(sampleData, {
    records: { insertMany: async (records, options) => { calls.push(`records:${records.length}:${options.ordered}`); } },
    links: { insertMany: async (links, options) => { calls.push(`links:${links.length}:${options.ordered}`); } },
    counters: { updateOne: async () => { calls.push("counters"); } },
  });
  assert.deepEqual(calls, ["records:10:true", "links:25:true"]);

  await assert.rejects(persistGeneratedAppSampleData(sampleData, {
    records: { insertMany: async () => { throw new Error("record write failed"); } },
    links: { insertMany: async () => { calls.push("should-not-write-links"); } },
    counters: { updateOne: async () => { calls.push("should-not-write-counters"); } },
  }), /record write failed/);
  assert.equal(calls.includes("should-not-write-links"), false);
});
