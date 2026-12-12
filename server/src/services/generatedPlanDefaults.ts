import { randomUUID } from "node:crypto";

const generatedPageLayoutOnlyTypes = new Set([
  "Box", "Section", "Container", "Stack", "Grid", "Card", "Carousel", "Accordion",
  "Form", "Repeater", "Navbar", "Footer", "Divider", "Spacer",
]);
const generatedActionComponentTypes = new Set(["Form", "Button"]);
const generatedCollectionBindingTypes = new Set(["Repeater", "Chart", "Grid", "List", "Table", "Timeline", "FeatureList", "MetricGrid"]);
const generatedEditableFormFieldTypes = new Set(["Input", "Textarea", "Select", "Checkbox", "Toggle", "RadioGroup"]);
const visibleHeroProps = ["title", "description", "eyebrow", "actionText"];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function singularizeVariants(value: string): string[] {
  const lower = value.trim().toLowerCase();
  const variants = [lower];
  if (lower.endsWith("ies") && lower.length > 4) variants.push(`${lower.slice(0, -3)}y`);
  if (lower.endsWith("es") && lower.length > 3) variants.push(lower.slice(0, -2));
  if (lower.endsWith("s") && lower.length > 2) variants.push(lower.slice(0, -1));
  return variants;
}

function resolveEntityName(candidate: unknown, entitiesByKey: Map<string, string>): string | undefined {
  if (typeof candidate !== "string") return undefined;
  for (const variant of singularizeVariants(candidate)) {
    const match = entitiesByKey.get(variant);
    if (match) return match;
  }
  return undefined;
}

function resolveRoleName(candidate: unknown, rolesByKey: Map<string, string>): string | undefined {
  if (typeof candidate !== "string") return undefined;
  return rolesByKey.get(candidate.trim().toLowerCase());
}

function hasEditableChild(nodes: unknown[]): boolean {
  return nodes.some((node) =>
    isRecord(node) && (
      (typeof node.type === "string" && generatedEditableFormFieldTypes.has(node.type)) ||
      (Array.isArray(node.children) && hasEditableChild(node.children))
    ),
  );
}

function defaultFormFieldsForEntity(entity: Record<string, unknown>, existingIds: Set<string>): unknown[] {
  const fields = Array.isArray(entity.fields) ? entity.fields.filter(isRecord) : [];
  const editable = fields
    .filter((field) => !isRecord(field.autoNumber) && typeof field.name === "string")
    .slice(0, 6);
  const inputs: unknown[] = editable.map((field) => ({
    id: createUniqueId(existingIds),
    type: "Input",
    props: {
      name: String(field.name),
      label: typeof field.label === "string" && field.label.trim() ? field.label.trim() : String(field.name),
      type: field.type === "Email" ? "email" : field.type === "Number" ? "number" : field.type === "Date" ? "date" : "text",
      required: Boolean(field.required),
    },
  }));
  if (inputs.length === 0) {
    inputs.push({
      id: createUniqueId(existingIds),
      type: "Input",
      props: { name: "name", label: "Name", type: "text", required: true },
    });
  }
  inputs.push({
    id: createUniqueId(existingIds),
    type: "Button",
    props: { text: "Submit", type: "submit" },
  });
  return inputs;
}

function repairPageNodes(
  nodes: unknown[],
  entitiesByKey: Map<string, string>,
  entitiesByName: Map<string, Record<string, unknown>>,
  existingIds: Set<string>,
): unknown[] {
  return nodes.map((rawNode) => {
    if (!isRecord(rawNode)) return rawNode;
    let id = typeof rawNode.id === "string" && uuidPattern.test(rawNode.id) ? rawNode.id : "";
    if (!id || existingIds.has(id)) {
      id = createUniqueId(existingIds);
    } else {
      existingIds.add(id);
    }

    const next: Record<string, unknown> = { ...rawNode, id };
    if (isRecord(rawNode.dataBinding)) {
      const resolvedEntity = resolveEntityName(rawNode.dataBinding.entityName, entitiesByKey);
      if (resolvedEntity) {
        next.dataBinding = { ...rawNode.dataBinding, entityName: resolvedEntity };
      }
      const mode = (next.dataBinding as Record<string, unknown>).mode;
      const hasField = Boolean((next.dataBinding as Record<string, unknown>).field || (next.dataBinding as Record<string, unknown>).targetProp);
      if (mode === "collection" && !hasField && typeof rawNode.type === "string" && !generatedCollectionBindingTypes.has(rawNode.type)) {
        delete next.dataBinding;
      }
    }
    if (isRecord(rawNode.dataAction)) {
      if (typeof rawNode.type === "string" && !generatedActionComponentTypes.has(rawNode.type)) {
        delete next.dataAction;
      } else {
        const resolvedEntity = resolveEntityName(rawNode.dataAction.entityName, entitiesByKey);
        if (resolvedEntity) {
          next.dataAction = { ...rawNode.dataAction, entityName: resolvedEntity };
        }
      }
    }

    const children = Array.isArray(rawNode.children)
      ? repairPageNodes(rawNode.children, entitiesByKey, entitiesByName, existingIds)
      : undefined;

    if (
      rawNode.type === "Form" &&
      isRecord(next.dataAction) &&
      (next.dataAction.action === "create" || next.dataAction.action === "update") &&
      !hasEditableChild(children ?? [])
    ) {
      const entity = typeof next.dataAction.entityName === "string" ? entitiesByName.get(next.dataAction.entityName) : undefined;
      if (entity) {
        next.children = [...(children ?? []), ...defaultFormFieldsForEntity(entity, existingIds)];
        return next;
      }
    }
    if (children !== undefined) next.children = children;
    return next;
  });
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
  const entitiesByKey = new Map<string, string>();
  const entitiesByName = new Map<string, Record<string, unknown>>();
  const entityFieldsByName = new Map<string, Set<string>>();
  if (Array.isArray(entities)) {
    for (const entity of entities) {
      if (!isRecord(entity) || typeof entity.name !== "string") continue;
      const trimmed = entity.name.trim();
      entitiesByName.set(trimmed, entity);
      const fieldSet = new Set<string>();
      if (isRecord(entity.primaryKey) && typeof entity.primaryKey.name === "string") {
        fieldSet.add(entity.primaryKey.name);
      }
      if (Array.isArray(entity.fields)) {
        for (const field of entity.fields) {
          if (isRecord(field) && typeof field.name === "string") fieldSet.add(field.name);
        }
      }
      entityFieldsByName.set(trimmed, fieldSet);
      for (const variant of singularizeVariants(trimmed)) {
        if (!entitiesByKey.has(variant)) entitiesByKey.set(variant, trimmed);
      }
    }
  }
  const rolesByKey = new Map<string, string>();
  if (Array.isArray(value.roles)) {
    for (const role of value.roles) {
      if (!isRecord(role) || typeof role.name !== "string") continue;
      rolesByKey.set(role.name.trim().toLowerCase(), role.name.trim());
    }
  }

  const relationships = Array.isArray(value.relationships)
    ? value.relationships
      .filter(isRecord)
      .map((relationship) => {
        const sourceEntity = resolveEntityName(relationship.sourceEntity, entitiesByKey);
        const targetEntity = resolveEntityName(relationship.targetEntity, entitiesByKey);
        if (!sourceEntity || !targetEntity) return null;
        return { ...relationship, sourceEntity, targetEntity };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    : value.relationships;

  const pages = Array.isArray(value.pages)
    ? value.pages.map((page) => {
      if (!isRecord(page)) return page;
      let nextPage = page;
      if (typeof page.slug === "string" && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.slug)) {
        const normalizedSlug = page.slug
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 60) || "page";
        nextPage = { ...nextPage, slug: normalizedSlug };
      }
      if (isRecord(page.ast) && Array.isArray(page.ast.root)) {
        const existingIds = new Set<string>();
        const repairedRoot = repairPageNodes(page.ast.root, entitiesByKey, entitiesByName, existingIds);
        nextPage = { ...nextPage, ast: { ...page.ast, root: repairedRoot } };
      }
      return addVisiblePageFallback(nextPage);
    })
    : value.pages;

  const workflows = Array.isArray(value.workflows)
    ? value.workflows
      .filter(isRecord)
      .map((workflow) => {
        const entityName = resolveEntityName(workflow.entityName, entitiesByKey);
        if (!entityName || !Array.isArray(workflow.actions)) return null;
        const actions = workflow.actions
          .filter(isRecord)
          .map((action) => {
            const roleName = action.recipientMode === "role" ? resolveRoleName(action.roleName, rolesByKey) : undefined;
            if (action.recipientMode === "role" && !roleName) {
              return { ...action, recipientMode: "actorAndOwner", roleName: undefined };
            }
            return roleName ? { ...action, roleName } : action;
          });
        if (actions.length === 0) return null;
        return { ...workflow, entityName, actions };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    : value.workflows;

  const dataPermissions = Array.isArray(value.dataPermissions)
    ? value.dataPermissions
      .filter(isRecord)
      .map((permission) => {
        const roleName = resolveRoleName(permission.roleName, rolesByKey);
        const entityName = resolveEntityName(permission.entityName, entitiesByKey);
        if (!roleName || !entityName) return null;
        const validFields = entityFieldsByName.get(entityName) ?? new Set<string>();
        const ownerField = typeof permission.ownerField === "string" && validFields.has(permission.ownerField)
          ? permission.ownerField
          : undefined;
        const readFields = Array.isArray(permission.readFields)
          ? permission.readFields.filter((name): name is string => typeof name === "string" && validFields.has(name))
          : [];
        const writeFields = Array.isArray(permission.writeFields)
          ? permission.writeFields.filter((name): name is string => typeof name === "string" && validFields.has(name))
          : [];
        const sanitized: Record<string, unknown> = {
          ...permission,
          roleName,
          entityName,
          readFields,
          writeFields,
        };
        if (ownerField) sanitized.ownerField = ownerField;
        else delete sanitized.ownerField;
        return sanitized;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    : value.dataPermissions;

  const seenEmails = new Set<string>();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const users = Array.isArray(value.users)
    ? value.users
      .filter(isRecord)
      .map((user) => {
        if (typeof user.email !== "string" || typeof user.name !== "string") return null;
        const name = user.name.trim();
        const email = user.email.trim().toLowerCase();
        if (!name || !emailPattern.test(email) || seenEmails.has(email)) return null;
        seenEmails.add(email);
        const roleNames = Array.isArray(user.roleNames)
          ? user.roleNames.map((roleName) => resolveRoleName(roleName, rolesByKey)).filter((roleName): roleName is string => Boolean(roleName))
          : [];
        return { ...user, name, email, roleNames };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    : value.users;

  if (
    entities === value.entities &&
    relationships === value.relationships &&
    pages === value.pages &&
    workflows === value.workflows &&
    dataPermissions === value.dataPermissions &&
    users === value.users
  ) return value;
  return {
    ...value,
    entities,
    relationships,
    pages,
    ...(workflows !== undefined ? { workflows } : {}),
    ...(dataPermissions !== undefined ? { dataPermissions } : {}),
    ...(users !== undefined ? { users } : {}),
  };
}
