import assert from "node:assert/strict";
import test from "node:test";
import { generatedAppPlanSchema } from "@kritix/shared";
import {
  buildGeneratedAppPlanRepairMessages,
  GeneratedAppPlanRepairError,
  validateOrRepairGeneratedAppPlan,
} from "./generatedAppPlanRepair.js";

function pageAst(text: string, index: number): { schemaVersion: 1; root: unknown[] } {
  return {
    schemaVersion: 1,
    root: [{
      id: `16888896-8896-4444-8888-${String(index).padStart(12, "0")}`,
      type: "Heading",
      props: { text },
    }],
  };
}

function plan(
  pages: Array<{ id: string; name: string; slug: string }>,
  rolePages: string[],
) {
  return {
    summary: "HeroVerse management app.",
    entities: [{ name: "Hero", primaryKey: { name: "heroId", type: "String" }, fields: [] }],
    relationships: [],
    pages: pages.map((page, index) => ({ ...page, ast: pageAst(page.name, index + 1) })),
    roles: [{ name: "Viewer", pages: rolePages }],
  };
}

test("adds visible title and guidance to generated pages with empty ASTs without an Ollama repair", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.pages[0]!.ast.root = [];
  let calls = 0;
  const result = await validateOrRepairGeneratedAppPlan(generated, async () => {
    calls += 1;
    return generated;
  });

  assert.equal(calls, 0);
  assert.equal(result.pages[0]!.ast.root[0]!.type, "Heading");
  assert.equal(result.pages[0]!.ast.root[0]!.props.text, "Home");
  assert.equal(result.pages[0]!.ast.root[1]!.type, "Text");
});

test("schema rejects empty or layout-only pages before the plan normalizer runs", () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.pages[0]!.ast.root = [];

  const empty = generatedAppPlanSchema.safeParse(generated);
  assert.equal(empty.success, false);
  if (!empty.success) assert.match(empty.error.issues[0]!.message, /must contain visible content/);

  generated.pages[0]!.ast.root = [{
    id: "16888896-8896-4444-8888-000000000001",
    type: "Section",
    props: {},
    children: [{ id: "16888897-8897-4444-8888-000000000001", type: "Stack", props: {} }],
  }];
  const layoutOnly = generatedAppPlanSchema.safeParse(generated);
  assert.equal(layoutOnly.success, false);
  if (!layoutOnly.success) assert.match(layoutOnly.error.issues[0]!.message, /must contain visible content/);

  generated.pages[0]!.ast.root = [{
    id: "16888896-8896-4444-8888-000000000003",
    type: "Hero",
    props: {},
  }];
  const genericHeroOnly = generatedAppPlanSchema.safeParse(generated);
  assert.equal(genericHeroOnly.success, false);
  if (!genericHeroOnly.success) assert.match(genericHeroOnly.error.issues[0]!.message, /must contain visible content/);
});

test("rejects unsupported Hero actions, collection bindings, and empty create forms", () => {
  const generated = plan([
    { id: "home", name: "Home", slug: "home" },
    { id: "add-hero", name: "Add Hero", slug: "add-hero" },
  ], ["home", "add-hero"]);
  generated.pages[0]!.ast.root = [{
    id: "16888896-8896-4444-8888-000000000001",
    type: "Hero",
    props: {},
    dataBinding: { mode: "collection", entityName: "Hero", pageSize: 25, includeRelations: true },
    dataAction: { entityName: "Hero", action: "create" },
  }];
  generated.pages[1]!.ast.root = [{
    id: "16888897-8897-4444-8888-000000000002",
    type: "Form",
    props: {},
    dataAction: { entityName: "Hero", action: "create" },
  }];

  const parsed = generatedAppPlanSchema.safeParse(generated);
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    const messages = parsed.error.issues.map((issue) => issue.message);
    assert.ok(messages.some((message) => message.includes("Component Hero cannot run data actions")));
    assert.ok(messages.some((message) => message.includes("Component Hero cannot render a collection binding")));
    assert.ok(messages.some((message) => message.includes("Create and update forms must contain")));
  }
});

test("repairs dangling reports when the BBP names the Reports page and preserves its grant", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home", "reports"]);
  const requirements = { description: "Page List: Home, Reports. Viewers can access Reports." };
  let calls = 0;
  const result = await validateOrRepairGeneratedAppPlan(generated, async (candidate, issues) => {
    calls += 1;
    assert.ok(issues.some((issue) => issue.includes('Role page “reports”')));
    const messages = buildGeneratedAppPlanRepairMessages(requirements, candidate, issues);
    assert.match(messages[0]!.content, /never remove a role or grant/);
    assert.match(messages[1]!.content, /Reports/);
    return {
      ...generated,
      pages: [...generated.pages, { id: "reports", name: "Reports", slug: "reports", ast: pageAst("Reports", 2) }],
    };
  });

  assert.equal(calls, 1);
  assert.deepEqual(result.roles[0]!.pages, ["home", "reports"]);
  assert.deepEqual(result.pages.map((page) => page.slug), ["home", "reports"]);
});

test("restores a missing page with its exact BBP slug only for explicitly granted roles", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home", "hero-directory"]);
  const requirements = {
    description: [
      "# Kritix BBP v1",
      "## Roles and Page Access",
      "| Page | Role Access |",
      "| --- | --- |",
      "| Home | Viewer |",
      "| Hero Directory | Viewer |",
    ].join("\n"),
  };
  let repairIssues: string[] = [];

  const result = await validateOrRepairGeneratedAppPlan(generated, async (_candidate, issues) => {
    repairIssues = issues;
    return generated;
  }, requirements);

  assert.ok(repairIssues.some((issue) => issue.includes('Role page “hero-directory”')));
  assert.deepEqual(result.pages.map((page) => page.slug), ["home", "hero-directory"]);
  assert.deepEqual(result.roles[0]!.pages, ["home", "hero-directory"]);
  assert.equal(result.pages[1]!.name, "Hero Directory");
  assert.equal(result.pages[1]!.ast.root[0]!.props.text, "Hero Directory");
});

test("does not restore a page when it would activate an unrequested existing grant", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home", "hero-directory"]);
  generated.roles.push({ name: "Auditor", pages: ["hero-directory"] });
  const requirements = {
    description: [
      "# Kritix BBP v1",
      "## Roles and Page Access",
      "| Page | Role Access |",
      "| --- | --- |",
      "| Home | Viewer, Auditor |",
      "| Hero Directory | Viewer |",
    ].join("\n"),
  };

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => generated, requirements),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes('Role page “hero-directory”')),
  );
});

test("resolves the prior hero-profile-1 alias without a repair call", async () => {
  const generated = plan([{ id: "hero-profile", name: "Hero Profile", slug: "hero-profile" }], ["hero-profile-1"]);
  let calls = 0;
  const result = await validateOrRepairGeneratedAppPlan(generated, async () => {
    calls += 1;
    return generated;
  });

  assert.equal(calls, 0);
  assert.deepEqual(result.roles[0]!.pages, ["hero-profile"]);
});

test("does not guess between ambiguous pages and fails after one bounded repair", async () => {
  const generated = plan([
    { id: "hero-profile-a", name: "Hero Profile", slug: "hero-profile-a" },
    { id: "hero-profile-b", name: "Hero Profile", slug: "hero-profile-b" },
  ], ["hero-profile-1"]);
  let calls = 0;

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => {
      calls += 1;
      return generated;
    }),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes("does not exist in this plan")),
  );
  assert.equal(calls, 1);
});

test("does not accept an unresolved missing page after repair", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home", "reports"]);

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => generated),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes('Role page “reports”')),
  );
});

test("makes at most one bounded repair request when a generated plan is invalid", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.summary = "";
  let repairCalls = 0;
  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => {
      repairCalls += 1;
      return generated;
    }),
    GeneratedAppPlanRepairError,
  );
  assert.equal(repairCalls, 1);
});

test("does not retry the bounded repair request when it times out", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.summary = "";
  generated.pages[0]!.ast.root = [];
  const timeout = new Error("Ollama timed out");
  let calls = 0;

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => {
      calls += 1;
      throw timeout;
    }),
    (error: unknown) => error === timeout,
  );
  assert.equal(calls, 1);
});

test("rejects a repair that silently removes a role grant", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home", "reports"]);
  const repaired = {
    ...generated,
    pages: [...generated.pages, { id: "reports", name: "Reports", slug: "reports", ast: pageAst("Reports", 2) }],
    roles: [{ name: "Viewer", pages: ["home"] }],
  };

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => repaired),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes('removed the "Viewer" page grant "reports"')),
  );
});

test("rejects a repair that adds an unrequested page grant", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["reports"]);
  const repaired = {
    ...generated,
    pages: [...generated.pages, { id: "reports", name: "Reports", slug: "reports", ast: pageAst("Reports", 2) }],
    roles: [{ name: "Viewer", pages: ["reports", "home"] }],
  };

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => repaired),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes('added an unrequested "Viewer" page grant "home"')),
  );
});

test("canonicalizes case-only role names without changing existing grants", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home", "reports"]);
  const requirements = {
    description: [
      "# Kritix BBP v1",
      "## Roles and Page Access",
      "| Page | Role Access |",
      "| --- | --- |",
      "| Home | Editor |",
      "| Reports | Editor |",
    ].join("\n"),
  };
  generated.roles[0]!.name = "Editor";
  const repaired = {
    ...generated,
    pages: [...generated.pages, { id: "reports", name: "Reports", slug: "reports", ast: pageAst("Reports", 2) }],
    roles: [{ name: "editor", pages: ["home", "reports"] }],
  };

  const result = await validateOrRepairGeneratedAppPlan(generated, async () => repaired, requirements);

  assert.equal(result.roles[0]!.name, "Editor");
  assert.deepEqual(result.roles[0]!.pages, ["home", "reports"]);
});

test("restores omitted roles only with their exact unambiguous BBP page grants", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.summary = "";
  generated.roles = [{ name: "Administrator", pages: ["home"] }];
  generated.pages[0]!.ast.root = [];
  const requirements = {
    description: [
      "# Kritix BBP v1",
      "## Roles and Page Access",
      "| Page | Role Access |",
      "| --- | --- |",
      "| Home | Administrator, Editor, Viewer |",
    ].join("\n"),
  };
  const repaired = {
    ...generated,
    summary: "Restored plan.",
    pages: [{ ...generated.pages[0]!, ast: pageAst("Home", 1) }],
    roles: [
      { name: "Administrator", pages: ["home"] },
      { name: "editor", pages: ["home"] },
      { name: "Viewer", pages: ["home"] },
    ],
  };

  const result = await validateOrRepairGeneratedAppPlan(generated, async () => repaired, requirements);

  assert.deepEqual(result.roles.map((role) => role.name), ["Administrator", "Editor", "Viewer"]);
  assert.deepEqual(result.roles.map((role) => role.pages), [["home"], ["home"], ["home"]]);
});

test("rejects roles absent from the BBP role-access matrix", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.summary = "";
  generated.roles = [{ name: "Administrator", pages: ["home"] }];
  generated.pages[0]!.ast.root = [];
  const requirements = {
    description: [
      "# Kritix BBP v1",
      "## Roles and Page Access",
      "| Page | Role Access |",
      "| --- | --- |",
      "| Home | Administrator, Editor |",
    ].join("\n"),
  };
  const repaired = {
    ...generated,
    pages: [{ ...generated.pages[0]!, ast: pageAst("Home", 1) }],
    roles: [
      { name: "Administrator", pages: ["home"] },
      { name: "Auditor", pages: ["home"] },
    ],
  };

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => repaired, requirements),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes('added an unrequested role "Auditor"')),
  );
});

test("rejects an omitted BBP role whose repaired grants do not match the matrix", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.summary = "";
  generated.roles = [{ name: "Administrator", pages: ["home"] }];
  generated.pages[0]!.ast.root = [];
  const requirements = {
    description: [
      "# Kritix BBP v1",
      "## Roles and Page Access",
      "| Page | Role Access |",
      "| --- | --- |",
      "| Home | Administrator, Editor |",
      "| Reports | Administrator |",
    ].join("\n"),
  };
  const repaired = {
    ...generated,
    pages: [
      { ...generated.pages[0]!, ast: pageAst("Home", 1) },
      { id: "reports", name: "Reports", slug: "reports", ast: pageAst("Reports", 2) },
    ],
    roles: [
      { name: "Administrator", pages: ["home"] },
      { name: "Editor", pages: ["home", "reports"] },
    ],
  };

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => repaired, requirements),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes('does not exactly match the unambiguous BBP page access')),
  );
});

test("rejects omitted-role grants when a BBP page name matches multiple repaired pages", async () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.summary = "";
  generated.roles = [{ name: "Administrator", pages: ["home"] }];
  generated.pages[0]!.ast.root = [];
  const requirements = {
    description: [
      "# Kritix BBP v1",
      "## Roles and Page Access",
      "| Page | Role Access |",
      "| --- | --- |",
      "| Home | Administrator |",
      "| Hero Profile | Editor |",
    ].join("\n"),
  };
  const repaired = {
    ...generated,
    pages: [
      { ...generated.pages[0]!, ast: pageAst("Home", 1) },
      { id: "hero-profile-a", name: "Hero Profile", slug: "hero-profile-a", ast: pageAst("Profile A", 2) },
      { id: "hero-profile-b", name: "Hero Profile", slug: "hero-profile-b", ast: pageAst("Profile B", 3) },
    ],
    roles: [
      { name: "Administrator", pages: ["home"] },
      { name: "Editor", pages: ["hero-profile-a"] },
    ],
  };

  await assert.rejects(
    validateOrRepairGeneratedAppPlan(generated, async () => repaired, requirements),
    (error: unknown) => error instanceof GeneratedAppPlanRepairError &&
      error.issues.some((issue) => issue.includes('page access for role "Editor" is ambiguous')),
  );
});

test("validates entity references inside page data bindings", () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["home"]);
  generated.pages[0]!.ast.root.push({
    id: "16888896-8896-4444-8888-888888888896",
    type: "Repeater",
    props: {},
    dataBinding: { mode: "collection", entityName: "MissingEntity" },
  });

  const parsed = generatedAppPlanSchema.safeParse(generated);

  assert.equal(parsed.success, false);
  if (!parsed.success) assert.match(parsed.error.issues[0]!.message, /does not exist in this plan/);
});
