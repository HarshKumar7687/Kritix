import { randomUUID } from "node:crypto";

const generatedPageLayoutOnlyTypes = new Set([
  "Box", "Section", "Container", "Stack", "Grid", "Card", "Carousel", "Accordion",
  "Form", "Repeater", "Navbar", "Footer", "Divider", "Spacer",
]);
const visibleHeroProps = ["title", "description", "eyebrow", "actionText"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasVisiblePageContent(nodes: unknown[]): boolean {
  const pending = [...nodes];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isRecord(node)) continue;
    if (node.type === "Hero" &&
      !visibleHeroProps.some((key) => typeof node.props === "object" && node.props !== null &&
        typeof (node.props as Record<string, unknown>)[key] === "string" &&
        ((node.props as Record<string, string>)[key]!.trim().length > 0))) {
      if (Array.isArray(node.children)) pending.push(...node.children);
      continue;
    }
    if (typeof node.type === "string" && !generatedPageLayoutOnlyTypes.has(node.type)) return true;
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
  return false;
}

function createUniqueId(existing: Set<string>): string {
  let id = randomUUID();
  while (existing.has(id)) id = randomUUID();
  existing.add(id);
  return id;
}

function addVisiblePageFallback(page: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(page.ast) || !Array.isArray(page.ast.root) || hasVisiblePageContent(page.ast.root)) return page;
  if (page.ast.root.length > 498) return page;

  const existingIds = new Set<string>();
  const pending = [...page.ast.root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isRecord(node)) continue;
    if (typeof node.id === "string") existingIds.add(node.id);
    if (Array.isArray(node.children)) pending.push(...node.children);
  }

  const pageName = typeof page.name === "string" && page.name.trim() ? page.name.trim() : "This page";
  return {
    ...page,
    ast: {
      ...page.ast,
      root: [
        ...page.ast.root,
        { id: createUniqueId(existingIds), type: "Heading", props: { text: pageName } },
        {
          id: createUniqueId(existingIds),
          type: "Text",
          props: { text: `Welcome to ${pageName}. Add page-specific content in the editor to complete this view.` },
        },
      ],
    },
  };
}

export function normalizeGeneratedPlanDefaults(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const entities = Array.isArray(value.entities)
    ? value.entities.map((entity) => {
      if (!isRecord(entity) || !Array.isArray(entity.fields)) return entity;
      return {
        ...entity,
        fields: entity.fields.map((field) => {
          if (!isRecord(field) || !isRecord(field.autoNumber) || field.type !== "String") return field;
          return { ...field, required: true, unique: true };
        }),
      };
    })
    : value.entities;
  const pages = Array.isArray(value.pages)
    ? value.pages.map((page) => isRecord(page) ? addVisiblePageFallback(page) : page)
    : value.pages;

  if (entities === value.entities && pages === value.pages) return value;
  return { ...value, entities, pages };
}
