import { normalizeAppAstHierarchy } from "@kritix/shared";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeGeneratedPlanHierarchy(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.pages)) return value;
  return {
    ...value,
    pages: value.pages.map((page) => {
      if (!isRecord(page) || !isRecord(page.ast) || !Array.isArray(page.ast.root)) return page;
      return {
        ...page,
        ast: normalizeAppAstHierarchy(page.ast),
      };
    }),
  };
}
