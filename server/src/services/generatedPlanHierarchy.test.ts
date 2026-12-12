import assert from "node:assert/strict";
import test from "node:test";
import { generatedAppPlanSchema } from "@kritix/shared";
import { componentHierarchyInstructions } from "./componentHierarchyInstructions.js";
import { normalizeGeneratedPlanHierarchy } from "./generatedPlanHierarchy.js";

const sectionId = "16888894-8894-4444-8888-888888888894";
const containerId = "16888895-8895-4444-8888-888888888895";
const gridId = "16888896-8896-4444-8888-888888888896";
const headingId = "16888897-8897-4444-8888-888888888897";

function samplePlan(validHierarchy = false) {
  const heading = { id: headingId, type: "Heading", props: { text: "Celestial Tracker" } };
  const sectionChild = validHierarchy
    ? { id: gridId, type: "Grid", props: {}, children: [heading] }
    : {
      id: containerId,
      type: "Container",
      props: {},
      children: [{
        id: gridId,
        type: "Grid",
        props: {},
        children: [heading],
      }],
    };
  return {
    summary: "Celestial observation tracker.",
    entities: [{ name: "Observation", primaryKey: { name: "observationId", type: "String" }, fields: [] }],
    relationships: [],
    pages: [{
      id: "home",
      name: "Home",
      slug: "home",
      ast: {
        schemaVersion: 1,
        root: [{
          id: sectionId,
          type: "Section",
          props: {},
          children: [sectionChild],
        }],
      },
    }],
    roles: [],
  };
}

test("repairs generated Section/Container nesting and accepts the plan", () => {
  const generated = samplePlan();
  assert.equal(generatedAppPlanSchema.safeParse(generated).success, false);

  const repaired = normalizeGeneratedPlanHierarchy(generated);
  const result = generatedAppPlanSchema.safeParse(repaired);

  assert.equal(result.success, true);
  if (!result.success) return;
  const root = result.data.pages[0]!.ast.root;
  assert.deepEqual(root.map((node) => node.type), ["Section", "Container"]);
  assert.deepEqual(root[0]!.children, []);
  assert.equal(root[1]!.id, containerId);
  assert.equal(root[1]!.children?.[0]?.id, gridId);
});

test("leaves already-valid blueprint-driven page layouts unchanged", () => {
  const generated = samplePlan(true);

  const repaired = normalizeGeneratedPlanHierarchy(generated);

  assert.deepEqual(repaired, generated);
  assert.equal(generatedAppPlanSchema.safeParse(repaired).success, true);
});

test("generation instructions state Kritix's Section and Container constraints", () => {
  assert.match(componentHierarchyInstructions, /Section.*Grid, Stack, or Box.*never Container/);
  assert.match(componentHierarchyInstructions, /place Containers outside Sections/);
});
