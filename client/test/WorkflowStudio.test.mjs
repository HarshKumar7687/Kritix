import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkflowStudio, blankWorkflow, buildWorkflowInput } from "../src/studio/WorkflowStudio.tsx";

test("renders WorkflowStudio loading view without crashing", () => {
  const markup = renderToStaticMarkup(createElement(WorkflowStudio, {
    appId: "65a1b2c3d4e5f6a7b8c9d0e1",
    token: "test-token",
  }));

  assert.match(markup, /Workflow builder/);
  assert.match(markup, /Loading workflows/);
});

test("buildWorkflowInput validates and normalizes notification workflow drafts", () => {
  const entityId = "65a1b2c3d4e5f6a7b8c9d0e1";
  const roleId = "65a1b2c3d4e5f6a7b8c9d0e2";
  const draft = {
    ...blankWorkflow(entityId),
    name: "  Notify HR  ",
    event: "created",
  };
  draft.actions[0] = {
    ...draft.actions[0],
    recipientMode: "role",
    roleId,
    title: "  New record  ",
    message: "  {{actor.name}} created {{record.name}}.  ",
    kind: "success",
  };

  const parsed = buildWorkflowInput(draft);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.name, "Notify HR");
    assert.equal(parsed.data.trigger.entityId, entityId);
    assert.equal(parsed.data.trigger.event, "created");
    assert.equal(parsed.data.actions[0]?.type, "inAppNotification");
    if (parsed.data.actions[0]?.type === "inAppNotification") {
      assert.equal(parsed.data.actions[0].roleId, roleId);
      assert.equal(parsed.data.actions[0].title, "New record");
      assert.equal(parsed.data.actions[0].message, "{{actor.name}} created {{record.name}}.");
    }
  }
});

test("buildWorkflowInput rejects role-targeted notifications without a selected role", () => {
  const draft = {
    ...blankWorkflow("65a1b2c3d4e5f6a7b8c9d0e1"),
    name: "Missing role",
  };
  draft.actions[0] = {
    ...draft.actions[0],
    recipientMode: "role",
    roleId: "",
  };

  const parsed = buildWorkflowInput(draft);
  assert.equal(parsed.success, false);
});

test("WorkflowStudio does not access event.currentTarget inside deferred state updater callbacks", () => {
  const source = readFileSync(new URL("../src/studio/WorkflowStudio.tsx", import.meta.url), "utf8");
  assert.equal(/setDraft\(\([^)]*\)\s*=>[^\n]*event\.currentTarget/.test(source), false);
});
