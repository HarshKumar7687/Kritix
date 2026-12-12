import assert from "node:assert/strict";
import test from "node:test";
import { blueprintHierarchyNote, createBlueprintSystemPrompt } from "./blueprintPrompt.js";

test("asks for schema-constrained semantic data, not free-form Markdown", () => {
  const prompt = createBlueprintSystemPrompt();

  assert.match(prompt, /structured semantic BBP data/);
  assert.match(prompt, /never write Markdown or a preformatted blueprint/);
  assert.match(prompt, /Return only one JSON object matching the supplied schema exactly/);
  assert.match(prompt, /clarifications/);
});

test("derives role grants from one mapping and forbids invented access", () => {
  const prompt = createBlueprintSystemPrompt();

  assert.match(prompt, /roles array is the sole source of page grants/);
  assert.match(prompt, /do not add a role or grant unless the request or a clearly labeled assumption justifies it/i);
  assert.match(prompt, /do not guess/);
  assert.match(prompt, /exact lowercase kebab-case slug/);
});

test("requires explicit entity constraints, supported UI, and exact relationships", () => {
  const prompt = createBlueprintSystemPrompt();

  assert.match(prompt, /include its internal primary-key field in fields/);
  assert.match(prompt, /primaryKey, required, and unique true/);
  assert.match(prompt, /Never enable autoNumber on a primary-key field/);
  assert.match(prompt, /explicit prefix, suffix, and startAt/);
  assert.match(prompt, /exact entity\/field\/relationship references/);
  assert.match(prompt, /Every field referenced by a page, form, search, or report must also be declared under that entity/);
  assert.match(prompt, /never include primary-key or auto-number fields in forms/);
  assert.match(prompt, /Do not model relationships as plain ID fields/);
  assert.match(prompt, /same declared entity as both source and target/);
  assert.doesNotMatch(prompt, /self-referential relationship.*clarification/i);
  assert.match(prompt, /Kritix hierarchy is fixed/);
  assert.ok(blueprintHierarchyNote.split(/\s+/).length < 25);
  assert.equal(prompt.split(blueprintHierarchyNote).length - 1, 1);
  assert.doesNotMatch(prompt, /HeroVerse|heroName/);
});
