import assert from "node:assert/strict";
import test from "node:test";
import { generatedBlueprintIsComplete } from "./generatedBlueprint.js";

test("rejects blueprint output stopped by the model token limit", () => {
  const blueprint = "# Kritix BBP v1\n## Acceptance Criteria\n- Users can search for stars.";

  assert.equal(generatedBlueprintIsComplete(blueprint, "length"), false);
});

test("rejects a blueprint that ends before its required acceptance criteria", () => {
  const blueprint = "# Kritix BBP v1\n## Backend Entities\nA list of entities.";

  assert.equal(generatedBlueprintIsComplete(blueprint, "stop"), false);
});

test("accepts a complete blueprint with acceptance criteria", () => {
  const blueprint = "# Kritix BBP v1\n## 15. Acceptance Criteria\n- Users can search for stars.\n- Users can save observations.";

  assert.equal(generatedBlueprintIsComplete(blueprint, "stop"), true);
});
