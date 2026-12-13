import assert from "node:assert/strict";
import test from "node:test";
import { generatedAppPlanSchema } from "@kritix/shared";
import { GeneratedAppPlanRepairError, validateOrRepairGeneratedAppPlan } from "./generatedAppPlanRepair.js";

function plan(pages: Array<{ id: string; name: string; slug: string }>) {
  return {
    summary: "Team mission management app.",
    entities: Array.from({ length: 4 }, (_, index) => ({
      name: `Entity${index + 1}`,
      primaryKey: { name: `entity${index + 1}Id`, type: "String" },
      fields: [{
        name: `code${index + 1}`,
        label: `Code ${index + 1}`,
        type: "String",
        required: false,
        unique: false,
        autoNumber: { prefix: `E${index + 1}-`, suffix: "", startAt: 1 },
      }],
    })),
    relationships: [],
    pages: pages.map((page) => ({
      ...page,
      ast: { schemaVersion: 1, root: [] as unknown[] },
    })),
    roles: [],
  };
}

test("normalizes autoNumber invariants and fills eleven blank pages without a repair call", async () => {
  const generated = plan(Array.from({ length: 11 }, (_, index) => ({
    id: `page-${index + 1}`,
    name: `Workspace ${index + 1}`,
    slug: `workspace-${index + 1}`,
  })));
  let repairCalls = 0;

  const result = await validateOrRepairGeneratedAppPlan(generated, async () => {
    repairCalls += 1;
    return generated;
  });

  assert.equal(repairCalls, 0);
  assert.equal(generatedAppPlanSchema.safeParse(result).success, true);
  assert.deepEqual(result.entities.map((entity) => entity.fields[0]), generated.entities.map((entity) => ({
    ...entity.fields[0],
    required: true,
    unique: true,
  })));
  assert.equal(result.pages.length, 11);
  for (const page of result.pages) {
    assert.deepEqual(page.ast.root.map((node) => node.type), ["Heading", "Text"]);
    assert.equal(page.ast.root[0]!.props.text, page.name);
    assert.match(String(page.ast.root[1]!.props.text), new RegExp(page.name));
  }
});

test("does not infer or change the field type for unsupported autoNumber configurations", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }]);
  generated.entities[0]!.fields[0]!.type = "Number";

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => generated),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes("Auto-number fields must use String.")),
  );
  assert.equal(generated.entities[0]!.fields[0]!.type, "Number");
  assert.equal(generated.entities[0]!.fields[0]!.required, false);
  assert.equal(generated.entities[0]!.fields[0]!.unique, false);
});

test("accepts self-referential relationships in generated app plans", async () => {
  const generated = {
    ...plan([{ id: "home", name: "Home", slug: "home" }]),
    relationships: [{
      name: "Hierarchy",
      sourceEntity: "Entity1",
      targetEntity: "entity1",
      type: "one-to-many",
      fieldName: "reports",
      inverseFieldName: "manager",
    }],
  };
  const normalized = await validateOrRepairGeneratedAppPlan(generated, async () => generated);
  assert.equal(generatedAppPlanSchema.safeParse(normalized).success, true);
  const invalid = structuredClone(normalized);
  invalid.relationships[0]!.inverseFieldName = "REPORTS";
  assert.equal(generatedAppPlanSchema.safeParse(invalid).success, false);
});

test("does not overflow page AST root bounds when adding fallback content", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }]);
  generated.pages[0]!.ast.root = Array.from({ length: 499 }, (_, index) => ({
    id: `16888896-8896-4444-8888-${String(index).padStart(12, "0")}`,
    type: "Box",
    props: {},
  }));

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => generated),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes("must contain visible content")),
  );
});

test("hydrates skeleton pages with missing props, props.children, and entity tables/forms/stats", async () => {
  const generated = {
    summary: "Marvel superhero workspace",
    entities: [
      {
        name: "Superhero",
        primaryKey: { name: "id", type: "String" },
        fields: [
          { name: "superheroCode", label: "Code", type: "String", required: true, unique: true, autoNumber: { prefix: "MRV-", suffix: "", startAt: 1 } },
          { name: "name", label: "Name", type: "String", required: true, unique: false },
          { name: "email", label: "Email", type: "Email", required: true, unique: true },
          { name: "powerLevel", label: "Power Level", type: "Number", required: true, unique: false },
        ],
      },
    ],
    relationships: [],
    roles: [{ name: "Admin", pages: ["home", "dashboard", "superheroes"] }],
    pages: [
      {
        id: "home",
        name: "Home",
        slug: "home",
        ast: {
          schemaVersion: 1,
          root: [
            { id: "00000000-0000-4000-a000-000000000001", type: "Heading" },
            { id: "00000000-0000-4000-a000-000000000002", type: "Hero" },
          ],
        },
      },
      {
        id: "dashboard",
        name: "Dashboard",
        slug: "dashboard",
        ast: {
          schemaVersion: 1,
          root: [
            { id: "00000000-0000-4000-a000-000000000003", type: "Heading" },
            { id: "00000000-0000-4000-a000-000000000004", type: "Text" },
          ],
        },
      },
      {
        id: "superheroes",
        name: "Superheroes",
        slug: "superheroes",
        ast: {
          schemaVersion: 1,
          root: [
            { id: "00000000-0000-4000-a000-000000000005", type: "Heading" },
            {
              id: "00000000-0000-4000-a000-000000000006",
              type: "Section",
              props: {
                children: [
                  { id: "00000000-0000-4000-a000-000000000007", type: "Grid", props: { columns: 2 } },
                ],
              },
            },
          ],
        },
      },
    ],
  };

  let repairCalls = 0;
  const result = await validateOrRepairGeneratedAppPlan(generated, async () => {
    repairCalls += 1;
    return generated;
  });

  assert.equal(repairCalls, 0);
  assert.equal(result.pages[0]!.ast.root[0]!.props.text, "Home");
  assert.equal(result.pages[0]!.ast.root[1]!.props.title, "Home");
  assert.ok(result.pages[0]!.ast.root.some((node) => node.type === "Section"));
  assert.ok(result.pages[1]!.ast.root.some((node) => node.type === "Section" && node.children?.some((c) => c.type === "Grid")));
  const superheroesSection = result.pages[2]!.ast.root[1]!;
  assert.equal(superheroesSection.children?.[0]?.type, "Grid");
  const synthesizedSection = result.pages[2]!.ast.root[2]!;
  const stack = synthesizedSection.children?.[0]!;
  assert.equal(stack.type, "Stack");
  assert.equal(stack.children?.[0]?.type, "Table");
  assert.equal(stack.children?.[0]?.dataBinding?.entityName, "Superhero");
  assert.equal(stack.children?.[2]?.type, "Form");
  assert.equal(stack.children?.[2]?.dataAction?.entityName, "Superhero");
});
