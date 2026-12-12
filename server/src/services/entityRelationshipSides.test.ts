import assert from "node:assert/strict";
import test from "node:test";
import { Types, type QueryFilter } from "mongoose";
import { createRelationshipInputSchema } from "@kritix/shared";
import { relationLinkDocuments, relationshipSidesForEntity } from "./entityRelationshipSides.js";
import { prepareRecordData } from "./runtimeEntityRecords.js";
import { AppRecordModel, type AppRecordShape } from "../models/AppRecord.js";
import type { EntityShape } from "../models/Entity.js";

test("self one-to-many relationships expose both source and inverse query sides", () => {
  const entityId = new Types.ObjectId();
  const sides = relationshipSidesForEntity({
    sourceEntityId: entityId,
    targetEntityId: entityId,
    fieldName: "reports",
    inverseFieldName: "manager",
  }, entityId);

  assert.deepEqual(sides, [
    { sourceSide: true, fieldName: "reports", relatedEntityId: entityId },
    { sourceSide: false, fieldName: "manager", relatedEntityId: entityId },
  ]);
});

test("self many-to-many relationships keep distinct directional field keys", () => {
  const entityId = new Types.ObjectId();
  const sides = relationshipSidesForEntity({
    sourceEntityId: entityId,
    targetEntityId: entityId,
    fieldName: "peers",
    inverseFieldName: "peerOf",
  }, entityId);

  assert.deepEqual(sides.map(({ sourceSide, fieldName }) => ({ sourceSide, fieldName })), [
    { sourceSide: true, fieldName: "peers" },
    { sourceSide: false, fieldName: "peerOf" },
  ]);
});

test("self relationships are accepted only with distinct source and inverse field keys", () => {
  const entityId = new Types.ObjectId().toString();
  const valid = {
    name: "Management",
    sourceEntityId: entityId,
    targetEntityId: entityId,
    type: "one-to-many",
    fieldName: "reports",
    inverseFieldName: "manager",
  };

  assert.equal(createRelationshipInputSchema.safeParse(valid).success, true);
  assert.equal(createRelationshipInputSchema.safeParse({ ...valid, inverseFieldName: "REPORTS" }).success, false);
  assert.equal(createRelationshipInputSchema.safeParse({ ...valid, type: "hierarchical" }).success, false);
});

test("self one-to-many record persistence validates and stores same-entity references", async (context) => {
  const appId = new Types.ObjectId();
  const workspaceId = new Types.ObjectId();
  const entityId = new Types.ObjectId();
  const targetRecordId = new Types.ObjectId();
  const relationshipId = new Types.ObjectId();
  context.mock.method(AppRecordModel, "countDocuments", async (filter: QueryFilter<AppRecordShape>) => {
    assert.equal(String(filter.entityId), entityId.toString());
    assert.equal(String(filter.appId), appId.toString());
    return 1;
  });

  const entity = {
    _id: entityId,
    fields: [{
      id: "c98737c4-f899-42e5-b443-57e081b0f917",
      name: "reports",
      label: "Reports",
      type: "Relation",
      required: false,
      unique: false,
      relationEntityId: entityId.toString(),
      relationMany: true,
      relationshipType: "one-to-many",
      relationshipId: relationshipId.toString(),
    }],
  } as EntityShape & { _id: Types.ObjectId };

  const result = await prepareRecordData(appId, workspaceId, entity, { reports: [targetRecordId.toString()] });
  assert.deepEqual(result.data.reports, [targetRecordId]);
  assert.equal(result.manyToMany.size, 0);
});

test("self many-to-many record persistence retains junction identity and rejects non-target records", async (context) => {
  const appId = new Types.ObjectId();
  const workspaceId = new Types.ObjectId();
  const entityId = new Types.ObjectId();
  const relationshipId = new Types.ObjectId();
  const sourceRecordId = new Types.ObjectId();
  const targetRecordId = new Types.ObjectId();
  let validTarget = true;
  context.mock.method(AppRecordModel, "countDocuments", async () => validTarget ? 1 : 0);

  const entity = {
    _id: entityId,
    fields: [{
      id: "c98737c4-f899-42e5-b443-57e081b0f917",
      name: "peers",
      label: "Peers",
      type: "Relation",
      required: false,
      unique: false,
      relationEntityId: entityId.toString(),
      relationMany: true,
      relationshipType: "many-to-many",
      relationshipId: relationshipId.toString(),
    }],
  } as EntityShape & { _id: Types.ObjectId };

  const result = await prepareRecordData(appId, workspaceId, entity, { peers: [targetRecordId.toString()] });
  assert.equal(result.data.peers, undefined);
  assert.deepEqual(result.manyToMany.get(relationshipId.toString()), [targetRecordId]);
  assert.deepEqual(relationLinkDocuments(appId, workspaceId, relationshipId, sourceRecordId, [targetRecordId]), [
    { appId, workspaceId, relationshipId, sourceRecordId, targetRecordId },
  ]);

  validTarget = false;
  await assert.rejects(
    prepareRecordData(appId, workspaceId, entity, { peers: [targetRecordId.toString()] }),
    /can only reference records from its target entity/,
  );
});
