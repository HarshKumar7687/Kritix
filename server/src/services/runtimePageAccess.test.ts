import assert from "node:assert/strict";
import test from "node:test";
import { allowedRuntimePageIds } from "./runtimePageAccess.js";

const permissions = [
  { roleId: "staff", pageId: "home", canView: true },
  { roleId: "staff", pageId: "design", canView: true },
  { roleId: "staff", pageId: "admin", canView: false },
  { roleId: "admin", pageId: "admin", canView: true },
];

test("combines only viewable pages granted to the user's assigned roles", () => {
  assert.deepEqual([...allowedRuntimePageIds(["staff"], permissions)].sort(), ["design", "home"]);
  assert.deepEqual([...allowedRuntimePageIds(["staff", "admin"], permissions)].sort(), ["admin", "design", "home"]);
});

test("returns only the one page granted to a role with a single page permission", () => {
  assert.deepEqual([...allowedRuntimePageIds(["staff"], permissions.slice(0, 1))], ["home"]);
});
