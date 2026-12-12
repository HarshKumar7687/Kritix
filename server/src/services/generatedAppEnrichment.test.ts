import assert from "node:assert/strict";
import test from "node:test";
import { generatedAppPlanSchema, type GeneratedAppPlan } from "@kritix/shared";
import { formatGeneratedBlueprint, generatedBlueprintDataSchema } from "./blueprintGeneration.js";
import { generatedBlueprintQualityIssues } from "./blueprintQuality.js";
import { DEFAULT_GENERATED_APP_USER_PASSWORD, enrichGeneratedAppPlanResources } from "./generatedAppEnrichment.js";
import { generatedAppPlanTokenBudget, maximumGeneratedAppPlanTokens } from "./generatedAppPlanGeneration.js";
import { validateOrRepairGeneratedAppPlan } from "./generatedAppPlanRepair.js";

function basePlan(): GeneratedAppPlan {
  return {
    summary: "Employee leave and directory app.",
    entities: [
      {
        name: "Employee",
        primaryKey: { name: "employeeId", type: "String" },
        fields: [
          { name: "fullName", label: "Full Name", type: "String", required: true, unique: false },
          { name: "email", label: "Work Email", type: "Email", required: true, unique: true },
        ],
      },
      {
        name: "LeaveRequest",
        primaryKey: { name: "requestId", type: "String" },
        fields: [
          { name: "reason", label: "Reason", type: "String", required: true, unique: false },
        ],
      },
    ],
    relationships: [],
    pages: [
      {
        id: "home",
        name: "Home",
        slug: "home",
        ast: {
          schemaVersion: 1,
          root: [
            { id: "16888896-8896-4444-8888-000000000001", type: "Heading", props: { text: "Employee Hub" } },
          ],
        },
      },
      {
        id: "leave-requests",
        name: "Leave Requests",
        slug: "leave-requests",
        ast: {
          schemaVersion: 1,
          root: [
            { id: "16888896-8896-4444-8888-000000000002", type: "Heading", props: { text: "Leave Requests" } },
            {
              id: "16888896-8896-4444-8888-000000000003",
              type: "Form",
              props: {},
              dataAction: { entityName: "LeaveRequest", action: "create" },
              children: [
                { id: "16888896-8896-4444-8888-000000000004", type: "Input", props: { name: "reason", label: "Reason" } },
              ],
            },
          ],
        },
      },
    ],
    roles: [],
  };
}

test("enrichGeneratedAppPlanResources provisions roles, data permissions, workflows, and app users with default password 12345", () => {
  assert.equal(DEFAULT_GENERATED_APP_USER_PASSWORD, "12345");

  const enriched = enrichGeneratedAppPlanResources(basePlan(), {
    appName: "Employee Hub",
  });

  const parsed = generatedAppPlanSchema.safeParse(enriched);
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.issues.map((i) => i.message).join("; "));
  assert.ok(enriched.roles.length >= 2);
  assert.equal(enriched.dataPermissions.length, enriched.roles.length * enriched.entities.length);
  assert.ok(enriched.workflows.some((workflow) => workflow.entityName === "Employee" && workflow.event === "created"));
  assert.ok(enriched.workflows.some((workflow) => workflow.entityName === "LeaveRequest" && workflow.event === "updated"));
  assert.ok(enriched.users.length >= enriched.roles.length);
  for (const role of enriched.roles) {
    assert.ok(enriched.users.some((user) => user.roleNames.includes(role.name)));
  }
});

test("generatedAppPlanTokenBudget allocates full budget for BBP uploads with large description", () => {
  const bbpBudget = generatedAppPlanTokenBudget({
    pages: [],
    features: [],
    roles: [],
    dataRequirements: "",
    description: "x".repeat(24_000),
  });
  assert.equal(bbpBudget, maximumGeneratedAppPlanTokens);
});

test("validateOrRepairGeneratedAppPlan repairs non-UUID node IDs, entity plurality, and empty create Forms without extra repair calls", async () => {
  const raw = basePlan();
  raw.pages[0]!.ast.root = [
    { id: "not-a-uuid", type: "Heading", props: { text: "Home" } },
    { id: "not-a-uuid", type: "Repeater", props: {}, dataBinding: { mode: "collection", entityName: "employees" } },
  ];
  raw.pages[1]!.ast.root = [
    { id: "heading-1", type: "Heading", props: { text: "Leave Requests" } },
    {
      id: "form-1",
      type: "Form",
      props: {},
      dataAction: { entityName: "leaverequests", action: "create" },
      children: [],
    },
  ];
  raw.roles = [{ name: "Admin", pages: ["home", "leave-requests"] }];

  let repairCalls = 0;
  const result = await validateOrRepairGeneratedAppPlan(raw, async () => {
    repairCalls += 1;
    return raw;
  });

  assert.equal(repairCalls, 0);
  assert.equal(result.pages[0]!.ast.root[1]!.dataBinding?.entityName, "Employee");
  assert.equal(result.pages[1]!.ast.root[1]!.dataAction?.entityName, "LeaveRequest");
  assert.ok((result.pages[1]!.ast.root[1]!.children?.length ?? 0) >= 2);
});

test("sanitizes invalid dataPermission fields, malformed user emails, and relationship entity plurality", async () => {
  const raw = {
    ...basePlan(),
    roles: [{ name: "Admin", pages: ["home", "leave-requests"] }],
    relationships: [
      {
        name: "Employee Leave",
        sourceEntity: "employees",
        targetEntity: "LeaveRequests",
        type: "one-to-many",
        fieldName: "leaveRequests",
      },
    ],
    dataPermissions: [
      {
        roleName: "admin",
        entityName: "employees",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
        ownRecordsOnly: true,
        ownerField: "nonexistentField",
        readFields: ["fullName", "ghostField"],
        writeFields: ["fullName", "ghostField"],
      },
    ],
    users: [
      { name: "Bad User", email: "not-an-email", roleNames: ["admin"] },
      { name: "Good Admin", email: "admin@peoplehub.app", roleNames: ["admin"] },
    ],
  };

  let repairCalls = 0;
  const result = await validateOrRepairGeneratedAppPlan(raw, async () => {
    repairCalls += 1;
    return raw;
  });

  assert.equal(repairCalls, 0);
  assert.equal(result.relationships[0]!.sourceEntity, "Employee");
  assert.equal(result.relationships[0]!.targetEntity, "LeaveRequest");
  assert.equal(result.dataPermissions?.[0]?.ownerField, undefined);
  assert.deepEqual(result.dataPermissions?.[0]?.readFields, ["fullName"]);
  assert.deepEqual(result.users?.length, 1);
  assert.equal(result.users?.[0]?.email, "admin@peoplehub.app");
});

test("formatGeneratedBlueprint strips stray backticks in detail text and pairs cleanly with BBP role-grant repair", async () => {
  const bbpData = generatedBlueprintDataSchema.parse({
    appName: "PeopleHub",
    overview: "Employee directory and leave portal.",
    goals: ["Track employees and leave requests."],
    assumptions: ["Admin manages all pages."],
    roles: [
      { name: "Admin", description: "Full access.", pageSlugs: ["home", "employees"] },
    ],
    pages: [
      {
        name: "Home",
        slug: "home",
        purpose: "Welcome dashboard.",
        visibleContent: "Shows welcome `greeting` and summary.",
        components: ["Heading", "Text"],
        dataBindings: [],
        forms: [],
        deleteActions: [],
        interactions: ["Navigate via `menu`."],
      },
      {
        name: "Employees",
        slug: "employees",
        purpose: "Manage employees.",
        visibleContent: "Shows employee list and form.",
        components: ["Heading", "Repeater", "Form", "Input", "Button"],
        dataBindings: [{ entityName: "Employee", fieldKeys: ["fullName"], relationshipKeys: [] }],
        forms: [{ entityName: "Employee", action: "create", fieldKeys: ["fullName"], submitLabel: "Save" }],
        deleteActions: [],
        interactions: [],
      },
    ],
    entities: [
      {
        name: "Employee",
        fields: [
          { key: "employeeKey", label: "Employee Key", type: "String", required: true, unique: true, primaryKey: true, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Internal key." },
          { key: "fullName", label: "Full Name", type: "String", required: true, unique: false, primaryKey: false, autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 }, description: "Employee full name." },
        ],
      },
    ],
    relationships: [],
    crudWorkflows: ["Notify Admin when Employee is created."],
    businessRules: ["Full name is required."],
    searchAndSort: ["Search by fullName."],
    searchDefinitions: [{ entityName: "Employee", searchFieldKeys: ["fullName"], filterFieldKeys: [], sortFieldKeys: ["fullName"] }],
    reportNotes: ["Count employees."],
    reports: [],
    theme: "Modern frosted glass.",
    securityNotes: ["Admin manages all data."],
    integrations: "None.",
    acceptanceCriteria: ["Admin can create employees."],
    clarifications: [],
  });

  const markdown = formatGeneratedBlueprint(bbpData);
  assert.deepEqual(generatedBlueprintQualityIssues(markdown), []);

  // Simulate an app plan missing the "employees" page from candidate, relying on the BBP role matrix to restore it.
  const candidate = {
    ...basePlan(),
    pages: [basePlan().pages[0]!],
    roles: [{ name: "Admin", pages: ["home", "employees"] }],
  };
  const repaired = await validateOrRepairGeneratedAppPlan(
    candidate,
    async () => candidate,
    { description: markdown },
  );
  assert.deepEqual(repaired.pages.map((p) => p.slug), ["home", "employees"]);
});
