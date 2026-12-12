import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import type { EntityFieldDefinition } from "@kritix/shared";
import { buildRecordOwnershipConstraint, candidateOwnershipEmailFields } from "./runtimeDataOwnership.js";

const employeeFields: EntityFieldDefinition[] = [
  { id: "11111111-1111-4111-8111-111111111111", name: "name", label: "Name", type: "String", required: true, unique: false },
  { id: "22222222-2222-4222-8222-222222222222", name: "email", label: "Work Email", type: "Email", required: true, unique: true },
  { id: "33333333-3333-4333-8333-333333333333", name: "department", label: "Department", type: "String", required: false, unique: false },
];

const leaveRequestFields: EntityFieldDefinition[] = [
  { id: "44444444-4444-4444-8444-444444444444", name: "reason", label: "Reason", type: "String", required: true, unique: false },
  { id: "55555555-5555-4555-8555-555555555555", name: "days", label: "Days", type: "Number", required: true, unique: false },
];

test("auto ownership constraint matches ownerEndUserId, createdByEndUserId, and Email fields", () => {
  const accountId = new Types.ObjectId();
  const constraint = buildRecordOwnershipConstraint({ _id: accountId, email: "Alice@Company.com" }, employeeFields);
  assert.ok(Array.isArray(constraint.$or));
  assert.deepEqual(constraint.$or[0], { ownerEndUserId: accountId });
  assert.deepEqual(constraint.$or[1], { createdByEndUserId: accountId });
  assert.deepEqual(constraint.$or[2], { "data.email": "alice@company.com" });
});

test("auto ownership constraint works for entities without an Email field via creator and owner IDs", () => {
  const accountId = new Types.ObjectId();
  const fields = candidateOwnershipEmailFields(leaveRequestFields);
  assert.equal(fields.length, 0);
  const constraint = buildRecordOwnershipConstraint({ _id: accountId, email: "bob@company.com" }, leaveRequestFields);
  assert.deepEqual(constraint, {
    $or: [{ ownerEndUserId: accountId }, { createdByEndUserId: accountId }],
  });
});

test("explicit ownerField restricts matching to that field (or unassigned ownerEndUserId) to prevent spoofing", () => {
  const accountId = new Types.ObjectId();
  const constraint = buildRecordOwnershipConstraint({ _id: accountId, email: "bob@company.com" }, employeeFields, "email");
  assert.ok(Array.isArray(constraint.$or));
  assert.deepEqual(constraint.$or[0], { "data.email": "bob@company.com" });
  assert.deepEqual(constraint.$or[1], {
    ownerEndUserId: accountId,
    $or: [
      { "data.email": { $exists: false } },
      { "data.email": null },
      { "data.email": "" },
    ],
  });
});

test("null account produces unsatisfiable constraint", () => {
  const constraint = buildRecordOwnershipConstraint(null, employeeFields);
  assert.deepEqual(constraint, { _id: { $exists: false } });
});
