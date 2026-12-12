import assert from "node:assert/strict";
import test from "node:test";
import { generatedAppPlanSchema, type GeneratedAppPlan } from "@kritix/shared";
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
