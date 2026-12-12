import assert from "node:assert/strict";
import test from "node:test";
import { buildValueHelpInput, parseBulkValueHelpLines } from "../src/studio/ValueHelpStudio.tsx";
import { parseRuntimeEntityFieldInfo } from "../src/renderer/useRuntimeBinding.ts";

test("parseBulkValueHelpLines parses plain values and value|label pairs", () => {
  const options = parseBulkValueHelpLines("MH|Maharashtra\nKA|Karnataka\nDelhi\n\n");
  assert.deepEqual(options, [
    { value: "MH", label: "Maharashtra" },
    { value: "KA", label: "Karnataka" },
    { value: "Delhi" },
  ]);
});

test("buildValueHelpInput validates vhConfig uniqueness and vhQuery denormalized fields", () => {
  const vhConfig = buildValueHelpInput({
    name: "Indian States",
    type: "vhConfig",
    description: "28 states",
    options: [{ value: "MH", label: "Maharashtra" }, { value: "KA", label: "Karnataka" }],
    sourceEntityId: "",
    displayField: "",
    secondaryField: "",
  });
  assert.equal(vhConfig.type, "vhConfig");
  assert.equal(vhConfig.options.length, 2);

  assert.throws(
    () =>
      buildValueHelpInput({
        name: "Duplicates",
        type: "vhConfig",
        description: "",
        options: [{ value: "MH" }, { value: "mh" }],
        sourceEntityId: "",
        displayField: "",
        secondaryField: "",
      }),
    /Duplicate option value/,
  );

  const vhQuery = buildValueHelpInput({
    name: "Powers Lookup",
    type: "vhQuery",
    description: "",
    options: [],
    sourceEntityId: "6b1d32ed0d5bd50fe136b2c6",
    displayField: "ability_name",
    secondaryField: "ability_code",
  });
  assert.deepEqual(vhQuery, {
    name: "Powers Lookup",
    type: "vhQuery",
    options: [],
    sourceEntityId: "6b1d32ed0d5bd50fe136b2c6",
    displayField: "ability_name",
    secondaryField: "ability_code",
  });
});

test("parseRuntimeEntityFieldInfo preserves valueHelp config and denormalized query metadata", () => {
  const parsed = parseRuntimeEntityFieldInfo({
    id: "11111111-1111-4111-8111-111111111111",
    name: "powers",
    label: "Powers",
    type: "Relation",
    required: false,
    primaryKey: false,
    relationMany: true,
    readable: true,
    writable: true,
    valueHelp: {
      id: "6b1d32ed0d5bd50fe136b2c9",
      name: "Powers VH",
      type: "vhQuery",
      displayField: "ability_name",
      options: [{ value: "6b1d32ed0d5bd50fe136b2aa", label: "Rasengan" }],
    },
  });

  assert.ok(parsed?.valueHelp);
  assert.equal(parsed.valueHelp.type, "vhQuery");
  assert.equal(parsed.valueHelp.displayField, "ability_name");
  assert.deepEqual(parsed.valueHelp.options, [{ value: "6b1d32ed0d5bd50fe136b2aa", label: "Rasengan" }]);
});
