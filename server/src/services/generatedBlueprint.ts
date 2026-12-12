export function generatedBlueprintIsComplete(blueprint: string, doneReason?: string): boolean {
  if (doneReason === "length") return false;

  const acceptanceCriteria = /^#{1,6}\s*(?:\d+(?:\.\d+)*\.?\s*)?acceptance criteria\b.*$/im.exec(blueprint);
  if (!acceptanceCriteria || acceptanceCriteria.index === undefined) return false;

  const sectionEnd = acceptanceCriteria.index + acceptanceCriteria[0].length;
  return blueprint.slice(sectionEnd).trim().length >= 40;
}
