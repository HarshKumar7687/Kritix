import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import { maskRuntimeRecordData, runtimeRecordView, type RuntimeEntityRecord } from "./runtimeRecordView.js";

test("maskRuntimeRecordData preserves Mongoose document _id and timestamps via toObject()", () => {
  const id = new Types.ObjectId();
  const now = new Date();
  const rawDoc = {
    _id: id,
    appId: new Types.ObjectId(),
    workspaceId: new Types.ObjectId(),
    entityId: new Types.ObjectId(),
    collectionName: "employees",
    data: { name: "Ada", secretNotes: "Hidden" },
    createdBy: null,
    createdAt: now,
    updatedAt: now,
  };

  // Mimic a Mongoose HydratedDocument where _id/createdAt/updatedAt live on the prototype as non-enumerable getters.
  const proto = {
    get _id() { return rawDoc._id; },
    get data() { return rawDoc.data; },
    get createdAt() { return rawDoc.createdAt; },
    get updatedAt() { return rawDoc.updatedAt; },
    toObject() { return { ...rawDoc }; },
  };
  const hydrated = Object.create(proto) as RuntimeEntityRecord;

  const masked = maskRuntimeRecordData(hydrated, {
    canRead: true,
    readFields: new Set(["name"]),
  });
  const view = runtimeRecordView(masked);

  assert.equal(view.id, id.toString());
  assert.deepEqual(view.data, { name: "Ada" });
  assert.equal(view.createdAt, now);
  assert.equal(view.updatedAt, now);
});
