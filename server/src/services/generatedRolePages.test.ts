import assert from "node:assert/strict";
import test from "node:test";
import { generatedAppPlanSchema } from "@kritix/shared";
import { pagesGrantedToGeneratedRole, preserveRequestedPages, resolveGeneratedRolePageAliases } from "./generatedRolePages.js";
import { validateOrRepairGeneratedAppPlan } from "./generatedAppPlanRepair.js";

function plan(pages: Array<{ id: string; name: string; slug: string }>, rolePages: string[]) {
  return {
    summary: "Superhero management app.",
    entities: [{ name: "Hero", primaryKey: { name: "heroId", type: "String" }, fields: [] }],
    relationships: [],
    pages: pages.map((page, index) => ({
      ...page,
      ast: {
        schemaVersion: 1,
        root: [{
          id: `16888896-8896-4444-8888-${String(index + 1).padStart(12, "0")}`,
          type: "Heading",
          props: { text: page.name },
        }],
      },
    })),
    roles: [{ name: "Editor", pages: rolePages }],
  };
}

test("resolves HeroVerse's numbered Hero Profile alias to its unique planned page", () => {
  const generated = plan([{ id: "hero-profile", name: "Hero Profile", slug: "hero-profile" }], ["hero-profile-1"]);
  const resolved = resolveGeneratedRolePageAliases(generated);

  assert.deepEqual((resolved as typeof generated).roles[0]!.pages, ["hero-profile"]);
  assert.equal(generatedAppPlanSchema.safeParse(resolved).success, true);
});

test("keeps an ambiguous page alias unresolved instead of widening page grants", () => {
  const generated = plan([
    { id: "hero-profile-a", name: "Hero Profile", slug: "hero-profile-a" },
    { id: "hero-profile-b", name: "Hero Profile", slug: "hero-profile-b" },
  ], ["hero-profile-1"]);
  const resolved = resolveGeneratedRolePageAliases(generated);

  assert.deepEqual((resolved as typeof generated).roles[0]!.pages, ["hero-profile-1"]);
  assert.equal(generatedAppPlanSchema.safeParse(resolved).success, false);
});

test("keeps a missing page alias unresolved for validation", () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["hero-profile-1"]);
  const resolved = resolveGeneratedRolePageAliases(generated);

  assert.deepEqual((resolved as typeof generated).roles[0]!.pages, ["hero-profile-1"]);
  assert.equal(generatedAppPlanSchema.safeParse(resolved).success, false);
});

test("preserves exact planned slugs when another page has a numbered alias", () => {
  const generated = plan([
    { id: "hero-profile", name: "Hero Profile", slug: "hero-profile" },
    { id: "hero-profile-1", name: "Hero Profile Archive", slug: "hero-profile-1" },
  ], ["hero-profile-1"]);
  const resolved = resolveGeneratedRolePageAliases(generated);

  assert.deepEqual((resolved as typeof generated).roles[0]!.pages, ["hero-profile-1"]);
  assert.equal(generatedAppPlanSchema.safeParse(resolved).success, true);
});

test("manual Fill details generation restores Settings and resolves Admin's grant without changing other roles", async () => {
  const generated = plan([
    { id: "home", name: "Home", slug: "home" },
    { id: "dashboard", name: "Dashboard", slug: "dashboard" },
    { id: "records", name: "Records", slug: "records" },
  ], ["settings"]);
  generated.roles = [
    { name: "Admin", pages: ["settings"] },
    { name: "Team Leader", pages: ["dashboard"] },
    { name: "Superhero", pages: [] },
    { name: "Mission Coordinator", pages: ["records"] },
  ];
  const requirements = {
    appName: "HeroVerse",
    description: "Manage superhero missions and teams.",
    requestedPages: ["Home", "Dashboard", "Records", "Settings"],
    requestedRoles: ["Admin", "Team Leader", "Superhero", "Mission Coordinator"],
  };
  let repairCalls = 0;
  const result = await validateOrRepairGeneratedAppPlan(generated, async () => {
    repairCalls += 1;
    return generated;
  }, requirements);

  assert.equal(repairCalls, 0);
  assert.deepEqual(result.pages.map(({ name, slug }) => ({ name, slug })), [
    { name: "Home", slug: "home" },
    { name: "Dashboard", slug: "dashboard" },
    { name: "Records", slug: "records" },
    { name: "Settings", slug: "settings" },
  ]);
  assert.deepEqual(result.roles.map(({ name, pages }) => ({ name, pages })), [
    { name: "Admin", pages: ["settings"] },
    { name: "Team Leader", pages: ["dashboard"] },
    { name: "Superhero", pages: [] },
    { name: "Mission Coordinator", pages: ["records"] },
  ]);
});

test("restores a requested manual page before resolving its aliased role grant", () => {
  const generated = plan([{ id: "home", name: "Home", slug: "home" }], ["settings"]);
  const result = resolveGeneratedRolePageAliases(preserveRequestedPages(generated, { requestedPages: ["Settings"] }));
  assert.deepEqual((result as typeof generated).roles[0]!.pages, ["settings"]);
  assert.equal(generatedAppPlanSchema.safeParse(result).success, true);
});

test("canonicalizes generated Settings slugs and moves only grants that referenced that page", () => {
  const generated = plan([{ id: "settings", name: "Settings", slug: "settings-page" }], ["settings-page"]);
  const result = resolveGeneratedRolePageAliases(preserveRequestedPages(generated, { requestedPages: ["Settings"] }));
  assert.equal((result as typeof generated).pages[0]?.slug, "settings");
  assert.deepEqual((result as typeof generated).roles[0]?.pages, ["settings"]);
  assert.equal(generatedAppPlanSchema.safeParse(result).success, true);
});

test("an empty generated role grant list does not expand to every page", () => {
  const availablePages = [{ slug: "home" }, { slug: "settings" }];
  assert.deepEqual(pagesGrantedToGeneratedRole([], availablePages), []);
  assert.deepEqual(pagesGrantedToGeneratedRole(["settings"], availablePages), [{ slug: "settings" }]);
});
