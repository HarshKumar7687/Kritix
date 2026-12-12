import assert from "node:assert/strict";
import test from "node:test";
import { takeBlueprintFileSelection } from "../src/studio/blueprintFileSelection.ts";

test("captures the selected file and clears the input before asynchronous reading", () => {
  const file = { name: "operations.bbp" };
  const input = { files: [file], value: "C:\\fakepath\\operations.bbp" };

  const selected = takeBlueprintFileSelection(input);

  assert.equal(selected, file);
  assert.equal(input.value, "");
});

test("clears an empty selection without returning a file", () => {
  const input = { files: [], value: "" };

  assert.equal(takeBlueprintFileSelection(input), undefined);
  assert.equal(input.value, "");
});
