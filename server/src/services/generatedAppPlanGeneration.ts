import type { AppGenerationSpecification } from "@kritix/shared";

export const maximumGeneratedAppPlanTokens = 8_000;

export function generatedAppPlanTokenBudget(requirements: Pick<
  AppGenerationSpecification,
  "pages" | "features" | "roles" | "dataRequirements"
> & { description?: string }): number {
  const descriptionTokens = Math.ceil((requirements.description?.length ?? 0) / 4);
  const estimatedTokens = 2_500
    + requirements.pages.length * 600
    + requirements.features.length * 140
    + requirements.roles.length * 180
    + Math.ceil(requirements.dataRequirements.length / 120)
    + descriptionTokens;
  return Math.min(maximumGeneratedAppPlanTokens, Math.max(4_000, estimatedTokens));
}
