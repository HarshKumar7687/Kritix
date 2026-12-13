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

function firstNonEmptyString(props: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = props[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

function hydrateEmptyNodeProps(
  type: string,
  props: Record<string, unknown>,
  pageName: string,
): Record<string, unknown> {
  if (type === "Heading" && !firstNonEmptyString(props, ["text", "title", "label"])) {
    return { ...props, text: pageName, level: typeof props.level === "number" ? props.level : 1 };
  }
  if (type === "Text" && !firstNonEmptyString(props, ["text", "content", "label"])) {
    return { ...props, text: `Manage and explore ${pageName} records and details.` };
  }
  if (type === "Hero" && !firstNonEmptyString(props, visibleHeroProps)) {
    return {
      ...props,
      eyebrow: "Workspace",
      title: pageName,
      description: `Centralized workspace for ${pageName.toLowerCase()}, live records, and team workflows.`,
    };
  }
  return props;
}

function repairPageNodes(
  nodes: unknown[],
  entitiesByKey: Map<string, string>,
  entitiesByName: Map<string, Record<string, unknown>>,
  existingIds: Set<string>,
  pageName = "This page",
): unknown[] {
  return nodes.map((rawNode) => {
    if (!isRecord(rawNode)) return rawNode;
    let id = typeof rawNode.id === "string" && uuidPattern.test(rawNode.id) ? rawNode.id : "";
    if (!id || existingIds.has(id)) {
      id = createUniqueId(existingIds);
    } else {
      existingIds.add(id);
    }

    const rawProps = isRecord(rawNode.props) ? { ...rawNode.props } : {};
    let rawChildren = Array.isArray(rawNode.children) ? rawNode.children : undefined;
    if (!rawChildren && Array.isArray(rawProps.children)) {
      rawChildren = rawProps.children;
      delete rawProps.children;
    }

    const hydratedProps = typeof rawNode.type === "string"
      ? hydrateEmptyNodeProps(rawNode.type, rawProps, pageName)
      : rawProps;

    const next: Record<string, unknown> = { ...rawNode, id, props: hydratedProps };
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

    const children = rawChildren
      ? repairPageNodes(rawChildren, entitiesByKey, entitiesByName, existingIds, pageName)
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
    if ((node.type === "Heading" || node.type === "Text") &&
      (!isRecord(node.props) || !firstNonEmptyString(node.props, ["text", "title", "label", "content"]))) {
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

const dataRichComponentTypes = new Set([
  "Table", "Form", "Chart", "Stat", "MetricGrid", "List", "Repeater", "Timeline", "Callout",
]);

function hasRichOrBoundContent(nodes: unknown[]): boolean {
  const pending = [...nodes];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isRecord(node)) continue;
    if (isRecord(node.dataBinding) || isRecord(node.dataAction)) return true;
    if (typeof node.type === "string" && dataRichComponentTypes.has(node.type)) return true;
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
  return false;
}

function collectNodeIds(nodes: unknown[], target: Set<string>): void {
  const pending = [...nodes];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isRecord(node)) continue;
    if (typeof node.id === "string") target.add(node.id);
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
}

function visibleFieldNamesForEntity(entity: Record<string, unknown>): string[] {
  const fields = Array.isArray(entity.fields) ? entity.fields.filter(isRecord) : [];
  return fields
    .map((field) => (typeof field.name === "string" ? field.name : ""))
    .filter((name) => Boolean(name) && name !== "id" && name !== "owner")
    .slice(0, 5);
}

function enrichSkeletonPageContent(
  page: Record<string, unknown>,
  entitiesByKey: Map<string, string>,
  entitiesByName: Map<string, Record<string, unknown>>,
): Record<string, unknown> {
  if (entitiesByName.size === 0 || !isRecord(page.ast) || !Array.isArray(page.ast.root)) return page;
  if (page.ast.root.length >= 498 || hasRichOrBoundContent(page.ast.root)) return page;

  const pageName = typeof page.name === "string" && page.name.trim() ? page.name.trim() : "Page";
  const pageSlug = typeof page.slug === "string" ? page.slug.trim().toLowerCase() : "";
  const existingIds = new Set<string>();
  collectNodeIds(page.ast.root, existingIds);

  const matchedEntityName = resolveEntityName(pageName, entitiesByKey) ?? resolveEntityName(pageSlug, entitiesByKey);
  const matchedEntity = matchedEntityName ? entitiesByName.get(matchedEntityName) : undefined;
  const additions: unknown[] = [];

  if (matchedEntityName && matchedEntity) {
    const visibleFields = visibleFieldNamesForEntity(matchedEntity);
    additions.push({
      id: createUniqueId(existingIds),
      type: "Section",
      props: { padding: "md" },
      children: [
        {
          id: createUniqueId(existingIds),
          type: "Stack",
          props: { direction: "column", gap: 20 },
          children: [
            {
              id: createUniqueId(existingIds),
              type: "Table",
              props: {
                title: `${pageName} Directory`,
                ...(visibleFields.length > 0 ? { visibleFields } : {}),
              },
              dataBinding: { entityName: matchedEntityName, mode: "collection" },
            },
            {
              id: createUniqueId(existingIds),
              type: "Heading",
              props: { text: `Add ${matchedEntityName}`, level: 3 },
            },
            {
              id: createUniqueId(existingIds),
              type: "Form",
              props: {
                submitLabel: `Create ${matchedEntityName}`,
                successMessage: `${matchedEntityName} created successfully.`,
              },
              dataAction: { entityName: matchedEntityName, action: "create" },
              children: defaultFormFieldsForEntity(matchedEntity, existingIds),
            },
          ],
        },
      ],
    });
  } else if (/^(?:dashboard|analytics|overview|reports?)$/i.test(pageSlug || pageName)) {
    const entities = Array.from(entitiesByName.entries()).slice(0, 4);
    const statCards = entities.map(([entityName]) => ({
      id: createUniqueId(existingIds),
      type: "Stat",
      props: { label: `Total ${entityName}`, caption: "Live records" },
      dataBinding: { entityName, mode: "collection", targetProp: "value" },
    }));
    const chartEntityEntry = entities.find(([, entity]) =>
      Array.isArray(entity.fields) && entity.fields.some((f) => isRecord(f) && f.type === "String" && !isRecord(f.autoNumber) && f.name !== "id"),
    );
    const chartField = chartEntityEntry?.[1] && Array.isArray(chartEntityEntry[1].fields)
      ? chartEntityEntry[1].fields.find((f): f is Record<string, unknown> => isRecord(f) && f.type === "String" && !isRecord(f.autoNumber) && f.name !== "id")
      : undefined;
    const sectionChildren: unknown[] = [
      {
        id: createUniqueId(existingIds),
        type: "Grid",
        props: { columns: Math.min(4, Math.max(1, statCards.length)), gap: 16 },
        children: statCards,
      },
    ];
    additions.push({
      id: createUniqueId(existingIds),
      type: "Section",
      props: { padding: "md" },
      children: sectionChildren,
    });
    if (chartEntityEntry && chartField && typeof chartField.name === "string") {
      additions.push({
        id: createUniqueId(existingIds),
        type: "Chart",
        props: { title: `${chartEntityEntry[0]} Breakdown`, chartType: "bar" },
        dataBinding: { entityName: chartEntityEntry[0], mode: "collection", groupBy: chartField.name },
      });
    }
  } else if (/^home$/i.test(pageSlug || pageName)) {
    const statCards = Array.from(entitiesByName.keys()).slice(0, 3).map((entityName) => ({
      id: createUniqueId(existingIds),
      type: "Stat",
      props: { label: `Total ${entityName}`, caption: "Active in workspace" },
      dataBinding: { entityName, mode: "collection", targetProp: "value" },
    }));
    if (statCards.length > 0) {
      additions.push({
        id: createUniqueId(existingIds),
        type: "Section",
        props: { padding: "md" },
        children: [
          {
            id: createUniqueId(existingIds),
            type: "Grid",
            props: { columns: statCards.length, gap: 16 },
            children: statCards,
          },
        ],
      });
    }
  } else if (/^settings?$/i.test(pageSlug || pageName)) {
    additions.push({
      id: createUniqueId(existingIds),
      type: "Section",
      props: { padding: "md" },
      children: [
        {
          id: createUniqueId(existingIds),
          type: "Box",
          props: {},
          children: [
            {
              id: createUniqueId(existingIds),
              type: "Callout",
              props: {
                variant: "info",
                title: "Workspace Administration",
                message: "Manage user accounts, role permissions, workflows, and entity schemas in Backend Studio.",
              },
            },
          ],
        },
      ],
    });
  }

  if (additions.length === 0) return page;
  return {
    ...page,
    ast: {
      ...page.ast,
      root: [...page.ast.root, ...additions],
    },
  };
}

  const pages = Array.isArray(value.pages)
    ? value.pages.map((page) => {
      if (!isRecord(page)) return page;
      let nextPage = page;
      const pageName = typeof page.name === "string" && page.name.trim() ? page.name.trim() : "This page";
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
        const repairedRoot = repairPageNodes(page.ast.root, entitiesByKey, entitiesByName, existingIds, pageName);
        nextPage = { ...nextPage, ast: { ...page.ast, root: repairedRoot } };
      }
      return enrichSkeletonPageContent(addVisiblePageFallback(nextPage), entitiesByKey, entitiesByName);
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
