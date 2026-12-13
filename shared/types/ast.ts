import { z } from "zod";

export const themePresets = [
  "obsidian-cyber",
  "frosted-glass",
  "neo-brutalist",
  "minimalist-saas",
  "aurora-vibrant",
  "midnight-amethyst",
  "forest-canopy",
  "electric-noir",
  "lavender-bloom",
  "peach-paper",
  "arctic-lagoon",
  "crimson-eclipse",
] as const;

export type ThemePreset = (typeof themePresets)[number];

export interface ThemeTokens {
  background: string;
  surface: string;
  surfaceRaised: string;
  foreground: string;
  muted: string;
  primary: string;
  secondary: string;
  border: string;
  success: string;
  danger: string;
}

export interface ThemeConfiguration {
  preset: ThemePreset;
  overrides?: { [Key in keyof ThemeTokens]?: ThemeTokens[Key] | undefined } | undefined;
}

export const entranceAnimationPresets = [
  "fadeUp",
  "springScale",
  "slideLeft",
  "staggerContainer",
  "none",
] as const;

export const hoverAnimationPresets = ["lift", "glow", "scale", "none"] as const;

export type EntranceAnimationPreset = (typeof entranceAnimationPresets)[number];
export type HoverAnimationPreset = (typeof hoverAnimationPresets)[number];

export interface AnimationConfiguration {
  entrance?: EntranceAnimationPreset | undefined;
  hover?: HoverAnimationPreset | undefined;
  durationMs?: number | undefined;
  delayMs?: number | undefined;
  staggerMs?: number | undefined;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue;
}

export const componentTypes = [
  "Box",
  "Section",
  "Container",
  "Hero",
  "Stack",
  "Grid",
  "Heading",
  "Text",
  "Button",
  "Link",
  "Image",
  "Carousel",
  "Accordion",
  "Card",
  "Badge",
  "Quote",
  "Stat",
  "Callout",
  "Divider",
  "Spacer",
  "List",
  "Input",
  "Textarea",
  "Form",
  "Chart",
  "Repeater",
  "Navbar",
  "Footer",
  "Logo",
  "Avatar",
  "Icon",
  "Video",
  "SocialLinks",
  "Breadcrumbs",
  "SearchField",
  "Select",
  "Checkbox",
  "Toggle",
  "RadioGroup",
  "Progress",
  "Rating",
  "Table",
  "Timeline",
  "FeatureList",
  "PricingCard",
  "ProductCard",
  "Announcement",
  "MetricGrid",
  "CodeBlock",
  "MapCard",
] as const;

export type ComponentType = (typeof componentTypes)[number];

const sharedContentChildren: ComponentType[] = [
  "Heading", "Text", "Button", "Link", "Image", "Badge", "Quote", "Stat", "Callout", "Divider", "Spacer", "List",
  "Logo", "Avatar", "Icon", "Video", "SocialLinks", "Breadcrumbs", "SearchField", "Select", "Checkbox", "Toggle", "RadioGroup",
  "Progress", "Rating", "Table", "Timeline", "FeatureList", "PricingCard", "ProductCard", "Announcement", "MetricGrid", "CodeBlock", "MapCard",
];
const layoutChildren: ComponentType[] = ["Box", "Stack", "Grid", "Card", "Carousel", "Accordion", "FeatureList", "MetricGrid"];

/**
 * Canonical nesting rules for the visual builder. Structural wrappers stay ordered:
 * Containers may own Sections, while Sections cannot contain Containers or other Sections.
 */
export const componentChildRules: Readonly<Record<ComponentType, readonly ComponentType[]>> = {
  Box: [...layoutChildren, "Form", "Repeater", "Navbar", "Footer", ...sharedContentChildren, "Input", "Textarea"],
  Section: [...layoutChildren, "Form", "Repeater", "Navbar", "Footer", ...sharedContentChildren, "Input", "Textarea"],
  Container: ["Section", "Hero", "Navbar", "Footer", ...layoutChildren, "Form", "Repeater", ...sharedContentChildren, "Input", "Textarea"],
  Hero: [...layoutChildren, "Form", ...sharedContentChildren, "Input", "Textarea"],
  Stack: [...layoutChildren, "Form", "Repeater", "Navbar", "Footer", ...sharedContentChildren, "Input", "Textarea"],
  Grid: [...layoutChildren, "Form", "Repeater", "Navbar", "Footer", ...sharedContentChildren, "Input", "Textarea"],
  Heading: [],
  Text: [],
  Button: [],
  Link: [],
  Image: [],
  Carousel: ["Box", "Stack", "Grid", "Card", "Image", "Heading", "Text", "Button", "Link", "Badge", "Quote", "Stat", "Callout", "Divider", "Spacer", "List", "Video", "ProductCard"],
  Accordion: [...layoutChildren.filter((type) => type !== "Accordion"), "Form", "Repeater", "Navbar", "Footer", ...sharedContentChildren, "Input", "Textarea"],
  Card: ["Box", "Stack", "Grid", "Carousel", "Accordion", "Form", ...sharedContentChildren, "Input", "Textarea"],
  Badge: [],
  Quote: [],
  Stat: [],
  Callout: [],
  Divider: [],
  Spacer: [],
  List: [],
  Input: [],
  Textarea: [],
  Form: ["Box", "Stack", "Grid", "Heading", "Text", "Button", "Callout", "Divider", "Input", "Textarea", "Select", "Checkbox", "Toggle", "RadioGroup"],
  Chart: [],
  Repeater: ["Box", "Stack", "Grid", "Card", "Carousel", "Accordion", "Heading", "Text", "Button", "Link", "Image", "Badge", "Quote", "Stat", "Callout", "Divider", "Spacer", "List", "FeatureList", "MetricGrid", "ProductCard"],
  Navbar: ["Box", "Stack", "Grid", "Logo", "Heading", "Text", "Button", "Link", "SocialLinks", "Icon"],
  Footer: ["Box", "Stack", "Grid", "Logo", "Heading", "Text", "Link", "SocialLinks", "List", "Divider", "Icon"],
  Logo: [],
  Avatar: [],
  Icon: [],
  Video: [],
  SocialLinks: [],
  Breadcrumbs: [],
  SearchField: [],
  Select: [],
  Checkbox: [],
  Toggle: [],
  RadioGroup: [],
  Progress: [],
  Rating: [],
  Table: [],
  Timeline: [],
  FeatureList: ["Box", "Stack", "Grid", "Card", "Heading", "Text", "Icon", "List", "Badge"],
  PricingCard: ["Box", "Stack", "Grid", "Heading", "Text", "Badge", "List", "Button", "Link", "Stat"],
  ProductCard: ["Box", "Stack", "Grid", "Image", "Heading", "Text", "Badge", "Button", "Link", "Stat"],
  Announcement: [],
  MetricGrid: ["Stack", "Grid", "Stat", "Heading", "Text"],
  CodeBlock: [],
  MapCard: [],
};

export function canContainComponent(parentType: ComponentType, childType: ComponentType): boolean {
  return componentChildRules[parentType].includes(childType);
}

export interface DataBindingConfiguration {
  collectionName?: string | undefined;
  entityName?: string | undefined;
  field?: string | undefined;
  groupBy?: string | undefined;
  recordId?: string | undefined;
  mode: "record" | "collection";
  filters?: EntityQueryFilter[] | undefined;
  sortBy?: string | undefined;
  sortOrder?: "asc" | "desc" | undefined;
  pageSize?: number | undefined;
  includeRelations?: boolean | undefined;
  targetProp?: string | undefined;
}

export interface DataActionConfiguration {
  entityName: string;
  action: "create" | "update" | "delete";
  recordId?: string | undefined;
}

export const entityFieldTypes = ["String", "Number", "Boolean", "Date", "Email", "Object", "Array", "File/Image", "Attachment", "Location", "Relation"] as const;
export type EntityFieldType = (typeof entityFieldTypes)[number];
export const entityPrimaryKeyTypes = ["String", "Number", "Boolean", "Date", "Email"] as const;
export type EntityPrimaryKeyType = (typeof entityPrimaryKeyTypes)[number];
export const relationshipTypes = ["one-to-one", "one-to-many", "many-to-many"] as const;
export type RelationshipType = (typeof relationshipTypes)[number];

export interface EntityFieldValidation {
  min?: number | undefined;
  max?: number | undefined;
  minLength?: number | undefined;
  maxLength?: number | undefined;
}

export interface AutoNumberConfiguration {
  prefix: string;
  suffix: string;
  startAt: number;
}

export const valueHelpTypes = ["vhConfig", "vhQuery"] as const;
export type ValueHelpType = (typeof valueHelpTypes)[number];

export interface ValueHelpConfigOption {
  value: string;
  label?: string | undefined;
}

export interface AppValueHelpDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  name: string;
  slug: string;
  type: ValueHelpType;
  description?: string | undefined;
  options: ValueHelpConfigOption[];
  sourceEntityId?: string | undefined;
  displayField?: string | undefined;
  secondaryField?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface EntityFieldDefinition {
  id: string;
  name: string;
  label: string;
  type: EntityFieldType;
  required: boolean;
  unique: boolean;
  primaryKey?: boolean | undefined;
  defaultValue?: JsonValue | undefined;
  description?: string | undefined;
  validation?: EntityFieldValidation | undefined;
  autoNumber?: AutoNumberConfiguration | undefined;
  valueHelpId?: string | undefined;
  relationEntityId?: string | undefined;
  relationMany?: boolean | undefined;
  relationshipType?: RelationshipType | undefined;
  relationshipId?: string | undefined;
}

export interface EntityAttachmentValue extends JsonObject {
  id: string;
  name: string;
  url: string;
  contentType: string;
  size: number;
}

export interface EntityLocationValue extends JsonObject {
  latitude: number;
  longitude: number;
  address?: string;
}

export interface EntityDefinition {
  id: string;
  appId: string;
  name: string;
  slug: string;
  fields: EntityFieldDefinition[];
  createdAt: string;
  updatedAt: string;
}

export interface EntityRelationship {
  id: string;
  appId: string;
  name: string;
  sourceEntityId: string;
  targetEntityId: string;
  type: RelationshipType;
  fieldName: string;
  inverseFieldName?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface AppRoleDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  name: string;
  slug: string;
  description?: string | undefined;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EndUserAccountDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  name: string;
  email: string;
  roleIds: string[];
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppPagePermissionDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  roleId: string;
  pageId: string;
  canView: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppDataPermissionDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  roleId: string;
  entityId: string;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  ownRecordsOnly: boolean;
  ownerField?: string | undefined;
  readFields: string[];
  writeFields: string[];
  recordFilters: EntityQueryFilter[];
  createdAt: string;
  updatedAt: string;
}

export type NotificationKind = "info" | "success" | "warning";
export interface AppNotificationDefinition {
  id: string;
  appId: string;
  recipientEndUserId: string;
  title: string;
  message: string;
  kind: NotificationKind;
  entityName?: string | undefined;
  action?: "created" | "updated" | "deleted" | undefined;
  recordId?: string | undefined;
  isRead: boolean;
  readAt?: string | undefined;
  createdAt: string;
}

export type ApiIntegrationAuthType = "none" | "bearer" | "apiKey";
export type IntegrationHttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export interface ApiIntegrationDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  name: string;
  baseUrl: string;
  authType: ApiIntegrationAuthType;
  headerName?: string | undefined;
  hasSecret: boolean;
  createdAt: string;
  updatedAt: string;
}

export type WorkflowNotificationRecipientMode = "actor" | "recordOwner" | "actorAndOwner" | "role" | "allUsers";
export type AppWorkflowActionDefinition =
  | {
    id: string;
    type: "restRequest";
    integrationId: string;
    method: IntegrationHttpMethod;
    path: string;
    body?: JsonObject | undefined;
  }
  | {
    id: string;
    type: "inAppNotification";
    recipientMode: WorkflowNotificationRecipientMode;
    roleId?: string | undefined;
    title: string;
    message: string;
    kind: NotificationKind;
  };

export interface AppWorkflowDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  name: string;
  enabled: boolean;
  trigger: { entityId: string; event: "created" | "updated" | "deleted" };
  actions: AppWorkflowActionDefinition[];
  createdAt: string;
  updatedAt: string;
}

export interface AppReusableComponentDefinition {
  id: string;
  appId: string;
  workspaceId: string;
  name: string;
  node: ComponentNode;
  createdAt: string;
  updatedAt: string;
}

export const entityQueryOperators = ["eq", "ne", "gt", "lt", "contains", "in"] as const;
export type EntityQueryOperator = (typeof entityQueryOperators)[number];

export interface EntityQueryFilter {
  field: string;
  operator: EntityQueryOperator;
  value: JsonValue;
}

export interface EntityQueryInput {
  filters: EntityQueryFilter[];
  recordId?: string | undefined;
  sortBy?: string | undefined;
  groupBy?: string | undefined;
  sortOrder: "asc" | "desc";
  page: number;
  pageSize: number;
  includeRelations: boolean;
}

const objectIdStringSchema = z.string().regex(/^[a-f\d]{24}$/i);
export const entityFieldNameSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/).refine(
  (value) => !["_id", "appId", "entityId", "createdAt", "updatedAt", "__proto__", "prototype", "constructor"].includes(value),
  "This field name is reserved.",
);
const entityFieldValidationSchema = z.object({
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  minLength: z.number().int().min(0).max(100_000).optional(),
  maxLength: z.number().int().min(0).max(100_000).optional(),
}).strict().superRefine((value, context) => {
  if (value.min !== undefined && value.max !== undefined && value.min > value.max) context.addIssue({ code: "custom", path: ["max"], message: "Maximum must be greater than or equal to minimum." });
  if (value.minLength !== undefined && value.maxLength !== undefined && value.minLength > value.maxLength) context.addIssue({ code: "custom", path: ["maxLength"], message: "Maximum length must be greater than or equal to minimum length." });
});
const autoNumberConfigurationSchema = z.object({
  prefix: z.string().max(64),
  suffix: z.string().max(64),
  startAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
}).strict();

export const entityAttachmentSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i),
  name: z.string().trim().min(1).max(180),
  url: z.string().min(1).max(256),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]),
  size: z.number().int().positive().max(5 * 1024 * 1024),
}).strict().refine((attachment) => attachment.url === `/api/assets/${attachment.id}`, {
  message: "The image URL must match its stored asset id.",
  path: ["url"],
});
export const entityAttachmentListSchema = z.array(entityAttachmentSchema).max(10);
export const entityFileImageValueSchema = z.union([
  z.string(),
  entityAttachmentSchema,
]);
export const entityLocationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  address: z.string().trim().max(240).optional(),
}).strict();

const entityFieldBaseSchema = z.object({
  id: z.string().uuid(),
  name: entityFieldNameSchema,
  label: z.string().trim().min(1).max(80),
  type: z.enum(entityFieldTypes),
  required: z.boolean().default(false),
  unique: z.boolean().default(false),
  primaryKey: z.boolean().optional(),
  defaultValue: z.lazy(() => jsonValueSchema).optional(),
  description: z.string().max(500).optional(),
  validation: entityFieldValidationSchema.optional(),
  autoNumber: autoNumberConfigurationSchema.optional(),
  valueHelpId: objectIdStringSchema.optional(),
  relationEntityId: objectIdStringSchema.optional(),
  relationMany: z.boolean().optional(),
  relationshipType: z.enum(relationshipTypes).optional(),
  relationshipId: objectIdStringSchema.optional(),
}).strict();

function validateCommonFieldRules(
  field: {
    type: EntityFieldType;
    required: boolean;
    unique: boolean;
    primaryKey?: boolean | undefined;
    defaultValue?: JsonValue | undefined;
    validation?: EntityFieldValidation | undefined;
    autoNumber?: AutoNumberConfiguration | undefined;
    valueHelpId?: string | undefined;
    relationEntityId?: string | undefined;
    relationMany?: boolean | undefined;
  },
  context: z.RefinementCtx,
): void {
  validateAutoNumberField(field, context);
  if (field.autoNumber && field.valueHelpId) context.addIssue({ code: "custom", path: ["valueHelpId"], message: "Auto number fields cannot use a Value Help." });
  if (field.valueHelpId && !["String", "Number", "Email", "Relation"].includes(field.type)) {
    context.addIssue({ code: "custom", path: ["valueHelpId"], message: "Value Help can only be assigned to String, Number, Email, or Relation fields." });
  }
  if (field.type === "Relation" && !field.relationEntityId) context.addIssue({ code: "custom", path: ["relationEntityId"], message: "Choose the entity this field relates to." });
  if (field.unique && (["Array", "Object", "Attachment", "Location"].includes(field.type) || field.type === "Relation" && field.relationMany)) context.addIssue({ code: "custom", path: ["unique"], message: "Array, Object, Attachment, Location, and multiple Relation fields cannot be unique." });
  if (field.primaryKey && (!field.required || !field.unique || !entityPrimaryKeyTypes.includes(field.type as EntityPrimaryKeyType))) context.addIssue({ code: "custom", path: ["primaryKey"], message: "A primary key must be a required, unique scalar field." });
  if (field.type !== "Number" && field.validation && (field.validation.min !== undefined || field.validation.max !== undefined)) context.addIssue({ code: "custom", path: ["validation"], message: "Minimum and maximum apply only to Number fields." });
  if (!(field.type === "String" || field.type === "Email") && field.validation && (field.validation.minLength !== undefined || field.validation.maxLength !== undefined)) context.addIssue({ code: "custom", path: ["validation"], message: "Length rules apply only to String and Email fields." });
}

export const valueHelpConfigOptionSchema = z.object({
  value: z.string().trim().min(1).max(200),
  label: z.string().trim().min(1).max(200).optional(),
}).strict();

const valueHelpInputBaseSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(valueHelpTypes),
  description: z.string().trim().max(300).optional(),
  options: z.array(valueHelpConfigOptionSchema).max(500).default([]),
  sourceEntityId: objectIdStringSchema.optional(),
  displayField: entityFieldNameSchema.optional(),
  secondaryField: entityFieldNameSchema.optional(),
}).strict();

function validateValueHelpInput(
  value: z.infer<typeof valueHelpInputBaseSchema>,
  context: z.RefinementCtx,
): void {
  if (value.type === "vhConfig") {
    if (value.options.length === 0) context.addIssue({ code: "custom", path: ["options"], message: "VH Config requires at least one selectable value." });
    const seen = new Set<string>();
    value.options.forEach((option, index) => {
      const key = option.value.trim().toLowerCase();
      if (seen.has(key)) context.addIssue({ code: "custom", path: ["options", index, "value"], message: "VH Config values must be unique." });
      seen.add(key);
    });
    if (value.sourceEntityId || value.displayField || value.secondaryField) {
      context.addIssue({ code: "custom", path: ["sourceEntityId"], message: "VH Config cannot specify a source entity or query display field." });
    }
    return;
  }
  if (!value.sourceEntityId) context.addIssue({ code: "custom", path: ["sourceEntityId"], message: "Choose a source entity for VH Query." });
  if (!value.displayField) context.addIssue({ code: "custom", path: ["displayField"], message: "Choose a denormalized display field for VH Query." });
  if (value.options.length > 0) context.addIssue({ code: "custom", path: ["options"], message: "VH Query loads records dynamically and cannot define static options." });
}

export const createValueHelpInputSchema = valueHelpInputBaseSchema.superRefine(validateValueHelpInput);
export const updateValueHelpInputSchema = valueHelpInputBaseSchema.superRefine(validateValueHelpInput);

export const appValueHelpDefinitionSchema: z.ZodType<AppValueHelpDefinition> = z.object({
  id: objectIdStringSchema,
  appId: objectIdStringSchema,
  workspaceId: objectIdStringSchema,
  name: z.string().trim().min(1).max(80),
  slug: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  type: z.enum(valueHelpTypes),
  description: z.string().max(300).optional(),
  options: z.array(valueHelpConfigOptionSchema),
  sourceEntityId: objectIdStringSchema.optional(),
  displayField: entityFieldNameSchema.optional(),
  secondaryField: entityFieldNameSchema.optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).strict();

function validateAutoNumberField(field: { type: EntityFieldType; required: boolean; unique: boolean; defaultValue?: JsonValue | undefined; autoNumber?: AutoNumberConfiguration | undefined }, context: z.RefinementCtx): void {
  if (!field.autoNumber) return;
  if (field.type !== "String" && field.type !== "Number") context.addIssue({ code: "custom", path: ["autoNumber"], message: "Auto number fields must use String or Number." });
  if (field.type === "Number" && (field.autoNumber.prefix || field.autoNumber.suffix)) context.addIssue({ code: "custom", path: ["autoNumber"], message: "Number fields cannot use a prefix or suffix. Choose String to format the generated value." });
  if (!field.required || !field.unique) context.addIssue({ code: "custom", path: ["autoNumber"], message: "Auto number fields must be required and unique." });
  if (field.defaultValue !== undefined) context.addIssue({ code: "custom", path: ["defaultValue"], message: "Auto number fields cannot have a default value." });
}

export const entityFieldSchema = entityFieldBaseSchema.superRefine((field, context) => {
  validateCommonFieldRules(field, context);
  if (field.type !== "Relation" && (field.relationEntityId || field.relationMany || field.relationshipType || field.relationshipId)) context.addIssue({ code: "custom", path: ["type"], message: "Relationship settings are only valid for Relation fields." });
  if (field.relationshipId && !field.relationshipType) context.addIssue({ code: "custom", path: ["relationshipType"], message: "Relationship-managed fields need a relationship type." });
  if (field.relationshipType && field.relationMany !== (field.relationshipType !== "one-to-one")) context.addIssue({ code: "custom", path: ["relationMany"], message: "Reference cardinality must match the relationship type." });
});

export const entityFieldsSchema = z.array(entityFieldSchema).max(100).superRefine((fields, context) => {
  const names = new Set<string>();
  let primaryKeyCount = 0;
  fields.forEach((field, index) => {
    const name = field.name.toLowerCase();
    if (names.has(name)) context.addIssue({ code: "custom", path: [index, "name"], message: "Field names must be unique within an entity." });
    names.add(name);
    if (field.primaryKey) {
      primaryKeyCount += 1;
      if (primaryKeyCount > 1) context.addIssue({ code: "custom", path: [index, "primaryKey"], message: "An entity can only have one primary key." });
    }
  });
});

export const entityDefinitionSchema: z.ZodType<EntityDefinition> = z.object({
  id: objectIdStringSchema,
  appId: objectIdStringSchema,
  name: z.string().trim().min(1).max(80),
  slug: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  fields: entityFieldsSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).strict();

export const entityRelationshipSchema: z.ZodType<EntityRelationship> = z.object({
  id: objectIdStringSchema,
  appId: objectIdStringSchema,
  name: z.string().trim().min(1).max(80),
  sourceEntityId: objectIdStringSchema,
  targetEntityId: objectIdStringSchema,
  type: z.enum(relationshipTypes),
  fieldName: entityFieldNameSchema,
  inverseFieldName: entityFieldNameSchema.optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).strict().superRefine((relationship, context) => {
  if (relationship.sourceEntityId === relationship.targetEntityId && relationship.fieldName.toLowerCase() === relationship.inverseFieldName?.toLowerCase()) {
    context.addIssue({ code: "custom", path: ["inverseFieldName"], message: "A self-relationship must use distinct source and inverse field keys." });
  }
});

const primaryKeySetupSchema = z.object({ name: entityFieldNameSchema, type: z.enum(entityPrimaryKeyTypes) }).strict();
export const createEntityInputSchema = z.object({ name: z.string().trim().min(1).max(80), primaryKey: primaryKeySetupSchema.default({ name: "id", type: "String" }) }).strict();
export const updateEntityInputSchema = z.object({ name: z.string().trim().min(1).max(80).optional() }).strict().refine((value) => value.name !== undefined, "Provide a new entity name.");
export const createEntityFieldInputSchema = entityFieldBaseSchema.omit({ id: true, relationshipId: true, relationshipType: true }).extend({ id: z.string().uuid().optional() }).strict().superRefine((field, context) => {
  validateCommonFieldRules(field, context);
  if (field.type !== "Relation" && (field.relationEntityId || field.relationMany)) context.addIssue({ code: "custom", path: ["type"], message: "Relationship settings are only valid for Relation fields." });
});
export const updateEntityFieldInputSchema = entityFieldBaseSchema.omit({ id: true, relationshipId: true, relationshipType: true }).strict().superRefine((field, context) => {
  validateCommonFieldRules(field, context);
  if (field.type !== "Relation" && (field.relationEntityId || field.relationMany)) context.addIssue({ code: "custom", path: ["type"], message: "Relationship settings are only valid for Relation fields." });
});
export const createRelationshipInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sourceEntityId: objectIdStringSchema,
  targetEntityId: objectIdStringSchema,
  type: z.enum(relationshipTypes),
  fieldName: entityFieldNameSchema,
  inverseFieldName: entityFieldNameSchema.optional(),
}).strict().superRefine((relationship, context) => {
  if (relationship.sourceEntityId === relationship.targetEntityId && relationship.fieldName.toLowerCase() === relationship.inverseFieldName?.toLowerCase()) {
    context.addIssue({ code: "custom", path: ["inverseFieldName"], message: "A self-relationship must use distinct source and inverse field keys." });
  }
});
export const updateRelationshipInputSchema = createRelationshipInputSchema;

const roleNameSchema = z.string().trim().min(1).max(80);
const accountRoleIdsSchema = z.array(objectIdStringSchema).max(100);
export const createAppRoleInputSchema = z.object({
  name: roleNameSchema,
  description: z.string().trim().max(500).optional(),
}).strict();
export const updateAppRoleInputSchema = createAppRoleInputSchema.partial().strict().refine((input) => input.name !== undefined || input.description !== undefined, "Provide a role name or description to update.");
export const createEndUserAccountInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(5).max(128),
  roleIds: accountRoleIdsSchema.min(1).default([]),
}).strict();
export const endUserLoginInputSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
}).strict();
export const endUserChangePasswordInputSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(5).max(128),
}).strict();
export const updateEndUserAccountInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().max(254).optional(),
  password: z.string().min(5).max(128).optional(),
  roleIds: accountRoleIdsSchema.optional(),
  isActive: z.boolean().optional(),
}).strict().refine((input) => Object.values(input).some((value) => value !== undefined), "Provide account changes to save.");
export const setAppPagePermissionInputSchema = z.object({
  roleId: objectIdStringSchema,
  pageId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  canView: z.boolean().default(true),
}).strict();

export interface ComponentNode {
  id: string;
  type: ComponentType;
  props: JsonObject;
  style?: Record<string, string | number> | undefined;
  animation?: AnimationConfiguration | undefined;
  dataBinding?: DataBindingConfiguration | undefined;
  dataAction?: DataActionConfiguration | undefined;
  children?: ComponentNode[] | undefined;
}

export interface AppAst {
  schemaVersion: 1;
  root: ComponentNode[];
}

export function normalizeAppAstHierarchy(ast: AppAst): AppAst;
export function normalizeAppAstHierarchy(ast: unknown): unknown;
export function normalizeAppAstHierarchy(value: unknown): unknown {
  if (typeof value !== "object" || value === null || !("root" in value) || !Array.isArray(value.root)) return value;
  const lifted: unknown[] = [];
  let changed = false;
  const normalizeNodes = (nodes: unknown[], parentType?: ComponentType): unknown[] => {
    const result: unknown[] = [];
    for (const rawNode of nodes) {
      if (typeof rawNode !== "object" || rawNode === null || !("type" in rawNode) || typeof rawNode.type !== "string" || !(componentTypes as readonly string[]).includes(rawNode.type)) {
        result.push(rawNode);
        continue;
      }

      const rawRecord = rawNode as Record<string, unknown>;
      const rawProps = typeof rawRecord.props === "object" && rawRecord.props !== null && !Array.isArray(rawRecord.props)
        ? { ...(rawRecord.props as Record<string, unknown>) }
        : {};
      if (rawRecord.props !== rawProps && (typeof rawRecord.props !== "object" || rawRecord.props === null || Array.isArray(rawRecord.props))) {
        changed = true;
      }

      let rawChildren = Array.isArray(rawRecord.children) ? rawRecord.children : undefined;
      if (!rawChildren && Array.isArray(rawProps.children)) {
        rawChildren = rawProps.children;
        delete rawProps.children;
        changed = true;
      }

      const normalizedChildren = rawChildren ? normalizeNodes(rawChildren, rawNode.type as ComponentType) : undefined;
      const node = {
        ...rawRecord,
        props: rawProps,
        ...(normalizedChildren !== undefined ? { children: normalizedChildren } : {}),
      };
      if (parentType && !canContainComponent(parentType, rawNode.type as ComponentType)) {
        lifted.push(node);
        changed = true;
      } else {
        result.push(node);
      }
    }
    return result;
  };
  const root = normalizeNodes(value.root);
  if (!changed && lifted.length === 0) return value;
  return { ...value, root: [...root, ...lifted] };
}

export interface AppPage {
  id: string;
  name: string;
  slug: string;
  ast: AppAst;
}

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema).max(2_000),
    z.record(z.string(), jsonValueSchema),
  ]),
);

export const jsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), jsonValueSchema);

const entityQueryFilterSchema = z.object({
  field: entityFieldNameSchema,
  operator: z.enum(entityQueryOperators),
  value: jsonValueSchema,
}).strict().superRefine((filter, context) => {
  if (filter.operator === "contains" && typeof filter.value !== "string") context.addIssue({ code: "custom", path: ["value"], message: "Contains filters require a text value." });
  if (filter.operator === "in" && (!Array.isArray(filter.value) || filter.value.length > 100)) context.addIssue({ code: "custom", path: ["value"], message: "In filters require a list of at most 100 values." });
  if (filter.operator !== "in" && Array.isArray(filter.value)) context.addIssue({ code: "custom", path: ["value"], message: "Only an in filter accepts a list of values." });
});
export const entityQueryInputSchema: z.ZodType<EntityQueryInput> = z.object({
  filters: z.array(entityQueryFilterSchema).max(20).default([]),
  recordId: objectIdStringSchema.optional(),
  sortBy: entityFieldNameSchema.optional(),
  groupBy: entityFieldNameSchema.optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  page: z.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
  includeRelations: z.boolean().default(true),
}).strict();

export const setAppDataPermissionInputSchema = z.object({
  roleId: objectIdStringSchema,
  entityId: objectIdStringSchema,
  canRead: z.boolean().default(false),
  canCreate: z.boolean().default(false),
  canUpdate: z.boolean().default(false),
  canDelete: z.boolean().default(false),
  ownRecordsOnly: z.boolean().default(false),
  ownerField: entityFieldNameSchema.optional(),
  readFields: z.array(entityFieldNameSchema).max(200),
  writeFields: z.array(entityFieldNameSchema).max(200),
  recordFilters: z.array(entityQueryFilterSchema).max(20).default([]),
}).strict();

export const createApiIntegrationInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().trim().url().max(2048),
  authType: z.enum(["none", "bearer", "apiKey"]),
  headerName: z.string().trim().min(1).max(80).optional(),
  secret: z.string().max(4096).optional(),
}).strict();

const workflowRestActionSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  type: z.literal("restRequest"),
  integrationId: objectIdStringSchema,
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string().trim().min(1).max(500),
  body: jsonObjectSchema.optional(),
}).strict();

const workflowNotificationActionSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  type: z.literal("inAppNotification"),
  recipientMode: z.enum(["actor", "recordOwner", "actorAndOwner", "role", "allUsers"]).default("actorAndOwner"),
  roleId: objectIdStringSchema.optional(),
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(500),
  kind: z.enum(["info", "success", "warning"]).default("info"),
}).strict().superRefine((action, context) => {
  if (action.recipientMode === "role" && !action.roleId) {
    context.addIssue({ code: "custom", path: ["roleId"], message: "Choose a role for role-targeted notifications." });
  }
});

export const appWorkflowInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean().default(true),
  trigger: z.object({ entityId: objectIdStringSchema, event: z.enum(["created", "updated", "deleted"]) }).strict(),
  actions: z.array(z.discriminatedUnion("type", [workflowRestActionSchema, workflowNotificationActionSchema])).min(1).max(20),
}).strict();

export const themeTokensSchema = z
  .object({
    background: z.string().max(64),
    surface: z.string().max(64),
    surfaceRaised: z.string().max(64),
    foreground: z.string().max(64),
    muted: z.string().max(64),
    primary: z.string().max(64),
    secondary: z.string().max(64),
    border: z.string().max(64),
    success: z.string().max(64),
    danger: z.string().max(64),
  })
  .strict() satisfies z.ZodType<ThemeTokens>;

export const themeConfigurationSchema: z.ZodType<ThemeConfiguration> = z
  .object({
    preset: z.enum(themePresets),
    overrides: themeTokensSchema.partial().optional(),
  })
  .strict();

export const animationConfigurationSchema: z.ZodType<AnimationConfiguration> = z
  .object({
    entrance: z.enum(entranceAnimationPresets).optional(),
    hover: z.enum(hoverAnimationPresets).optional(),
    durationMs: z.number().int().min(0).max(10_000).optional(),
    delayMs: z.number().int().min(0).max(60_000).optional(),
    staggerMs: z.number().int().min(0).max(5_000).optional(),
  })
  .strict();

export const dataBindingConfigurationSchema: z.ZodType<DataBindingConfiguration> = z
  .object({
    collectionName: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/).optional(),
    entityName: z.string().trim().min(1).max(80).optional(),
    field: z.string().min(1).max(128).optional(),
    groupBy: entityFieldNameSchema.optional(),
    recordId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    filters: z.array(entityQueryFilterSchema).max(20).optional(),
    sortBy: entityFieldNameSchema.optional(),
    sortOrder: z.enum(["asc", "desc"]).optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
    includeRelations: z.boolean().optional(),
    targetProp: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/).optional(),
    mode: z.enum(["record", "collection"]),
  })
  .strict()
  .refine((binding) => Boolean(binding.entityName || binding.collectionName), "Choose an entity or collection to bind.");

export const dataActionConfigurationSchema: z.ZodType<DataActionConfiguration> = z.object({
  entityName: z.string().trim().min(1).max(80),
  action: z.enum(["create", "update", "delete"]),
  recordId: z.string().trim().min(1).max(128).optional(),
}).strict();

const componentNodeSchema: z.ZodType<ComponentNode> = z.lazy(() =>
  z
    .object({
      id: z.string().uuid(),
      type: z.enum(componentTypes),
      props: jsonObjectSchema,
      style: z.record(z.string(), z.union([z.string().max(512), z.number()])).optional(),
      animation: animationConfigurationSchema.optional(),
      dataBinding: dataBindingConfigurationSchema.optional(),
      dataAction: dataActionConfigurationSchema.optional(),
      children: z.array(componentNodeSchema).max(200).optional(),
    })
    .strict(),
);

export const appAstSchema: z.ZodType<AppAst> = z
  .object({
    schemaVersion: z.literal(1),
    root: z.array(componentNodeSchema).max(500),
  })
  .strict()
  .superRefine((ast, context) => {
    const ids = new Set<string>();
    const pending: Array<{ node: ComponentNode; parent?: ComponentNode }> = ast.root.map((node) => ({ node }));
    while (pending.length > 0) {
      const current = pending.pop();
      if (!current) continue;
      const { node, parent } = current;
      if (ids.has(node.id)) {
        context.addIssue({
          code: "custom",
          path: ["root", node.id],
          message: "Component ids must be unique within an app AST.",
        });
      }
      ids.add(node.id);
      if (parent && !canContainComponent(parent.type, node.type)) {
        const message = parent.type === "Section" && node.type === "Container"
          ? "A Section cannot contain a Container. Put the Container outside the Section, or use a Grid, Stack, or Box inside it."
          : `${parent.type} cannot contain ${node.type}. Choose a component allowed inside ${parent.type}.`;
        context.addIssue({
          code: "custom",
          path: ["root", parent.id, "children", node.id],
          message,
        });
      }
      if (node.children) pending.push(...node.children.map((child) => ({ node: child, parent: node })));
    }
  });

export const appPageSchema: z.ZodType<AppPage> = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  name: z.string().trim().min(1).max(80),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),
  ast: appAstSchema,
}).strict();

export const appPagesSchema: z.ZodType<AppPage[]> = z.array(appPageSchema).min(1).max(100).superRefine((pages, context) => {
  const ids = new Set<string>();
  const slugs = new Set<string>();
  pages.forEach((page, index) => {
    if (ids.has(page.id)) context.addIssue({ code: "custom", path: [index, "id"], message: "Page ids must be unique within an app." });
    if (slugs.has(page.slug)) context.addIssue({ code: "custom", path: [index, "slug"], message: "Page slugs must be unique within an app." });
    ids.add(page.id);
    slugs.add(page.slug);
  });
});

export const emptyAppAst = (): AppAst => ({ schemaVersion: 1, root: [] });
export const defaultAppPages = (ast: AppAst = emptyAppAst()): AppPage[] => [{ id: "home", name: "Home", slug: "home", ast }];

/** Bounds recursive input before handing it to Zod, keeping hostile AST depth predictable. */
export function validateAppAst(value: unknown): AppAst {
  if (typeof value === "object" && value !== null && "root" in value) {
    const root = (value as { root?: unknown }).root;
    if (Array.isArray(root)) {
      const pending: Array<{ node: unknown; depth: number }> = root.map((node) => ({ node, depth: 1 }));
      let visited = 0;
      while (pending.length > 0) {
        const current = pending.pop();
        if (!current) continue;
        visited += 1;
        if (visited > 5_000) throw new Error("The app AST cannot contain more than 5,000 components.");
        if (current.depth > 40) throw new Error("The app AST cannot exceed 40 nested component levels.");
        if (typeof current.node !== "object" || current.node === null) continue;
        const candidate = current.node as { children?: unknown; props?: unknown };
        if (Array.isArray(candidate.children)) {
          for (const child of candidate.children) pending.push({ node: child, depth: current.depth + 1 });
        }
        if (typeof candidate.props === "object" && candidate.props !== null) {
          const jsonPending: Array<{ value: unknown; depth: number }> = Object.values(candidate.props).map((item) => ({ value: item, depth: 1 }));
          while (jsonPending.length > 0) {
            const item = jsonPending.pop();
            if (!item) continue;
            if (item.depth > 32) throw new Error("Component properties cannot exceed 32 nested JSON levels.");
            if (Array.isArray(item.value)) {
              for (const child of item.value) jsonPending.push({ value: child, depth: item.depth + 1 });
            } else if (typeof item.value === "object" && item.value !== null) {
              for (const child of Object.values(item.value)) jsonPending.push({ value: child, depth: item.depth + 1 });
            }
          }
        }
      }
    }
  }
  return appAstSchema.parse(value);
}
