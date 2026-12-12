import assert from "node:assert/strict";
import test from "node:test";
import { generatedBlueprintQualityIssues } from "./blueprintQuality.js";
import {
  formatGeneratedBlueprint,
  generatedBlueprintDataSchema,
  generatedBlueprintSemanticIssues,
  normalizeGeneratedBlueprintData,
} from "./blueprintGeneration.js";
import { z } from "zod";

const superheroAbilityData = {
  appName: "Hero Capability Registry",
  overview: "A directory for superhero profiles and their abilities.",
  goals: ["Maintain superhero and ability records.", "Browse heroes and their capabilities."],
  assumptions: ["The initial workspace is managed by Administrators and browsed by Viewers."],
  roles: [
    { name: "Administrator", description: "Manage records and maintain the catalog.", pageSlugs: ["home", "superhero-directory", "ability-library", "manage-superheroes"] },
    { name: "Viewer", description: "Browse the hero and ability catalog.", pageSlugs: ["home", "superhero-directory", "ability-library"] },
  ],
  pages: [
    {
      name: "Home",
      slug: "home",
      purpose: "Summarize the superhero catalog.",
      visibleContent: "A welcome message and a short list of recently added superheroes.",
      components: ["Heading", "Text", "Repeater"],
      dataBindings: [{ entityName: "Superhero", fieldKeys: ["superheroName", "alignment"], relationshipKeys: [] }],
      forms: [],
      deleteActions: [],
      interactions: [],
    },
    {
      name: "Superhero Directory",
      slug: "superhero-directory",
      purpose: "Search superhero profiles and their abilities.",
      visibleContent: "Searchable profiles with alignment and associated abilities.",
      components: ["Heading", "SearchField", "Repeater"],
      dataBindings: [{ entityName: "Superhero", fieldKeys: ["superheroName", "alignment"], relationshipKeys: ["abilities"] }],
      forms: [],
      deleteActions: [],
      interactions: ["Search by superhero name."],
    },
    {
      name: "Ability Library",
      slug: "ability-library",
      purpose: "Browse abilities and their classifications.",
      visibleContent: "A populated ability list with name and classification.",
      components: ["Heading", "Repeater", "Badge"],
      dataBindings: [{ entityName: "Ability", fieldKeys: ["abilityName", "classification"], relationshipKeys: [] }],
      forms: [],
      deleteActions: [],
      interactions: [],
    },
    {
      name: "Manage Superheroes",
      slug: "manage-superheroes",
      purpose: "Create and update superhero profiles.",
      visibleContent: "A labeled profile form and a list of existing superheroes.",
      components: ["Heading", "Form", "Input", "Button", "Repeater"],
      dataBindings: [{ entityName: "Superhero", fieldKeys: ["superheroName", "alignment"], relationshipKeys: [] }],
      forms: [{ entityName: "Superhero", action: "create", fieldKeys: ["superheroName", "alignment"], submitLabel: "Save superhero" }],
      deleteActions: [],
      interactions: ["Submit the form to create a profile."],
    },
  ],
  entities: [
    {
      name: "Superhero",
      fields: [
        { key: "superheroId", label: "Superhero ID", type: "String", required: true, unique: true, primaryKey: true, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Internal key." },
        { key: "superheroCode", label: "Superhero Code", type: "String", required: true, unique: true, primaryKey: false, autoNumber: { enabled: true, prefix: "HERO-", suffix: "", startAt: 1 }, description: "System-assigned display code." },
        { key: "superheroName", label: "Superhero Name", type: "String", required: true, unique: false, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Public hero name." },
        { key: "alignment", label: "Alignment", type: "String", required: false, unique: false, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Hero alignment." },
      ],
    },
    {
      name: "Ability",
      fields: [
        { key: "abilityId", label: "Ability ID", type: "String", required: true, unique: true, primaryKey: true, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Internal key." },
        { key: "abilityName", label: "Ability Name", type: "String", required: true, unique: true, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Ability name." },
        { key: "classification", label: "Classification", type: "String", required: false, unique: false, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Ability category." },
      ],
    },
  ],
  relationships: [
    {
      name: "Superhero Abilities",
      sourceEntity: "Superhero",
      targetEntity: "Ability",
      type: "many-to-many",
      sourceFieldKey: "abilities",
      inverseFieldKey: "superheroes",
      meaning: "Track the abilities associated with each hero.",
    },
  ],
  crudWorkflows: ["Administrators create and update superhero profiles through Manage Superheroes."],
  businessRules: ["Superhero names are required."],
  searchAndSort: ["Directory results sort by superhero name."],
  searchDefinitions: [{ entityName: "Superhero", searchFieldKeys: ["superheroName"], filterFieldKeys: ["alignment"], sortFieldKeys: ["superheroName"] }],
  reportNotes: ["Show simple counts by alignment."],
  reports: [{ name: "Superheroes by alignment", entityName: "Superhero", fieldKeys: ["superheroName", "alignment"], groupByFieldKeys: ["alignment"] }],
  theme: "Use a clear, responsive interface with accessible contrast.",
  securityNotes: ["Only Administrators can access record management."],
  integrations: "None; no external integrations were requested.",
  acceptanceCriteria: ["Both entities and the exact declared relationship are generated.", "Role grants match the page matrix, and every page has useful content."],
  clarifications: [],
};

test("formats Superhero and Ability structured output into a valid, consistent BBP", () => {
  assert.doesNotThrow(() => z.toJSONSchema(generatedBlueprintDataSchema, { unrepresentable: "any" }));
  const parsed = generatedBlueprintDataSchema.parse(superheroAbilityData);
  assert.deepEqual(generatedBlueprintSemanticIssues(parsed), []);

  const markdown = formatGeneratedBlueprint(parsed);

  assert.equal(generatedBlueprintQualityIssues(markdown).length, 0, generatedBlueprintQualityIssues(markdown).join("\n"));
  assert.equal((markdown.match(/^### Entity: Superhero$/gm) ?? []).length, 1);
  assert.equal((markdown.match(/^### Entity: Ability$/gm) ?? []).length, 1);
  assert.equal((markdown.match(/^\| Field key \| Label \| Type \| Required \| Unique \| Primary key \| Auto-number \|$/gm) ?? []).length, 2);
  assert.equal(markdown.split("Kritix Sections may contain Grid, Stack, or Box, never Container; place Containers outside Sections.").length - 1, 1);
  assert.match(markdown, /\| Administrator \| Home \(`home`\), Superhero Directory \(`superhero-directory`\), Ability Library \(`ability-library`\), Manage Superheroes \(`manage-superheroes`\) \|/);
  assert.match(markdown, /\| Superhero Directory \| `superhero-directory` \| Administrator, Viewer \|/);
  assert.match(markdown, /`Superhero\.abilities`/);
  assert.match(markdown, /prefix=HERO-, suffix=, start=1/);
});

test("normalizes and validates generic same-entity one-to-many and many-to-many relationships", () => {
  const data = structuredClone(superheroAbilityData);
  data.pages.find((page) => page.slug === "superhero-directory")!.dataBindings[0]!.relationshipKeys = [];
  data.relationships = [
    {
      name: "Superhero peers",
      sourceEntity: "superhero",
      targetEntity: "SUPERHERO",
      type: "many-to-many",
      sourceFieldKey: "abilities",
      inverseFieldKey: "superheroes",
      meaning: "Superheroes may be connected as peers.",
    },
    {
      name: "Superhero hierarchy",
      sourceEntity: "Superhero",
      targetEntity: "Superhero",
      type: "one-to-many",
      sourceFieldKey: "reports",
      inverseFieldKey: "manager",
      meaning: "A superhero may manage multiple other superheroes.",
    },
  ];

  const normalized = normalizeGeneratedBlueprintData(generatedBlueprintDataSchema.parse(data), "Build a superhero app.");
  assert.deepEqual(generatedBlueprintSemanticIssues(normalized), []);
  assert.equal(normalized.relationships[0]?.targetEntity, "Superhero");
  assert.equal(normalized.clarifications.some((item) => item.includes("self-referential")), false);
  const markdown = formatGeneratedBlueprint(normalized);
  assert.equal(generatedBlueprintQualityIssues(markdown).length, 0, generatedBlueprintQualityIssues(markdown).join("\n"));
  assert.match(markdown, /\| Superhero peers \| Superhero \| Superhero \| many-to-many \| `abilities` \| `superheroes` \|/);
  assert.match(markdown, /\| Superhero hierarchy \| Superhero \| Superhero \| one-to-many \| `reports` \| `manager` \|/);

  const invalid = structuredClone(data);
  invalid.relationships[0]!.inverseFieldKey = "ABILITIES";
  assert.ok(generatedBlueprintSemanticIssues(generatedBlueprintDataSchema.parse(invalid)).some((issue) => issue.includes("distinct source and inverse field keys")));
  assert.match(markdown, /Multiple source records can relate to multiple target records/);
});

test("keeps unresolved requirements as explicit clarifications instead of inventing roles", () => {
  const blocked = generatedBlueprintDataSchema.parse({
    ...superheroAbilityData,
    roles: [],
    pages: [],
    entities: [],
    clarifications: ["Which roles should have access to management pages?"],
  });

  assert.deepEqual(generatedBlueprintSemanticIssues(blocked), []);
  assert.equal(blocked.clarifications.length, 1);
});

test("rejects undeclared grants, bindings, and editable internal fields rather than inventing access", () => {
  const validData = generatedBlueprintDataSchema.parse(superheroAbilityData);
  const badGrant = structuredClone(validData);
  const viewer = badGrant.roles.find((role) => role.name === "Viewer");
  assert.ok(viewer);
  viewer.pageSlugs.push("admin-only");
  assert.ok(generatedBlueprintSemanticIssues(generatedBlueprintDataSchema.parse(badGrant)).some((issue) => issue.includes('undeclared page slug "admin-only"')));

  const badBinding = structuredClone(validData);
  const home = badBinding.pages.find((page) => page.slug === "home");
  assert.ok(home);
  home.dataBindings[0]?.fieldKeys.push("unknownField");
  assert.ok(generatedBlueprintSemanticIssues(generatedBlueprintDataSchema.parse(badBinding)).some((issue) => issue.includes('undeclared field "Superhero.unknownField"')));

  const editableKey = structuredClone(validData);
  const managementPage = editableKey.pages.find((page) => page.slug === "manage-superheroes");
  assert.ok(managementPage);
  managementPage.forms[0]?.fieldKeys.push("superheroId");
  assert.ok(generatedBlueprintSemanticIssues(generatedBlueprintDataSchema.parse(editableKey)).some((issue) => issue.includes("cannot edit internal or auto-number field")));
});

test("repairs the reported Heroes/Hero Detail, Superhero.id, and Superhero.powers cases without dropping semantics", () => {
  const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
  const heroes = raw.pages.find((page) => page.slug === "superhero-directory");
  const heroDetail = raw.pages.find((page) => page.slug === "manage-superheroes");
  const superhero = raw.entities.find((entity) => entity.name === "Superhero");
  assert.ok(heroes);
  assert.ok(heroDetail);
  assert.ok(superhero);

  heroes.name = "Heroes";
  heroes.components = heroes.components.filter((component) => component !== "Heading");
  heroDetail.name = "Hero Detail";
  heroDetail.components = heroDetail.components.filter((component) => component !== "Heading");
  heroDetail.dataBindings[0]?.fieldKeys.push("powers");

  const id = superhero.fields.find((field) => field.key === "superheroId");
  const separateCode = superhero.fields.find((field) => field.key === "superheroCode");
  assert.ok(id);
  assert.ok(separateCode);
  id.key = "id";
  id.label = "ID";
  id.type = "Number";
  id.required = false;
  id.unique = false;
  id.primaryKey = true;
  id.autoNumber = { enabled: true, prefix: "", suffix: "", startAt: 1 };
  separateCode.autoNumber.enabled = false;
  separateCode.autoNumber.prefix = "";
  separateCode.autoNumber.suffix = "";

  const normalized = normalizeGeneratedBlueprintData(raw);
  assert.deepEqual(generatedBlueprintSemanticIssues(normalized), []);
  const markdown = formatGeneratedBlueprint(normalized);

  assert.deepEqual(generatedBlueprintQualityIssues(markdown), []);
  assert.match(markdown, /\| Heroes \| `superhero-directory` \|/);
  assert.match(markdown, /\| Hero Detail \| `manage-superheroes` \|/);
  assert.match(markdown, /`Heading`; `SearchField`/);
  assert.match(markdown, /`Superhero\.powers`/);
  assert.match(markdown, /\| `id` \| ID \| String \| Yes \| Yes \| No \| prefix=, suffix=, start=1 \|/);
  assert.match(markdown, /\| `superheroKey` \| Superhero Key \| String \| Yes \| Yes \| Yes \| No \|/);
  assert.match(markdown, /Added Superhero\.powers as an optional String field/);
  assert.match(markdown, /Kept Superhero\.id as a generated auto-number field/);
  assert.match(markdown, /Normalized Superhero\.id to a required, unique String/);
});

test("materializes explicit role-referenced pages for varied entity, page, and role names", () => {
  const cases = [
    { entityName: "Invoice", roleName: "Finance Operator", slug: "invoice-create", source: "Finance Operator can create invoices.", expectedPageName: "Add Invoice" },
    { entityName: "Garden Plot", roleName: "Land Steward", slug: "garden-plot-edit", source: "Land Steward may edit garden plots.", expectedPageName: "Edit Garden Plot" },
    { entityName: "Case File", roleName: "Review Coordinator", slug: "case-file-new", source: "Review Coordinator can create case files.", expectedPageName: "Add Case File" },
  ];

  for (const item of cases) {
    const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
    raw.roles = [{ name: item.roleName, description: `Manage ${item.entityName} records.`, pageSlugs: [item.slug] }];
    raw.pages = [];
    raw.entities = [{
      name: item.entityName,
      fields: [
        { key: "recordKey", label: "Record Key", type: "String", required: true, unique: true, primaryKey: true, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Internal key." },
        { key: "title", label: "Title", type: "String", required: true, unique: false, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Record title." },
      ],
    }];
    raw.relationships = [];
    raw.searchDefinitions = [];
    raw.reports = [];

    const normalized = normalizeGeneratedBlueprintData(raw, item.source);
    assert.deepEqual(normalized.clarifications, [], item.slug);
    assert.deepEqual(generatedBlueprintSemanticIssues(normalized), [], item.slug);
    assert.equal(normalized.pages.length, 1, item.slug);
    assert.equal(normalized.pages[0]?.name, item.expectedPageName, item.slug);
    assert.equal(normalized.pages[0]?.slug, item.slug, item.slug);
    assert.equal(normalized.pages[0]?.dataBindings[0]?.entityName, item.entityName, item.slug);

    const markdown = formatGeneratedBlueprint(normalized);
    assert.deepEqual(generatedBlueprintQualityIssues(markdown), [], item.slug);
    assert.ok(markdown.includes(`| ${item.roleName} | ${item.expectedPageName} (\`${item.slug}\`) |`), item.slug);
  }
});

test("keeps a valid self-referential relationship without inventing another entity", () => {
  const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
  raw.relationships = [{
    name: "Hierarchy",
    sourceEntity: "Department",
    targetEntity: "Department",
    type: "one-to-many",
    sourceFieldKey: "subdepartments",
    inverseFieldKey: "parentDepartment",
    meaning: "A department may contain subordinate departments.",
  }];
  raw.entities = [{
    name: "Department",
    fields: [
      { key: "departmentId", label: "Department ID", type: "String", required: true, unique: true, primaryKey: true, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Internal key." },
      { key: "departmentName", label: "Department Name", type: "String", required: true, unique: false, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Department name." },
    ],
  }];

  const normalized = normalizeGeneratedBlueprintData(raw);

  assert.equal(normalized.clarifications.some((item) => item.includes("self-referential")), false);
  assert.equal(normalized.relationships[0]?.sourceEntity, "Department");
  assert.equal(normalized.relationships[0]?.targetEntity, "Department");
  assert.doesNotMatch(normalized.assumptions.join(" "), /target|entity/i);
});

test("clarifies unsupported page intent without treating a self-relationship as ambiguous", () => {
  const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
  raw.roles = [
    { name: "Database Administrator", description: "Manage application records.", pageSlugs: ["admin-dashboard", "data-import"] },
    { name: "Content Curator", description: "Create and edit superhero records.", pageSlugs: ["hero-add", "hero-edit"] },
  ];
  raw.pages = [];
  raw.entities.push({
    name: "Organization",
    fields: [
      { key: "organizationId", label: "Organization ID", type: "String", required: true, unique: true, primaryKey: true, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Internal key." },
      { key: "organizationName", label: "Organization Name", type: "String", required: true, unique: false, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Organization name." },
    ],
  });
  raw.relationships[0]!.targetEntity = "Superhero";
  raw.relationships[0]!.name = "AffiliatedWith";
  raw.relationships[0]!.meaning = "A Superhero is affiliated with a related record.";

  const normalized = normalizeGeneratedBlueprintData(
    raw,
    "Database Administrator can access the admin dashboard and import data. Content Curator can add and edit heroes.",
  );

  assert.equal(normalized.clarifications.length, 1);
  assert.match(normalized.clarifications[0]!, /data-import/);
  assert.doesNotMatch(normalized.clarifications.join(" "), /AffiliatedWith/);
  assert.equal(normalized.relationships[0]?.targetEntity, "Superhero");
  assert.deepEqual(normalized.pages.map((page) => page.slug).sort(), ["admin-dashboard", "hero-add", "hero-edit"]);
});

test("does not create a page for a role grant that the source description denies", () => {
  const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
  raw.roles = [{ name: "Content Curator", description: "Curate hero records.", pageSlugs: ["hero-add"] }];
  raw.pages = [];

  const normalized = normalizeGeneratedBlueprintData(raw, "Content Curator cannot access hero-add.");

  assert.equal(normalized.pages.length, 0);
  assert.equal(normalized.clarifications.length, 1);
  assert.match(normalized.clarifications[0]!, /does not confirm the "hero-add" page grant/);
});

test("canonicalizes a unique role-slug alias to its declared page without adding a grant", () => {
  const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
  const managementPage = raw.pages.find((page) => page.slug === "manage-superheroes");
  assert.ok(managementPage);
  managementPage.name = "Add Superhero";
  managementPage.slug = "create-superhero";
  const administrator = raw.roles.find((role) => role.name === "Administrator");
  assert.ok(administrator);
  administrator.pageSlugs = administrator.pageSlugs.map((pageSlug) => pageSlug === "manage-superheroes" ? "hero-add" : pageSlug);

  const normalized = normalizeGeneratedBlueprintData(raw);

  assert.deepEqual(normalized.clarifications, []);
  const normalizedAdministrator = normalized.roles.find((role) => role.name === "Administrator");
  assert.ok(normalizedAdministrator?.pageSlugs.includes("create-superhero"));
  assert.ok(!normalizedAdministrator?.pageSlugs.includes("hero-add"));
  assert.equal(normalized.pages.length, raw.pages.length);
  assert.deepEqual(generatedBlueprintSemanticIssues(normalized), []);
});

test("promotes ordinary fields and page bindings that duplicate declared relationship keys", () => {
  const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
  const superhero = raw.entities.find((entity) => entity.name === "Superhero");
  const ability = raw.entities.find((entity) => entity.name === "Ability");
  assert.ok(superhero);
  assert.ok(ability);
  superhero.fields.push({
    key: "abilities",
    label: "Abilities",
    type: "String",
    required: false,
    unique: false,
    primaryKey: false,
    autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 },
    description: "Duplicated relation placeholder",
  });
  const home = raw.pages.find((page) => page.slug === "home");
  const manage = raw.pages.find((page) => page.slug === "manage-superheroes");
  assert.ok(home);
  assert.ok(manage);
  home.dataBindings[0]!.fieldKeys.push("abilities");
  manage.forms[0]!.fieldKeys.push("abilities", "superheroId");
  manage.components = manage.components.filter((component) => component !== "Form");

  const normalized = normalizeGeneratedBlueprintData(raw);

  assert.deepEqual(generatedBlueprintSemanticIssues(normalized), []);
  const markdown = formatGeneratedBlueprint(normalized);
  assert.deepEqual(generatedBlueprintQualityIssues(markdown), []);
  const normalizedHero = normalized.entities.find((entity) => entity.name === "Superhero");
  assert.equal(normalizedHero?.fields.some((field) => field.key === "abilities"), false);
  const normalizedHome = normalized.pages.find((page) => page.slug === "home");
  assert.equal(normalizedHome?.dataBindings[0]?.relationshipKeys.includes("abilities"), true);
  assert.equal(normalizedHome?.dataBindings[0]?.fieldKeys.includes("abilities"), false);
  const normalizedManage = normalized.pages.find((page) => page.slug === "manage-superheroes");
  assert.equal(normalizedManage?.forms[0]?.fieldKeys.includes("superheroId"), false);
  assert.equal(normalizedManage?.components.includes("Form"), true);
});

test("reconciles undeclared, aliased, and self-plural relationshipKeys in page bindings", () => {
  const raw = structuredClone(generatedBlueprintDataSchema.parse(superheroAbilityData));
  raw.entities.push({
    name: "Team",
    fields: [
      { key: "teamId", label: "Team ID", type: "String", required: true, unique: true, primaryKey: true, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Internal key." },
      { key: "teamName", label: "Team Name", type: "String", required: true, unique: true, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Team name." },
    ],
  });
  const home = raw.pages.find((page) => page.slug === "home");
  const abilityPage = raw.pages.find((page) => page.slug === "ability-library");
  assert.ok(home);
  assert.ok(abilityPage);
  // Hero -> Team is undeclared in relationships, Hero -> Ability already exists as "abilities"
  home.dataBindings[0]!.relationshipKeys.push("team", "ability");
  // Hallucinated self-plural key "Ability.abilities" -> wait "ability" vs "abilities" (Hero has abilities, Ability has superheroes; "abilityItems" or "ability" self-plural)
  abilityPage.dataBindings[0]!.relationshipKeys.push("ability");

  const normalized = normalizeGeneratedBlueprintData(raw);

  assert.deepEqual(generatedBlueprintSemanticIssues(normalized), []);
  const markdown = formatGeneratedBlueprint(normalized);
  assert.deepEqual(generatedBlueprintQualityIssues(markdown), []);
  const normalizedHome = normalized.pages.find((page) => page.slug === "home");
  assert.equal(normalizedHome?.dataBindings[0]?.relationshipKeys.includes("team"), true);
  assert.equal(normalizedHome?.dataBindings[0]?.relationshipKeys.includes("abilities"), true);
  const normalizedAbility = normalized.pages.find((page) => page.slug === "ability-library");
  assert.equal(normalizedAbility?.dataBindings[0]?.relationshipKeys.includes("ability"), false);
});
