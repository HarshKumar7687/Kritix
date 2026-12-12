import assert from "node:assert/strict";
import test from "node:test";
import { formatNotificationText } from "./workflowEngine.js";

test("formatNotificationText replaces placeholders using actor details", () => {
  const rendered = formatNotificationText(
    "{{actor.name}} {{event}} a record ({{recordId}}).",
    { name: "Ada" },
    "65a1b2c3d4e5f6a7b8c9d0e1",
    "updated",
    { name: "Grace Hopper", email: "grace@example.com" },
  );

  assert.equal(rendered, "Grace Hopper updated a record (65a1b2c3d4e5f6a7b8c9d0e1).");
});

test("formatNotificationText falls back to Administrator when no end-user actor exists", () => {
  const rendered = formatNotificationText(
    "{{actor.name}} {{event}} a record ({{recordId}}).",
    { name: "Ada" },
    "65a1b2c3d4e5f6a7b8c9d0e1",
    "created",
    null,
  );

  assert.equal(rendered, "Administrator created a record (65a1b2c3d4e5f6a7b8c9d0e1).");
});

test("formatNotificationText serializes exact object field placeholders cleanly", () => {
  const rendered = formatNotificationText(
    "{{record.meta}}",
    { meta: { status: "approved" } },
    "65a1b2c3d4e5f6a7b8c9d0e1",
    "updated",
    null,
  );

  assert.equal(rendered, '{"status":"approved"}');
});
