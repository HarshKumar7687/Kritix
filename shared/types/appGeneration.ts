import { z } from "zod";
import {
  appAstSchema,
  entityFieldNameSchema,
  entityFieldTypes,
  entityPrimaryKeyTypes,
  themePresets,
  type ComponentNode,
  type EntityFieldType,
  type EntityPrimaryKeyType,
  type ThemePreset,
  type AppAst,
} from "./ast.js";

const generatedFieldTypes = entityFieldTypes.filter((type) => type !== "Relation" && type !== "Attachment") as Exclude<EntityFieldType, "Relation" | "Attachment">[];

export const appGenerationSpecificationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(10).max(60_000),
  audience: z.string().trim().max(1_000).default(""),
  features: z.array(z.string().trim().min(1).max(240)).max(30).default([]),
  pages: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  dataRequirements: z.string().trim().max(3_000).default(""),
  roles: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  theme: z.enum(themePresets).default("frosted-glass"),
}).strict();

const generatedFieldSchema = z.object({
  name: entityFieldNameSchema,
  label: z.string().trim().min(1).max(80),
  type: z.enum(generatedFieldTypes),
  required: z.boolean().default(false),
  unique: z.boolean().default(false),
  description: z.string().max(500).optional(),
  autoNumber: z.object({ prefix: z.string().max(64), suffix: z.string().max(64), startAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().optional(),
}).strict().superRefine((field, context) => {
  if (!field.autoNumber) return;
  if (field.type !== "String") context.addIssue({ code: "custom", path: ["autoNumber"], message: "Auto-number fields must use String." });
  if (!field.required || !field.unique) context.addIssue({ code: "custom", path: ["autoNumber"], message: "Auto-number fields must be required and unique." });
});

const generatedEntitySchema = z.object({
  name: z.string().trim().min(1).max(80),
  primaryKey: z.object({ name: entityFieldNameSchema, type: z.enum(entityPrimaryKeyTypes) }).strict(),
  fields: z.array(generatedFieldSchema).max(60),
}).strict().superRefine((entity, context) => {
  const names = new Set([entity.primaryKey.name.toLowerCase()]);
  entity.fields.forEach((field, index) => {
    const normalized = field.name.toLowerCase();
    if (names.has(normalized)) context.addIssue({ code: "custom", path: ["fields", index, "name"], message: "Field names must be unique and cannot duplicate the primary key." });
    names.add(normalized);
    if (field.unique && ["Array", "Object", "Attachment", "Location"].includes(field.type)) context.addIssue({ code: "custom", path: ["fields", index, "unique"], message: "Array, Object, Attachment, and Location fields cannot be unique." });
  });
});

const generatedRelationshipSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sourceEntity: z.string().trim().min(1).max(80),
  targetEntity: z.string().trim().min(1).max(80),
  type: z.enum(["one-to-one", "one-to-many", "many-to-many"]),
  fieldName: entityFieldNameSchema,
  inverseFieldName: entityFieldNameSchema.optional(),
}).strict();

const generatedPageLayoutOnlyTypes = new Set(["Box", "Section", "Container", "Stack", "Grid", "Card", "Carousel", "Accordion", "Form", "Repeater", "Navbar", "Footer", "Divider", "Spacer"]);
const generatedCollectionBindingTypes = new Set(["Repeater", "Chart", "Grid", "List", "Table", "Timeline", "FeatureList", "MetricGrid"]);
const generatedActionComponentTypes = new Set(["Form", "Button"]);
const generatedEditableFormFieldTypes = new Set(["Input", "Textarea", "Select", "Checkbox", "Toggle", "RadioGroup"]);

function hasGeneratedEditableFormField(nodes: ComponentNode[] | undefined): boolean {
  return Boolean(nodes?.some((node) =>
    generatedEditableFormFieldTypes.has(node.type) || hasGeneratedEditableFormField(node.children),
  ));
}

const generatedPageSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  name: z.string().trim().min(1).max(80),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),
  ast: appAstSchema,
}).strict().superRefine((page, context) => {
  const pending = [...page.ast.root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node) continue;
    if (node.type === "Hero" &&
      !["title", "description", "eyebrow", "actionText"].some((key) =>
        typeof node.props[key] === "string" && String(node.props[key]).trim().length > 0,
      )) {
      if (node.children) pending.push(...node.children);
      continue;
    }
    if (!generatedPageLayoutOnlyTypes.has(node.type)) return;
    if (node.children) pending.push(...node.children);
  }
  context.addIssue({
    code: "custom",
    path: ["ast", "root"],
    message: "Every generated page must contain visible content, not only empty space or layout components.",
  });
});

const generatedRoleSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  pages: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60)).max(30),
}).strict();

const generatedWorkflowActionSchema = z.object({
  recipientMode: z.enum(["actor", "recordOwner", "actorAndOwner", "role", "allUsers"]).default("actorAndOwner"),
  roleName: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(500),
  kind: z.enum(["info", "success", "warning"]).default("info"),
}).strict().superRefine((action, context) => {
  if (action.recipientMode === "role" && !action.roleName) {
    context.addIssue({ code: "custom", path: ["roleName"], message: "Role-targeted workflow notifications must specify roleName." });
  }
});

const generatedWorkflowSchema = z.object({
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean().default(true),
  entityName: z.string().trim().min(1).max(80),
  event: z.enum(["created", "updated", "deleted"]),
  actions: z.array(generatedWorkflowActionSchema).min(1).max(10),
}).strict();

const generatedDataPermissionSchema = z.object({
  roleName: z.string().trim().min(1).max(80),
  entityName: z.string().trim().min(1).max(80),
  canRead: z.boolean().default(true),
  canCreate: z.boolean().default(false),
  canUpdate: z.boolean().default(false),
  canDelete: z.boolean().default(false),
  ownRecordsOnly: z.boolean().default(false),
  ownerField: entityFieldNameSchema.optional(),
  readFields: z.array(entityFieldNameSchema).max(200).default([]),
  writeFields: z.array(entityFieldNameSchema).max(200).default([]),
}).strict();

const generatedAppUserSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  roleNames: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
}).strict();

export const generatedAppPlanSchema = z.object({
  summary: z.string().trim().min(1).max(2_000),
  entities: z.array(generatedEntitySchema).min(1).max(20),
  relationships: z.array(generatedRelationshipSchema).max(60),
  pages: z.array(generatedPageSchema).min(1).max(20),
  roles: z.array(generatedRoleSchema).max(12).default([]),
  workflows: z.array(generatedWorkflowSchema).max(40).default([]),
  dataPermissions: z.array(generatedDataPermissionSchema).max(100).default([]),
  users: z.array(generatedAppUserSchema).max(30).default([]),
}).strict().superRefine((plan, context) => {
  const entityNames = new Set<string>();
  plan.entities.forEach((entity, index) => {
    const normalized = entity.name.toLowerCase();
    if (entityNames.has(normalized)) context.addIssue({ code: "custom", path: ["entities", index, "name"], message: "Entity names must be unique." });
    entityNames.add(normalized);
  });

  const pageIds = new Set<string>();
  const pageSlugs = new Set<string>();
  plan.pages.forEach((page, index) => {
    if (pageIds.has(page.id)) context.addIssue({ code: "custom", path: ["pages", index, "id"], message: "Page ids must be unique." });
    if (pageSlugs.has(page.slug)) context.addIssue({ code: "custom", path: ["pages", index, "slug"], message: "Page slugs must be unique." });
    pageIds.add(page.id);
    pageSlugs.add(page.slug);
  });

  const roles = new Set<string>();
  plan.roles.forEach((role, index) => {
    const normalized = role.name.toLowerCase();
    if (roles.has(normalized)) context.addIssue({ code: "custom", path: ["roles", index, "name"], message: "Role names must be unique." });
    roles.add(normalized);
    for (const pageSlug of role.pages) if (!pageSlugs.has(pageSlug)) context.addIssue({ code: "custom", path: ["roles", index, "pages"], message: `Role page “${pageSlug}” does not exist in this plan.` });
  });

  plan.relationships.forEach((relationship, index) => {
    const source = plan.entities.find((entity) => entity.name.toLowerCase() === relationship.sourceEntity.toLowerCase());
    const target = plan.entities.find((entity) => entity.name.toLowerCase() === relationship.targetEntity.toLowerCase());
    if (!source) context.addIssue({ code: "custom", path: ["relationships", index, "sourceEntity"], message: "The source entity must be in the plan." });
    if (!target) context.addIssue({ code: "custom", path: ["relationships", index, "targetEntity"], message: "The target entity must be in the plan." });
    if (source?.fields.some((field) => field.name.toLowerCase() === relationship.fieldName.toLowerCase() || source.primaryKey.name.toLowerCase() === relationship.fieldName.toLowerCase())) {
      context.addIssue({ code: "custom", path: ["relationships", index, "fieldName"], message: "The relationship field cannot duplicate an existing source field." });
    }
    if (source && target && source.name.toLowerCase() === target.name.toLowerCase() &&
        relationship.inverseFieldName?.toLowerCase() === relationship.fieldName.toLowerCase()) {
      context.addIssue({ code: "custom", path: ["relationships", index, "inverseFieldName"], message: "A self-relationship must use distinct source and inverse field keys." });
    }
  });

  const planEntityNames = new Set(plan.entities.map((entity) => entity.name.toLowerCase()));
  plan.pages.forEach((page, pageIndex) => {
    const pending = page.ast.root.map((node) => ({ node, path: ["pages", pageIndex, "ast", "root"] as (string | number)[] }));
    while (pending.length > 0) {
      const current = pending.pop();
      if (!current) continue;
      const { node, path } = current;
      if (node.dataAction && !generatedActionComponentTypes.has(node.type)) {
        context.addIssue({
          code: "custom",
          path: [...path, node.id, "dataAction"],
          message: `Component ${node.type} cannot run data actions; attach actions to a Form or Button.`,
        });
      }
      if (node.dataBinding?.mode === "collection" && !node.dataBinding.field && !node.dataBinding.targetProp &&
        !generatedCollectionBindingTypes.has(node.type)) {
        context.addIssue({
          code: "custom",
          path: [...path, node.id, "dataBinding"],
          message: `Component ${node.type} cannot render a collection binding without a field or target property.`,
        });
      }
      if (node.type === "Form" && node.dataAction && ["create", "update"].includes(node.dataAction.action) &&
        !hasGeneratedEditableFormField(node.children)) {
        context.addIssue({
          code: "custom",
          path: [...path, node.id, "children"],
          message: "Create and update forms must contain at least one editable field.",
        });
      }
      if (node.dataBinding?.entityName && !planEntityNames.has(node.dataBinding.entityName.toLowerCase())) {
        context.addIssue({
          code: "custom",
          path: [...path, node.id, "dataBinding", "entityName"],
          message: `Data binding entity "${node.dataBinding.entityName}" does not exist in this plan.`,
        });
      }
      if (node.dataAction && !planEntityNames.has(node.dataAction.entityName.toLowerCase())) {
        context.addIssue({
          code: "custom",
          path: [...path, node.id, "dataAction", "entityName"],
          message: `Data action entity "${node.dataAction.entityName}" does not exist in this plan.`,
        });
      }
      if (node.children) {
        pending.push(...node.children.map((child) => ({ node: child, path: [...path, node.id, "children"] })));
      }
    }
  });

  const planRoleNames = new Set(plan.roles.map((role) => role.name.toLowerCase()));
  const entitiesByName = new Map(plan.entities.map((entity) => [entity.name.toLowerCase(), entity]));

  plan.workflows.forEach((workflow, workflowIndex) => {
    if (!planEntityNames.has(workflow.entityName.toLowerCase())) {
      context.addIssue({
        code: "custom",
        path: ["workflows", workflowIndex, "entityName"],
        message: `Workflow entity "${workflow.entityName}" does not exist in this plan.`,
      });
    }
    workflow.actions.forEach((action, actionIndex) => {
      if (action.recipientMode === "role" && action.roleName && !planRoleNames.has(action.roleName.toLowerCase())) {
        context.addIssue({
          code: "custom",
          path: ["workflows", workflowIndex, "actions", actionIndex, "roleName"],
          message: `Workflow notification role "${action.roleName}" does not exist in this plan.`,
        });
      }
    });
  });

  plan.dataPermissions.forEach((permission, index) => {
    if (!planRoleNames.has(permission.roleName.toLowerCase())) {
      context.addIssue({
        code: "custom",
        path: ["dataPermissions", index, "roleName"],
        message: `Data permission role "${permission.roleName}" does not exist in this plan.`,
      });
    }
    const entity = entitiesByName.get(permission.entityName.toLowerCase());
    if (!entity) {
      context.addIssue({
        code: "custom",
        path: ["dataPermissions", index, "entityName"],
        message: `Data permission entity "${permission.entityName}" does not exist in this plan.`,
      });
      return;
    }
    if (permission.ownerField) {
      const entityFields = new Set([entity.primaryKey.name, ...entity.fields.map((field) => field.name)]);
      if (!entityFields.has(permission.ownerField)) {
        context.addIssue({
          code: "custom",
          path: ["dataPermissions", index, "ownerField"],
          message: `Owner field "${permission.ownerField}" does not exist on entity "${entity.name}".`,
        });
      }
    }
  });

  const userEmails = new Set<string>();
  plan.users.forEach((user, index) => {
    const emailKey = user.email.toLowerCase();
    if (userEmails.has(emailKey)) {
      context.addIssue({
        code: "custom",
        path: ["users", index, "email"],
        message: `Duplicate generated user email "${user.email}".`,
      });
    }
    userEmails.add(emailKey);
    for (const roleName of user.roleNames) {
      if (!planRoleNames.has(roleName.toLowerCase())) {
        context.addIssue({
          code: "custom",
          path: ["users", index, "roleNames"],
          message: `User "${user.email}" references unknown role "${roleName}".`,
        });
      }
    }
  });
});

export interface AppGenerationSpecification {
  name: string;
  description: string;
  audience: string;
  features: string[];
  pages: string[];
  dataRequirements: string;
  roles: string[];
  theme: ThemePreset;
}

export interface GeneratedAppEntity {
  name: string;
  primaryKey: { name: string; type: EntityPrimaryKeyType };
  fields: Array<{ name: string; label: string; type: Exclude<EntityFieldType, "Relation" | "Attachment">; required: boolean; unique: boolean; description?: string | undefined; autoNumber?: { prefix: string; suffix: string; startAt: number } | undefined }>;
}

export interface GeneratedAppRelationship {
  name: string;
  sourceEntity: string;
  targetEntity: string;
  type: "one-to-one" | "one-to-many" | "many-to-many";
  fieldName: string;
  inverseFieldName?: string | undefined;
}

export interface GeneratedAppRole {
  name: string;
  description?: string | undefined;
  pages: string[];
}

export interface GeneratedAppPage {
  id: string;
  name: string;
  slug: string;
  ast: AppAst;
}

export interface GeneratedAppWorkflowAction {
  recipientMode: "actor" | "recordOwner" | "actorAndOwner" | "role" | "allUsers";
  roleName?: string | undefined;
  title: string;
  message: string;
  kind: "info" | "success" | "warning";
}

export interface GeneratedAppWorkflow {
  name: string;
  enabled: boolean;
  entityName: string;
  event: "created" | "updated" | "deleted";
  actions: GeneratedAppWorkflowAction[];
}

export interface GeneratedAppDataPermission {
  roleName: string;
  entityName: string;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  ownRecordsOnly: boolean;
  ownerField?: string | undefined;
  readFields: string[];
  writeFields: string[];
}

export interface GeneratedAppUser {
  name: string;
  email: string;
  roleNames: string[];
}

export interface GeneratedAppPlan {
  summary: string;
  entities: GeneratedAppEntity[];
  relationships: GeneratedAppRelationship[];
  pages: GeneratedAppPage[];
  roles: GeneratedAppRole[];
  workflows?: GeneratedAppWorkflow[] | undefined;
  dataPermissions?: GeneratedAppDataPermission[] | undefined;
  users?: GeneratedAppUser[] | undefined;
}
