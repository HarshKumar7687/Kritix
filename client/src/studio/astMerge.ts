import { appAstSchema, type AppAst, type ComponentNode } from "@kritix/shared";

function countNodes(nodes: ComponentNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countNodes(node.children ?? []), 0);
}

function collectNodeIds(nodes: ComponentNode[], ids = new Set<string>()): Set<string> {
  for (const node of nodes) {
    ids.add(node.id);
    collectNodeIds(node.children ?? [], ids);
  }
  return ids;
}

function takeNewNode(node: ComponentNode, knownIds: Set<string>): ComponentNode | undefined {
  if (knownIds.has(node.id)) return undefined;
  knownIds.add(node.id);
  if (!node.children) return node;
  const children = node.children
    .map((child) => takeNewNode(child, knownIds))
    .filter((child): child is ComponentNode => child !== undefined);
  return { ...node, children };
}

function structurallyEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeObjectField(current: unknown, baseline: unknown, generated: unknown): { value: Record<string, unknown>; changes: number } {
  const currentObject = isRecord(current) ? current : {};
  const baselineObject = isRecord(baseline) ? baseline : {};
  const generatedObject = isRecord(generated) ? generated : {};
  const value = { ...currentObject };
  let changes = 0;

  for (const key of new Set([...Object.keys(baselineObject), ...Object.keys(generatedObject)])) {
    const baselineHasKey = Object.hasOwn(baselineObject, key);
    const generatedHasKey = Object.hasOwn(generatedObject, key);
    const currentHasKey = Object.hasOwn(currentObject, key);
    const baselineValue = baselineObject[key];
    const generatedValue = generatedObject[key];
    const currentValue = currentObject[key];
    if (baselineHasKey === generatedHasKey && structurallyEqual(baselineValue, generatedValue)) continue;
    if (currentHasKey === generatedHasKey && structurallyEqual(currentValue, generatedValue)) continue;
    if (currentHasKey !== baselineHasKey || !structurallyEqual(currentValue, baselineValue)) continue;

    if (generatedHasKey) value[key] = generatedValue;
    else delete value[key];
    changes += 1;
  }

  return { value, changes };
}

function mergeNodeLists(
  current: ComponentNode[],
  baseline: ComponentNode[],
  generated: ComponentNode[],
  baselineIds: Set<string>,
  knownIds: Set<string>,
): { nodes: ComponentNode[]; changes: number } {
  const nodes = [...current];
  const baselineById = new Map(baseline.map((node) => [node.id, node]));
  let changes = 0;

  for (const generatedNode of generated) {
    const baseNode = baselineById.get(generatedNode.id);
    const currentIndex = nodes.findIndex((node) => node.id === generatedNode.id);

    if (!baseNode) {
      if (currentIndex < 0 && !baselineIds.has(generatedNode.id)) {
        const newNode = takeNewNode(generatedNode, knownIds);
        if (newNode) {
          nodes.push(newNode);
          changes += countNodes([newNode]);
        }
      }
      continue;
    }

    if (currentIndex < 0) continue;
    const currentNode = nodes[currentIndex];
    if (!currentNode) continue;
    const result = mergeExistingNode(currentNode, baseNode, generatedNode, baselineIds, knownIds);
    if (result.changes > 0) {
      nodes[currentIndex] = result.node;
      changes += result.changes;
    }
  }

  return { nodes, changes };
}

function mergeExistingNode(
  current: ComponentNode,
  baseline: ComponentNode,
  generated: ComponentNode,
  baselineIds: Set<string>,
  knownIds: Set<string>,
): { node: ComponentNode; changes: number } {
  let node = current;
  let changes = 0;
  if (current.type === baseline.type && generated.type !== baseline.type) {
    node = { ...current, type: generated.type };
    changes += 1;
  }

  const objectFields = ["props", "style", "animation", "dataBinding", "dataAction"] as const;
  for (const field of objectFields) {
    const merged = mergeObjectField(current[field], baseline[field], generated[field]);
    if (merged.changes === 0) continue;
    if (node === current) node = { ...current };
    if (field !== "props" && !Object.hasOwn(generated, field) && Object.keys(merged.value).length === 0) {
      delete node[field];
    } else {
      Object.assign(node, { [field]: merged.value });
    }
    changes += merged.changes;
  }

  const childResult = mergeNodeLists(current.children ?? [], baseline.children ?? [], generated.children ?? [], baselineIds, knownIds);
  if (childResult.changes > 0) {
    if (node === current) node = { ...current };
    node.children = childResult.nodes;
    changes += childResult.changes;
  }

  return { node, changes };
}

export function parseGeneratedAst(content: string): AppAst {
  const trimmed = content.trim();
  const candidates = [trimmed];
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) candidates.push(fenced[1]);
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(trimmed.slice(firstBrace, lastBrace + 1));

  for (const candidate of new Set(candidates)) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      const result = appAstSchema.safeParse(parsed);
      if (result.success) return result.data;
    } catch {
      // Try the next common JSON presentation before reporting a validation error.
    }
  }

  throw new Error("The response does not contain a valid Kritix app AST. Ask the co-pilot to regenerate it as JSON.");
}

export function mergeGeneratedAst(current: AppAst, baseline: AppAst, generated: AppAst): { ast: AppAst; changes: number } {
  const currentAst = appAstSchema.parse(current);
  const baselineAst = appAstSchema.parse(baseline);
  const generatedAst = appAstSchema.parse(generated);
  const baselineIds = collectNodeIds(baselineAst.root);
  const knownIds = collectNodeIds(currentAst.root, new Set(baselineIds));
  const merged = mergeNodeLists(currentAst.root, baselineAst.root, generatedAst.root, baselineIds, knownIds);
  const ast = appAstSchema.parse({ schemaVersion: 1, root: merged.nodes });
  return {
    ast,
    changes: merged.changes,
  };
}
