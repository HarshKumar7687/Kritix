import assert from "node:assert/strict";
import test from "node:test";
import { generatedAppPlanTokenBudget, maximumGeneratedAppPlanTokens } from "./generatedAppPlanGeneration.js";

test("caps the manual plan completion budget to a bounded size below the former 12k limit", () => {
  const typicalManualRequest = {
    pages: ["Villains", "Mission Reports", "Power Rankings", "Settings"],
    features: ["villain directory", "mission analytics", "leaderboard", "search", "notifications"],
    roles: ["Admin", "Team Leader", "Superhero", "Mission Coordinator"],
    dataRequirements: "Superhero, Ability, Mission, Team and their relationships.".repeat(15),
  };
  const budget = generatedAppPlanTokenBudget(typicalManualRequest);
  assert.ok(budget >= 4_000);
  assert.ok(budget < 12_000);
  assert.ok(budget <= maximumGeneratedAppPlanTokens);
});

test("scales the token budget with requested plan complexity but enforces a hard maximum", () => {
  const small = generatedAppPlanTokenBudget({ pages: [], features: [], roles: [], dataRequirements: "" });
  const larger = generatedAppPlanTokenBudget({
    pages: Array.from({ length: 10 }, (_, index) => `Page ${index}`),
    features: Array.from({ length: 10 }, (_, index) => `Feature ${index}`),
    roles: Array.from({ length: 10 }, (_, index) => `Role ${index}`),
    dataRequirements: "x".repeat(12_000),
  });
  assert.ok(larger > small);
  assert.equal(larger, maximumGeneratedAppPlanTokens);
});
