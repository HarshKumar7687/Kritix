import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { generatedAppPlanSchema } from "@kritix/shared";
import { makeOllamaCompatibleSchema } from "./ollamaJsonSchema.js";

function record(value: unknown): Record<string, unknown> {
  assert.equal(typeof value, "object");
  assert.notEqual(value, null);
  return value as Record<string, unknown>;
}

function containsReference(value: unknown, reference: string): boolean {
  if (Array.isArray(value)) return value.some((item) => containsReference(item, reference));
  if (typeof value !== "object" || value === null) return false;
  const object = record(value);
  if (object.$ref === reference) return true;
  return Object.values(object).some((item) => containsReference(item, reference));
}

test("relaxes only recursive unions in the Ollama output schema", () => {
  const recursiveUnion = {
    anyOf: [
      { type: "string" },
      { type: "array", items: { $ref: "#/$defs/recursiveUnion" } },
    ],
  };
  const recursiveObject = {
    type: "object",
    properties: { child: { $ref: "#/$defs/recursiveObject" } },
  };
  const schema = {
    $defs: { recursiveUnion, recursiveObject },
    properties: { value: { $ref: "#/$defs/recursiveUnion" } },
  };

  const compatible = record(makeOllamaCompatibleSchema(schema));
  const definitions = record(compatible.$defs);

  assert.deepEqual(definitions.recursiveUnion, {});
  assert.deepEqual(definitions.recursiveObject, recursiveObject);
  assert.deepEqual(compatible.properties, schema.properties);
});

test("makes generated app-plan schema compatible without changing its AST shape", () => {
  const original = z.toJSONSchema(generatedAppPlanSchema, { unrepresentable: "any" });
  const originalDefinitions = record(record(original).$defs);
  const compatible = record(makeOllamaCompatibleSchema(original));
  const definitions = record(compatible.$defs);
  const recursiveDefinitions = Object.entries(originalDefinitions)
    .filter(([name, value]) => containsReference(value, `#/$defs/${name}`));

  assert.ok(recursiveDefinitions.some(([, value]) => Array.isArray(record(value).anyOf)));
  for (const [name, value] of recursiveDefinitions) {
    const originalDefinition = record(value);
    const compatibleDefinition = record(definitions[name]);
    if (Array.isArray(originalDefinition.anyOf)) {
      const expected = { ...originalDefinition };
      delete expected.anyOf;
      assert.deepEqual(compatibleDefinition, expected);
    } else {
      assert.deepEqual(compatibleDefinition, originalDefinition);
    }
  }
  assert.deepEqual(compatible.properties, record(original).properties);
});
