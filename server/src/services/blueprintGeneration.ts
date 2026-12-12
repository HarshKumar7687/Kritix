import {
  componentTypes,
  entityFieldTypes,
  entityPrimaryKeyTypes,
  relationshipTypes,
  type EntityFieldType,
} from "@kritix/shared";
import { z } from "zod";
import { blueprintHierarchyNote } from "./blueprintPrompt.js";

const generatedFieldTypes = entityFieldTypes.filter((type) => type !== "Relation" && type !== "Attachment") as Exclude<EntityFieldType, "Relation" | "Attachment">[];
const safeName = z.string().trim().min(1).max(80).regex(/^[A-Za-z][A-Za-z0-9 &'_\/-]*$/);
const identifier = z.string().trim().min(1).max(64).regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const slug = z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const shortText = z.string().trim().min(1).max(1_000);
const textList = z.array(shortText).max(40);

const generatedBlueprintFieldSchema = z.object({
  key: identifier,
  label: z.string().trim().min(1).max(80),
  type: z.enum(generatedFieldTypes),
  required: z.boolean(),
  unique: z.boolean(),
  primaryKey: z.boolean(),
  autoNumber: z.object({
    enabled: z.boolean(),
    prefix: z.string().max(64),
    suffix: z.string().max(64),
    startAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  }).strict(),
  description: z.string().max(500),
}).strict();

const generatedBlueprintEntitySchema = z.object({
  name: safeName,
  fields: z.array(generatedBlueprintFieldSchema).min(1).max(60),
}).strict();

const generatedBlueprintRelationshipSchema = z.object({
  name: safeName,
  sourceEntity: safeName,
  targetEntity: safeName,
  type: z.enum(relationshipTypes),
  sourceFieldKey: identifier,
  inverseFieldKey: identifier,
  meaning: shortText,
}).strict();

const generatedBlueprintRoleSchema = z.object({
  name: safeName,
  description: shortText,
  pageSlugs: z.array(slug).max(20),
}).strict();

const generatedBlueprintDataBindingSchema = z.object({
  entityName: safeName,
  fieldKeys: z.array(identifier).max(60),
  relationshipKeys: z.array(identifier).max(60),
}).strict();

const generatedBlueprintFormSchema = z.object({
  entityName: safeName,
  action: z.enum(["create", "update"]),
  fieldKeys: z.array(identifier).min(1).max(60),
  submitLabel: shortText,
}).strict();

const generatedBlueprintDeleteActionSchema = z.object({
  entityName: safeName,
  confirmation: shortText,
}).strict();

const generatedBlueprintPageSchema = z.object({
  name: safeName,
  slug,
  purpose: shortText,
  visibleContent: shortText,
  components: z.array(z.enum(componentTypes)).min(1).max(componentTypes.length),
  dataBindings: z.array(generatedBlueprintDataBindingSchema).max(20),
  forms: z.array(generatedBlueprintFormSchema).max(20),
  deleteActions: z.array(generatedBlueprintDeleteActionSchema).max(20),
  interactions: textList,
}).strict();

const generatedBlueprintSearchSchema = z.object({
  entityName: safeName,
  searchFieldKeys: z.array(identifier).max(60),
  filterFieldKeys: z.array(identifier).max(60),
  sortFieldKeys: z.array(identifier).max(60),
}).strict();

const generatedBlueprintReportSchema = z.object({
  name: shortText,
  entityName: safeName,
  fieldKeys: z.array(identifier).max(60),
  groupByFieldKeys: z.array(identifier).max(60),
}).strict();

export const generatedBlueprintDataSchema = z.object({
  appName: z.string().trim().min(1).max(120),
  overview: shortText,
  goals: textList,
  assumptions: textList,
  roles: z.array(generatedBlueprintRoleSchema).max(12),
  pages: z.array(generatedBlueprintPageSchema).max(20),
  entities: z.array(generatedBlueprintEntitySchema).max(20),
  relationships: z.array(generatedBlueprintRelationshipSchema).max(60),
  crudWorkflows: textList,
  businessRules: textList,
  searchAndSort: textList,
  searchDefinitions: z.array(generatedBlueprintSearchSchema).max(20),
  reportNotes: textList,
  reports: z.array(generatedBlueprintReportSchema).max(30),
  theme: shortText,
  securityNotes: textList,
  integrations: shortText,
  acceptanceCriteria: textList,
  clarifications: z.array(shortText).max(10),
}).strict();

export type GeneratedBlueprintData = z.infer<typeof generatedBlueprintDataSchema>;

function normalized(value: string): string {
  return value.trim().toLowerCase();
}

function generatedInternalKeyName(entityName: string, existingKeys: Set<string>): string {
  const words = entityName.match(/[A-Za-z0-9]+/g) ?? ["entity"];
  const base = words.map((word, index) =>
    index === 0 ? word[0]!.toLowerCase() + word.slice(1) : word[0]!.toUpperCase() + word.slice(1),
  ).join("");
  const preferred = `${base}Key`;
  if (!existingKeys.has(normalized(preferred))) return preferred;
  let suffix = "InternalKey";
  let candidate = `${base}${suffix}`;
  let index = 2;
  while (existingKeys.has(normalized(candidate))) {
    suffix = `InternalKey${index}`;
    candidate = `${base}${suffix}`;
    index += 1;
  }
  return candidate;
}

function fieldLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function canonicalTerm(value: string): string {
  const lower = value.toLowerCase();
  if (["add", "new", "create", "creates", "created"].includes(lower)) return "create";
  if (["edit", "edits", "update", "updates", "updated", "modify", "modifies"].includes(lower)) return "update";
  if (lower.endsWith("ies") && lower.length > 4) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith("oes") && lower.length > 4) return lower.slice(0, -2);
  if (lower.endsWith("s") && !/(?:ss|us|is)$/.test(lower) && lower.length > 3) return lower.slice(0, -1);
  return lower;
}

function terms(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(canonicalTerm);
}

function uniqueTerms(value: string): Set<string> {
  return new Set(terms(value));
}

function sameTerms(left: Set<string>, right: Set<string>): boolean {
  return left.size === right.size && [...left].every((term) => right.has(term));
}

function roleSlugMatchesPage(slug: string, page: GeneratedBlueprintData["pages"][number], data: GeneratedBlueprintData): boolean {
  const roleTerms = uniqueTerms(slug);
  const pageTerms = uniqueTerms(`${page.name} ${page.slug}`);
  if (sameTerms(roleTerms, pageTerms)) return true;
  const referencedEntityNames = [
    ...page.dataBindings.map((binding) => binding.entityName),
    ...page.forms.map((form) => form.entityName),
  ];
  for (const entityName of referencedEntityNames) {
    const entity = data.entities.find((candidate) => normalized(candidate.name) === normalized(entityName));
    if (!entity) continue;
    for (const roleTerm of roleTerms) {
      for (const entityTerm of terms(entity.name)) {
        if (roleTerm === entityTerm || roleTerm.length < 4 || !entityTerm.includes(roleTerm)) continue;
        const aliasedPageTerms = new Set(pageTerms);
        aliasedPageTerms.delete(entityTerm);
        aliasedPageTerms.add(roleTerm);
        if (sameTerms(roleTerms, aliasedPageTerms)) return true;
      }
    }
  }
  return false;
}

function sourceExplicitlyGrantsPage(source: string, roleName: string, slug: string): boolean {
  const roleTerms = [...uniqueTerms(roleName)];
  const pageTerms = [...uniqueTerms(slug)];
  if (!source.trim()) return false;
  const clauses = source.split(/(?:[.!?;\n]+|,\s*(?:but|however|except)\b)/i);
  return clauses.some((clause) => {
    const clauseTerms = uniqueTerms(clause);
    if (!roleTerms.every((term) => clauseTerms.has(term)) || !pageTerms.every((term) => clauseTerms.has(term))) return false;
    if (/\b(?:cannot|can't|must not|not allowed|no access|denied|excluding|except)\b/i.test(clause)) return false;
    return /\b(?:can|may|has|have|access|accessible|allow|allowed|grant|granted|manage|create|add|edit|update|import|view|browse|use|assigned|permission)\b/i.test(clause);
  });
}

function roleReferencedPage(slug: string, data: GeneratedBlueprintData): GeneratedBlueprintData["pages"][number] | undefined {
  const slugTerms = terms(slug);
  if (slugTerms.includes("dashboard") && data.entities.length > 0) {
    const bindings = data.entities.map((entity) => {
      const visibleFields = entity.fields.filter((field) => !field.primaryKey && !field.autoNumber.enabled);
      const fieldKeys = (visibleFields.length > 0 ? visibleFields : entity.fields.slice(0, 1)).map((field) => field.key);
      return { entityName: entity.name, fieldKeys, relationshipKeys: [] };
    });
    return {
      name: slug.split("-").map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join(" "),
      slug,
      purpose: "Summarize application records and recent activity.",
      visibleContent: "An overview of record totals and recent entries across the workspace.",
      components: ["Heading", "Text", "Stat", "Repeater"],
      dataBindings: bindings,
      forms: [],
      deleteActions: [],
      interactions: [],
    };
  }

  const action = slugTerms.includes("create") ? "create" : slugTerms.includes("update") ? "update" : undefined;
  if (!action) return undefined;
  const subjectTerms = slugTerms.filter((term) => term !== action);
  const entityMatches = data.entities.filter((entity) => {
    const nameTerms = terms(entity.name);
    return subjectTerms.some((subject) => nameTerms.some((name) =>
      subject === name || (subject.length >= 4 && name.includes(subject)) || (name.length >= 4 && subject.includes(name)),
    ));
  });
  if (entityMatches.length !== 1) return undefined;

  const entity = entityMatches[0];
  if (!entity) return undefined;
  const editableFields = entity.fields.filter((field) => !field.primaryKey && !field.autoNumber.enabled).map((field) => field.key);
  if (editableFields.length === 0) return undefined;
  const isCreate = action === "create";
  return {
    name: `${isCreate ? "Add" : "Edit"} ${entity.name}`,
    slug,
    purpose: `${isCreate ? "Create" : "Update"} ${entity.name} records.`,
    visibleContent: `A labeled ${isCreate ? "creation" : "editing"} form for ${entity.name} records.`,
    components: isCreate ? ["Heading", "Form", "Input", "Button"] : ["Heading", "Repeater", "Form", "Input", "Button"],
    dataBindings: [{ entityName: entity.name, fieldKeys: editableFields, relationshipKeys: [] }],
    forms: [{
      entityName: entity.name,
      action,
      fieldKeys: editableFields,
      submitLabel: isCreate ? `Save ${entity.name}` : `Update ${entity.name}`,
    }],
    deleteActions: [],
    interactions: [isCreate ? `Submit the form to create a ${entity.name} record.` : `Select an existing ${entity.name} record before updating it.`],
  };
}

function addClarifications(data: GeneratedBlueprintData, items: string[]): void {
  const unique = [...new Set([...data.clarifications, ...items].map((item) => item.trim()).filter(Boolean))];
  if (unique.length > 0) data.clarifications = [`Please clarify: ${unique.join(" ")}`];
}

export function normalizeGeneratedBlueprintData(input: GeneratedBlueprintData, sourceDescription = ""): GeneratedBlueprintData {
  const data = structuredClone(input);
  const assumptions: string[] = [];
  const clarifications: string[] = [];

  const missingPageRoles = new Map<string, GeneratedBlueprintData["roles"]>();
  for (const role of data.roles) {
    const canonicalSlugs: string[] = [];
    for (const pageSlug of role.pageSlugs) {
      const candidates = data.pages.filter((page) => roleSlugMatchesPage(pageSlug, page, data));
      if (candidates.length === 1) {
        canonicalSlugs.push(candidates[0]!.slug);
      } else if (candidates.length > 1) {
        clarifications.push(`Role "${role.name}" page reference "${pageSlug}" matches multiple declared pages.`);
        canonicalSlugs.push(pageSlug);
      } else {
        canonicalSlugs.push(pageSlug);
        const roles = missingPageRoles.get(pageSlug) ?? [];
        roles.push(role);
        missingPageRoles.set(pageSlug, roles);
      }
    }
    role.pageSlugs = [...new Set(canonicalSlugs)];
  }
  for (const [pageSlug, roles] of missingPageRoles) {
    const unconfirmedRoles = roles.filter((role) => !sourceExplicitlyGrantsPage(sourceDescription, role.name, pageSlug));
    if (unconfirmedRoles.length > 0) {
      clarifications.push(
        `The app description does not confirm the "${pageSlug}" page grant for ${unconfirmedRoles.map((role) => `"${role.name}"`).join(", ")}.`,
      );
      continue;
    }
    const page = roleReferencedPage(pageSlug, data);
    if (!page) {
      clarifications.push(`Role reference "${pageSlug}" does not identify a supported page purpose and data target.`);
      continue;
    }
    const nameCollision = data.pages.some((candidate) => normalized(candidate.name) === normalized(page.name));
    if (nameCollision) {
      clarifications.push(`Role reference "${pageSlug}" conflicts with an existing page named "${page.name}".`);
      continue;
    }
    data.pages.push(page);
  }

  const entitiesByName = new Map(data.entities.map((entity) => [normalized(entity.name), entity]));
  const relationshipFields = new Map<string, Map<string, string>>();
  const registerRelationshipKeys = (relationship: GeneratedBlueprintData["relationships"][number]): void => {
    const declaredRelationshipFields: Array<[string, string]> = [
      [relationship.sourceEntity, relationship.sourceFieldKey],
      [relationship.targetEntity, relationship.inverseFieldKey],
    ];
    for (const [entityName, fieldKey] of declaredRelationshipFields) {
      const entity = entitiesByName.get(normalized(entityName));
      if (!entity) continue;
      const entityKey = normalized(entity.name);
      const keys = relationshipFields.get(entityKey) ?? new Map<string, string>();
      keys.set(normalized(fieldKey), fieldKey);
      relationshipFields.set(entityKey, keys);
    }
  };
  for (const relationship of data.relationships) {
    const source = entitiesByName.get(normalized(relationship.sourceEntity));
    const target = entitiesByName.get(normalized(relationship.targetEntity));
    if (source) relationship.sourceEntity = source.name;
    if (target) relationship.targetEntity = target.name;
    if (!source) {
      clarifications.push(`Relationship "${relationship.name}" references undeclared source entity "${relationship.sourceEntity}".`);
    }
    if (!target) {
      clarifications.push(`Relationship "${relationship.name}" references undeclared target entity "${relationship.targetEntity}".`);
    }
    registerRelationshipKeys(relationship);
  }

  const singularOrPluralMatch = (key: string, candidateEntityName: string): boolean => {
    const a = normalized(key).replace(/[_-]+/g, "");
    const b = normalized(candidateEntityName).replace(/[^a-z0-9]/g, "");
    return Boolean(a && b && (a === b || a === `${b}s` || a === `${b}es` || `${a}s` === b || `${a}es` === b));
  };

  const uniqueRelationKey = (entityName: string, baseKey: string): string => {
    const entity = entitiesByName.get(normalized(entityName));
    const taken = new Set<string>([
      ...(entity?.fields.map((f) => normalized(f.key)) ?? []),
      ...(relationshipFields.get(normalized(entityName))?.keys() ?? []),
    ]);
    let candidate = baseKey.replace(/[^A-Za-z0-9_]/g, "") || "items";
    if (!/^[A-Za-z]/.test(candidate)) candidate = `rel_${candidate}`;
    if (!taken.has(normalized(candidate))) return candidate;
    let index = 2;
    while (taken.has(normalized(`${candidate}${index}`))) index += 1;
    return `${candidate}${index}`;
  };

  // Reconcile page dataBindings.relationshipKeys: map aliases, move ordinary fields back to fieldKeys,
  // synthesize obvious missing links to declared target entities, or prune unbacked hallucinated keys.
  for (const page of data.pages) {
    for (const binding of page.dataBindings) {
      const entity = entitiesByName.get(normalized(binding.entityName));
      if (!entity) continue;
      binding.entityName = entity.name;
      const entityFieldsMap = new Map(entity.fields.map((f) => [normalized(f.key), f.key]));
      const reconciledRelations: string[] = [];

      for (const relKey of binding.relationshipKeys) {
        const entityRelMap = relationshipFields.get(normalized(entity.name));
        const exactRel = entityRelMap?.get(normalized(relKey));
        if (exactRel) {
          reconciledRelations.push(exactRel);
          continue;
        }
        const plainField = entityFieldsMap.get(normalized(relKey));
        if (plainField) {
          if (!binding.fieldKeys.some((k) => normalized(k) === normalized(plainField))) {
            binding.fieldKeys.push(plainField);
          }
          continue;
        }
        // Check if an existing relationship between `entity` and a matching other entity uses a different key.
        const matchingExistingRel = data.relationships.find((rel) => {
          const otherEntity = normalized(rel.sourceEntity) === normalized(entity.name)
            ? rel.targetEntity
            : normalized(rel.targetEntity) === normalized(entity.name)
              ? rel.sourceEntity
              : undefined;
          return otherEntity !== undefined && singularOrPluralMatch(relKey, otherEntity);
        });
        if (matchingExistingRel) {
          const resolvedKey = normalized(matchingExistingRel.sourceEntity) === normalized(entity.name)
            ? matchingExistingRel.sourceFieldKey
            : matchingExistingRel.inverseFieldKey;
          reconciledRelations.push(resolvedKey);
          continue;
        }
        // Check if relKey names another declared entity (e.g. Product binding -> "collection" -> Collection).
        const targetEntity = data.entities.find((candidate) =>
          normalized(candidate.name) !== normalized(entity.name) && singularOrPluralMatch(relKey, candidate.name),
        );
        if (targetEntity) {
          const cleanKey = /^[A-Za-z][A-Za-z0-9_]*$/.test(relKey.trim()) ? relKey.trim() : targetEntity.name.toLowerCase();
          const inverseBase = `${entity.name.replace(/[^A-Za-z0-9]/g, "")}s`;
          const inverseLower = `${inverseBase[0]?.toLowerCase() ?? "r"}${inverseBase.slice(1)}`;
          const newRel = {
            name: `${targetEntity.name} ${entity.name}s`,
            sourceEntity: targetEntity.name,
            targetEntity: entity.name,
            type: "one-to-many" as const,
            sourceFieldKey: uniqueRelationKey(targetEntity.name, inverseLower),
            inverseFieldKey: uniqueRelationKey(entity.name, cleanKey),
            meaning: `Associates each ${entity.name} with its ${targetEntity.name}.`,
          };
          data.relationships.push(newRel);
          registerRelationshipKeys(newRel);
          reconciledRelations.push(newRel.inverseFieldKey);
          const note = `Added declared relationship "${newRel.name}" for ${entity.name}.${newRel.inverseFieldKey} referencing ${targetEntity.name}.`;
          if (!assumptions.includes(note)) assumptions.push(note);
          continue;
        }
        const pruned = `Removed unbacked relationship reference "${entity.name}.${relKey}" from page "${page.name}".`;
        if (!assumptions.includes(pruned)) assumptions.push(pruned);
      }
      binding.relationshipKeys = [...new Set(reconciledRelations)];
    }
  }

  // Promote any plain non-key entity fields that duplicate declared relationship keys
  // so small models don't fail validation when listing the same relation in both sections.
  for (const entity of data.entities) {
    const relationKeys = relationshipFields.get(normalized(entity.name));
    if (!relationKeys || relationKeys.size === 0) continue;
    const retainedFields = entity.fields.filter((field) => {
      if (field.primaryKey || field.autoNumber.enabled) return true;
      if (!relationKeys.has(normalized(field.key))) return true;
      const note = `Promoted ${entity.name}.${field.key} from plain field to its declared relationship.`;
      if (!assumptions.includes(note)) assumptions.push(note);
      return false;
    });
    if (retainedFields.length > 0) entity.fields = retainedFields;
  }

  const stripRelationshipKeys = (entityName: string, keys: string[]): string[] => {
    const relationKeys = relationshipFields.get(normalized(entityName));
    if (!relationKeys || relationKeys.size === 0) return keys;
    return keys.filter((key) => !relationKeys.has(normalized(key)));
  };

  const missingFieldKeys = new Map<string, Set<string>>();
  const reconcileEntityFields = (entityName: string, fieldKeys: string[], form = false): void => {
    const entity = entitiesByName.get(normalized(entityName));
    if (!entity) return;
    const relationKeys = relationshipFields.get(normalized(entity.name));
    const fields = new Map(entity.fields.map((field) => [normalized(field.key), field.key]));
    for (let index = 0; index < fieldKeys.length; index += 1) {
      const key = fieldKeys[index];
      if (!key) continue;
      if (relationKeys?.has(normalized(key))) continue;
      const exact = fields.get(normalized(key));
      if (exact) {
        fieldKeys[index] = exact;
        continue;
      }
      const missing = missingFieldKeys.get(normalized(entity.name)) ?? new Set<string>();
      missing.add(key);
      missingFieldKeys.set(normalized(entity.name), missing);
      const kind = form ? "editable form" : "data";
      const assumption = `Added ${entity.name}.${key} as an optional String field because it is explicitly referenced by a ${kind} but missing from the entity field list; confirm its type.`;
      if (!assumptions.includes(assumption)) assumptions.push(assumption);
    }
  };

  for (const page of data.pages) {
    page.components = [...new Set(page.components)];
    if (!page.components.includes("Heading")) page.components.unshift("Heading");
    if (page.forms.length > 0 && !page.components.includes("Form")) page.components.push("Form");
    if (page.deleteActions.length > 0 && !page.components.includes("Button")) page.components.push("Button");
    if (page.components.length === 1) page.components.push("Text");
    for (const binding of page.dataBindings) {
      const entity = entitiesByName.get(normalized(binding.entityName));
      if (entity) binding.entityName = entity.name;
      const relationKeys = relationshipFields.get(normalized(binding.entityName));
      if (relationKeys && relationKeys.size > 0) {
        const movedToRelations: string[] = [];
        binding.fieldKeys = binding.fieldKeys.filter((key) => {
          const matchedRelation = relationKeys.get(normalized(key));
          if (matchedRelation) {
            movedToRelations.push(matchedRelation);
            return false;
          }
          return true;
        });
        binding.relationshipKeys = [...new Set([
          ...binding.relationshipKeys.map((key) => relationKeys.get(normalized(key)) ?? key),
          ...movedToRelations,
        ])];
      }
      reconcileEntityFields(binding.entityName, binding.fieldKeys);
      if (binding.fieldKeys.length === 0 && binding.relationshipKeys.length === 0 && entity) {
        const fallbackKeys = entity.fields.filter((f) => !f.primaryKey).slice(0, 2).map((f) => f.key);
        if (fallbackKeys.length > 0) binding.fieldKeys = fallbackKeys;
      }
    }
    page.dataBindings = page.dataBindings.filter((binding) => binding.fieldKeys.length > 0 || binding.relationshipKeys.length > 0);
    for (const form of page.forms) {
      const entity = entitiesByName.get(normalized(form.entityName));
      if (entity) form.entityName = entity.name;
      form.fieldKeys = stripRelationshipKeys(form.entityName, form.fieldKeys);
      if (entity) {
        form.fieldKeys = form.fieldKeys.filter((key) => {
          const matched = entity.fields.find((candidate) => normalized(candidate.key) === normalized(key));
          return !(matched?.primaryKey || matched?.autoNumber.enabled);
        });
        if (form.fieldKeys.length === 0) {
          form.fieldKeys = entity.fields.filter((candidate) => !candidate.primaryKey && !candidate.autoNumber.enabled).map((candidate) => candidate.key);
        }
      }
      reconcileEntityFields(form.entityName, form.fieldKeys, true);
    }
    page.forms = page.forms.filter((form) => form.fieldKeys.length > 0);
    for (const action of page.deleteActions) {
      const entity = entitiesByName.get(normalized(action.entityName));
      if (entity) action.entityName = entity.name;
    }
  }
  for (const definition of data.searchDefinitions) {
    const entity = entitiesByName.get(normalized(definition.entityName));
    if (entity) definition.entityName = entity.name;
    definition.searchFieldKeys = stripRelationshipKeys(definition.entityName, definition.searchFieldKeys);
    definition.filterFieldKeys = stripRelationshipKeys(definition.entityName, definition.filterFieldKeys);
    definition.sortFieldKeys = stripRelationshipKeys(definition.entityName, definition.sortFieldKeys);
    reconcileEntityFields(definition.entityName, definition.searchFieldKeys);
    reconcileEntityFields(definition.entityName, definition.filterFieldKeys);
    reconcileEntityFields(definition.entityName, definition.sortFieldKeys);
  }
  for (const report of data.reports) {
    const entity = entitiesByName.get(normalized(report.entityName));
    if (entity) report.entityName = entity.name;
    report.fieldKeys = stripRelationshipKeys(report.entityName, report.fieldKeys);
    report.groupByFieldKeys = stripRelationshipKeys(report.entityName, report.groupByFieldKeys);
    reconcileEntityFields(report.entityName, report.fieldKeys);
    reconcileEntityFields(report.entityName, report.groupByFieldKeys);
  }
  for (const [entityKey, keys] of missingFieldKeys) {
    const entity = entitiesByName.get(entityKey);
    if (!entity) continue;
    for (const key of keys) {
      if (entity.fields.some((field) => normalized(field.key) === normalized(key))) continue;
      entity.fields.push({
        key,
        label: fieldLabel(key),
        type: "String",
        required: false,
        unique: false,
        primaryKey: false,
        autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 },
        description: "Added because this field is explicitly referenced by the generated page or query structure.",
      });
    }
  }

  for (const entity of data.entities) {
    for (const field of entity.fields) {
      if (field.primaryKey) {
        if (!(entityPrimaryKeyTypes as readonly string[]).includes(field.type)) {
          assumptions.push(`Normalized internal key ${entity.name}.${field.key} to String because its original type cannot be a Kritix primary key.`);
          field.type = "String";
        }
        if (!field.required || !field.unique) {
          assumptions.push(`Marked internal key ${entity.name}.${field.key} as required and unique, as required for Kritix primary keys.`);
          field.required = true;
          field.unique = true;
        }
      }
      if (!field.autoNumber.enabled) continue;
      if (field.type !== "String" || !field.required || !field.unique) {
        assumptions.push(
          `Normalized ${entity.name}.${field.key} to a required, unique String so its explicitly configured auto-number remains supported by Kritix.`,
        );
        field.type = "String";
        field.required = true;
        field.unique = true;
      }
    }
    const autoNumberedPrimaryKeys = entity.fields.filter((field) => field.primaryKey && field.autoNumber.enabled);
    for (const field of autoNumberedPrimaryKeys) {
      field.primaryKey = false;
    }
    if (!entity.fields.some((field) => field.primaryKey) && entity.fields.length < 60) {
      const existingKeys = new Set(entity.fields.map((field) => normalized(field.key)));
      const key = generatedInternalKeyName(entity.name, existingKeys);
      assumptions.push(`Added ${entity.name}.${key} as the internal required, unique String primary key used by Kritix.`);
      entity.fields.unshift({
        key,
        label: `${entity.name} Key`,
        type: "String",
        required: true,
        unique: true,
        primaryKey: true,
        autoNumber: { enabled: false, prefix: "", suffix: "", startAt: 1 },
        description: "Internal primary key generated by Kritix; not user-entered.",
      });
    }
    const internalKey = entity.fields.find((field) => field.primaryKey)?.key;
    for (const field of autoNumberedPrimaryKeys) {
      if (!internalKey) continue;
      assumptions.push(
        `Kept ${entity.name}.${field.key} as a generated auto-number field and separated it from internal primary key ${entity.name}.${internalKey}; one field cannot serve both purposes in Kritix.`,
      );
    }
  }
  addClarifications(data, clarifications);
  data.assumptions.push(...assumptions.filter((assumption) => !data.assumptions.includes(assumption)));
  return data;
}

function addUniqueName(issues: string[], names: Set<string>, name: string, kind: string): void {
  const key = normalized(name);
  if (names.has(key)) issues.push(`${kind} "${name}" is duplicated.`);
  names.add(key);
}

export function generatedBlueprintSemanticIssues(data: GeneratedBlueprintData): string[] {
  if (data.clarifications.length > 0) return [];
  const issues: string[] = [];
  if (data.pages.length === 0) issues.push("No pages were defined; describe the initial pages the app needs.");
  if (data.entities.length === 0) issues.push("No entities were defined; describe the records the app must store.");
  if (data.roles.length === 0) issues.push("No roles or page-access policy were defined; specify who can access the app pages.");
  if (data.goals.length === 0) issues.push("No product goals were defined; add at least one goal.");
  if (data.acceptanceCriteria.length === 0) issues.push("No acceptance criteria were defined; describe how to verify the app.");
  if (issues.length > 0) return issues;

  const pagesBySlug = new Map<string, GeneratedBlueprintData["pages"][number]>();
  const pageNames = new Set<string>();
  for (const page of data.pages) {
    addUniqueName(issues, pageNames, page.name, "Page name");
    if (pagesBySlug.has(page.slug)) issues.push(`Page slug "${page.slug}" is duplicated.`);
    pagesBySlug.set(page.slug, page);
    if (!page.components.includes("Heading")) issues.push(`Page "${page.name}" must include a Heading component.`);
    if (page.components.length < 2) issues.push(`Page "${page.name}" needs useful visible content in addition to its heading.`);
  }

  const roleNames = new Set<string>();
  const pagesPerRole = new Map<string, Set<string>>();
  for (const role of data.roles) {
    addUniqueName(issues, roleNames, role.name, "Role");
    const assigned = new Set<string>();
    for (const pageSlug of role.pageSlugs) {
      if (!pagesBySlug.has(pageSlug)) issues.push(`Role "${role.name}" references undeclared page slug "${pageSlug}".`);
      if (assigned.has(pageSlug)) issues.push(`Role "${role.name}" repeats page grant "${pageSlug}".`);
      assigned.add(pageSlug);
    }
    if (assigned.size === 0) issues.push(`Role "${role.name}" has no explicit page grants.`);
    pagesPerRole.set(normalized(role.name), assigned);
  }
  for (const page of data.pages) {
    const access = [...pagesPerRole.entries()].filter(([, pages]) => pages.has(page.slug));
    if (access.length === 0) issues.push(`Page "${page.name}" has no explicit role grant; clarify its access instead of assuming one.`);
  }

  const entitiesByName = new Map<string, GeneratedBlueprintData["entities"][number]>();
  const entityNames = new Set<string>();
  for (const entity of data.entities) {
    addUniqueName(issues, entityNames, entity.name, "Entity");
    const entityKey = normalized(entity.name);
    if (entitiesByName.has(entityKey)) continue;
    entitiesByName.set(entityKey, entity);
    if (entity.fields.length > 60) issues.push(`Entity "${entity.name}" exceeds the supported 60-field limit after normalization.`);
    const fields = new Set<string>();
    let primaryKeys = 0;
    for (const field of entity.fields) {
      const fieldKey = normalized(field.key);
      if (fields.has(fieldKey)) issues.push(`Entity "${entity.name}" repeats field key "${field.key}".`);
      fields.add(fieldKey);
      if (field.unique && ["Array", "Object", "Location"].includes(field.type)) {
        issues.push(`Entity "${entity.name}" field "${field.key}" of type ${field.type} cannot be unique.`);
      }
      if (field.primaryKey) {
        primaryKeys += 1;
        if (!field.required || !field.unique) issues.push(`Primary key "${entity.name}.${field.key}" must be required and unique.`);
        if (!(entityPrimaryKeyTypes as readonly string[]).includes(field.type)) {
          issues.push(`Primary key "${entity.name}.${field.key}" uses unsupported type "${field.type}".`);
        }
        if (field.autoNumber.enabled) issues.push(`Primary key "${entity.name}.${field.key}" cannot be an auto-number field.`);
      }
      if (field.autoNumber.enabled && (field.type !== "String" || !field.required || !field.unique)) {
        issues.push(`Auto-number field "${entity.name}.${field.key}" must be a required, unique String.`);
      }
    }
    if (primaryKeys !== 1) issues.push(`Entity "${entity.name}" must declare exactly one internal primary-key field.`);
  }

  const relationshipNames = new Set<string>();
  const relationFields = new Map<string, Set<string>>();
  for (const relationship of data.relationships) {
    addUniqueName(issues, relationshipNames, relationship.name, "Relationship");
    const sourceKey = normalized(relationship.sourceEntity);
    const targetKey = normalized(relationship.targetEntity);
    const source = entitiesByName.get(sourceKey);
    const target = entitiesByName.get(targetKey);
    if (!source || !target) {
      issues.push(`Relationship "${relationship.name}" must reference exact entities declared in Backend Entities.`);
      continue;
    }
    const sourceField = normalized(relationship.sourceFieldKey);
    const inverseField = normalized(relationship.inverseFieldKey);
    if (sourceKey === targetKey && sourceField === inverseField) {
      issues.push(`Self-relationship "${relationship.name}" must use distinct source and inverse field keys.`);
    }
    if (source.fields.some((field) => normalized(field.key) === sourceField) ||
        target.fields.some((field) => normalized(field.key) === inverseField)) {
      issues.push(`Relationship "${relationship.name}" keys cannot duplicate ordinary entity fields.`);
    }
    const sourceRelationFields = relationFields.get(sourceKey) ?? new Set<string>();
    const targetRelationFields = relationFields.get(targetKey) ?? new Set<string>();
    if (sourceRelationFields.has(sourceField) || targetRelationFields.has(inverseField)) {
      issues.push(`Relationship "${relationship.name}" reuses an existing relationship field key.`);
    }
    sourceRelationFields.add(sourceField);
    targetRelationFields.add(inverseField);
    relationFields.set(sourceKey, sourceRelationFields);
    relationFields.set(targetKey, targetRelationFields);
  }

  const validateFields = (entityName: string, keys: string[], context: string): void => {
    const entity = entitiesByName.get(normalized(entityName));
    if (!entity) {
      issues.push(`${context} references undeclared entity "${entityName}".`);
      return;
    }
    const fieldNames = new Set(entity.fields.map((field) => normalized(field.key)));
    for (const key of keys) {
      if (!fieldNames.has(normalized(key))) issues.push(`${context} references undeclared field "${entityName}.${key}".`);
    }
  };
  const relationshipFieldExists = (entityName: string, key: string): boolean =>
    relationFields.get(normalized(entityName))?.has(normalized(key)) ?? false;

  for (const page of data.pages) {
    for (const binding of page.dataBindings) {
      validateFields(binding.entityName, binding.fieldKeys, `Page "${page.name}"`);
      if (binding.fieldKeys.length === 0 && binding.relationshipKeys.length === 0) {
        issues.push(`Page "${page.name}" has an empty data binding for "${binding.entityName}".`);
      }
      for (const key of binding.relationshipKeys) {
        if (!relationshipFieldExists(binding.entityName, key)) {
          issues.push(`Page "${page.name}" references undeclared relationship field "${binding.entityName}.${key}".`);
        }
      }
    }
    for (const form of page.forms) {
      validateFields(form.entityName, form.fieldKeys, `Page "${page.name}" form`);
      const entity = entitiesByName.get(normalized(form.entityName));
      for (const key of form.fieldKeys) {
        const field = entity?.fields.find((candidate) => normalized(candidate.key) === normalized(key));
        if (field?.primaryKey || field?.autoNumber.enabled) {
          issues.push(`Page "${page.name}" form cannot edit internal or auto-number field "${form.entityName}.${key}".`);
        }
      }
      if (!page.components.includes("Form")) issues.push(`Page "${page.name}" defines a form but omits the Form component.`);
    }
    for (const action of page.deleteActions) {
      if (!entitiesByName.has(normalized(action.entityName))) issues.push(`Page "${page.name}" delete action references undeclared entity "${action.entityName}".`);
      if (!page.components.includes("Button")) issues.push(`Page "${page.name}" defines a delete action but omits the Button component.`);
    }
  }
  for (const search of data.searchDefinitions) {
    validateFields(search.entityName, [...search.searchFieldKeys, ...search.filterFieldKeys, ...search.sortFieldKeys], "Search and filter definitions");
  }
  for (const report of data.reports) {
    validateFields(report.entityName, [...report.fieldKeys, ...report.groupByFieldKeys], `Report "${report.name}"`);
  }

  return [...new Set(issues)];
}

function text(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
}

function plainDetailText(value: string): string {
  return text(value).replace(/`/g, "");
}

function bulletList(values: string[], emptyMessage = "None specified."): string {
  return values.length > 0 ? values.map((value) => `- ${text(value)}`).join("\n") : `- ${emptyMessage}`;
}

function inline(value: string): string {
  return `\`${text(value).replace(/`/g, "")}\``;
}

function dataReferences(entityName: string, fieldKeys: string[], relationshipKeys: string[]): string[] {
  return [
    ...fieldKeys.map((key) => inline(`${entityName}.${key}`)),
    ...relationshipKeys.map((key) => inline(`${entityName}.${key}`)),
  ];
}

function relationshipCardinality(type: GeneratedBlueprintData["relationships"][number]["type"]): string {
  if (type === "one-to-one") return "One source record relates to at most one target record, and one target record relates to at most one source record.";
  if (type === "one-to-many") return "One source record can relate to multiple target records; each target record relates to one source record.";
  return "Multiple source records can relate to multiple target records.";
}

export function formatGeneratedBlueprint(data: GeneratedBlueprintData): string {
  const pageAccess = new Map<string, string[]>();
  for (const page of data.pages) {
    pageAccess.set(page.slug, data.roles.filter((role) => role.pageSlugs.includes(page.slug)).map((role) => role.name));
  }
  const roleMatrix = data.roles.map((role) => {
    const grants = data.pages
      .filter((page) => role.pageSlugs.includes(page.slug))
      .map((page) => `${text(page.name)} (${inline(page.slug)})`)
      .join(", ");
    return `| ${text(role.name)} | ${grants} |`;
  });
  const pageRows = data.pages.map((page, index) =>
    `| ${index + 1} | ${text(page.name)} | ${inline(page.slug)} | ${text(page.purpose)} | ${(pageAccess.get(page.slug) ?? []).map(text).join(", ")} |`,
  );
  const pageDetailsRows = data.pages.map((page) => {
    const details = [
      ...page.components.map(inline),
      `Shows ${plainDetailText(page.visibleContent)}`,
      ...page.dataBindings.flatMap((binding) => dataReferences(binding.entityName, binding.fieldKeys, binding.relationshipKeys).map((reference) => `Data: ${reference}`)),
      ...page.forms.map((form) => `${form.action} ${text(form.entityName)} form with ${form.fieldKeys.map((key) => inline(`${form.entityName}.${key}`)).join(", ")}; submit "${plainDetailText(form.submitLabel)}"`),
      ...page.deleteActions.map((action) => `Delete ${text(action.entityName)} after confirmation: ${plainDetailText(action.confirmation)}`),
      ...page.interactions.map(plainDetailText),
    ].join("; ");
    return `| ${text(page.name)} | ${inline(page.slug)} | ${(pageAccess.get(page.slug) ?? []).map(text).join(", ")} | ${details} |`;
  });
  const entitySections = data.entities.map((entity) => {
    const rows = entity.fields.map((field) => {
      const autoNumber = field.autoNumber.enabled
        ? `prefix=${text(field.autoNumber.prefix)}, suffix=${text(field.autoNumber.suffix)}, start=${field.autoNumber.startAt}`
        : "No";
      return `| ${inline(field.key)} | ${text(field.label)} | ${field.type} | ${field.required ? "Yes" : "No"} | ${field.unique ? "Yes" : "No"} | ${field.primaryKey ? "Yes" : "No"} | ${autoNumber} |`;
    });
    return [
      `### Entity: ${text(entity.name)}`,
      "| Field key | Label | Type | Required | Unique | Primary key | Auto-number |",
      "|---|---|---|---|---|---|---|",
      ...rows,
      `Field notes: ${entity.fields.filter((field) => field.description.trim()).map((field) => `${inline(field.key)} — ${text(field.description)}`).join("; ") || "None."}`,
    ].join("\n");
  });
  const relationshipRows = data.relationships.map((relationship) =>
    `| ${text(relationship.name)} | ${text(relationship.sourceEntity)} | ${text(relationship.targetEntity)} | ${relationship.type} | ${inline(relationship.sourceFieldKey)} | ${inline(relationship.inverseFieldKey)} | ${relationshipCardinality(relationship.type)} Meaning: ${text(relationship.meaning)} |`,
  );
  const searchRows = data.searchDefinitions.map((definition) => {
    const references = (label: string, fields: string[]) =>
      fields.length > 0 ? `${label}: ${fields.map((key) => inline(`${definition.entityName}.${key}`)).join(", ")}` : "";
    return `${text(definition.entityName)} — ${[
      references("search", definition.searchFieldKeys),
      references("filter", definition.filterFieldKeys),
      references("sort", definition.sortFieldKeys),
    ].filter(Boolean).join("; ")}`;
  });
  const reportRows = data.reports.map((report) =>
    `${text(report.name)} (${text(report.entityName)}): fields ${report.fieldKeys.map((key) => inline(`${report.entityName}.${key}`)).join(", ") || "none"}; group by ${report.groupByFieldKeys.map((key) => inline(`${report.entityName}.${key}`)).join(", ") || "none"}`,
  );
  const componentsUsed = [...new Set(data.pages.flatMap((page) => page.components))];

  return [
    "# Kritix BBP v1",
    "## Overview and Goals",
    `**Product Name:** ${text(data.appName)}`,
    `**Description:** ${text(data.overview)}`,
    "### Goals",
    bulletList(data.goals),
    "### Assumptions",
    bulletList(data.assumptions),
    "## Target Users",
    [
      "| Role | Needs |",
      "|---|---|",
      ...data.roles.map((role) => `| ${text(role.name)} | ${text(role.description)} |`),
    ].join("\n"),
    "## Roles and Page Access",
    "This matrix is definitive. Each page's access declaration must match it exactly. Do not add grants beyond this matrix.",
    [
      "| Role | Page grants (exact page names and slugs) |",
      "|---|---|",
      ...roleMatrix,
    ].join("\n"),
    "## Pages and Navigation",
    "Create exactly these initial pages using the listed names and slugs.",
    [
      "| # | Page | Exact slug | Purpose | Access roles |",
      "|---|---|---|---|---|",
      ...pageRows,
    ].join("\n"),
    "## Page Layout and Interactions",
    `Components used: ${componentsUsed.map(inline).join(", ")}.`,
    "Bind collections and forms only to declared entities and fields. Bind actions only to Forms or Buttons. Forms have labeled editable fields; delete actions require visible confirmation. Do not implement relationships as plain-text IDs or unsupported frontend pickers.",
    blueprintHierarchyNote,
    "Every page includes a meaningful heading and visible, useful content; collection views identify their exact entity and displayed fields.",
    "## Page Details",
    [
      "| Page | Exact slug | Role access | Data and visible controls |",
      "|---|---|---|---|",
      ...pageDetailsRows,
    ].join("\n"),
    "## Backend Entities",
    "Primary keys are internal and never user-entered. Auto-number fields are required, unique Strings; users never enter them.",
    ...entitySections,
    "## Relationships and Cardinality",
    [
      "| Name | Source entity | Target entity | Type | Source field key | Inverse field key | Cardinality/meaning |",
      "|---|---|---|---|---|---|---|",
      ...relationshipRows,
    ].join("\n"),
    "Inverse keys describe the same relationship and do not create an additional relationship.",
    "## CRUD Workflows",
    bulletList(data.crudWorkflows),
    "## Business Rules and Validation",
    bulletList(data.businessRules),
    "## Search, Filter, and Sort",
    bulletList([...data.searchAndSort, ...searchRows]),
    "## Dashboards, Charts, and Reports",
    bulletList([...data.reportNotes, ...reportRows]),
    "## Theme and Visual Direction",
    text(data.theme),
    "## Security and Permissions",
    "The Roles and Page Access matrix above is the sole source of page grants. Enforce only its declared permissions.",
    bulletList(data.securityNotes),
    "## Integrations with Credentials (Creator-Supplied)",
    text(data.integrations),
    "## Acceptance Criteria",
    bulletList(data.acceptanceCriteria),
  ].join("\n\n");
}
