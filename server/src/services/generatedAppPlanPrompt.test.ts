import assert from "node:assert/strict";
import test from "node:test";
import { buildGeneratedAppPlanSystemPrompt } from "./generatedAppPlanPrompt.js";

test("keeps plan instructions concise and relies on the output schema for the contract", () => {
  const prompt = buildGeneratedAppPlanSystemPrompt();

  assert.ok(prompt.length < 2_000, `System prompt is ${prompt.length} characters.`);
  assert.match(prompt, /supplied app-plan schema/);
  assert.match(prompt, /only 2-3 useful components/);
  assert.match(prompt, /Avoid decorative wrappers/);
  assert.match(prompt, /Use only exact page slugs in role\.pages/);
  assert.match(prompt, /every requested page with its exact title/);
  assert.match(prompt, /An empty role\.pages grants no page access/);
  assert.equal(prompt.match(/componentChildRules/g)?.length, 1);
  assert.doesNotMatch(prompt, /componentNode|Contract:/);
});
