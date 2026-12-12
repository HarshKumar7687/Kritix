import { componentTypes, entityFieldTypes, entityPrimaryKeyTypes, relationshipTypes } from "@kritix/shared";
import { blueprintHierarchyNote } from "./blueprintPrompt.js";

const generatedFieldTypes = entityFieldTypes.filter((type) => type !== "Relation" && type !== "Attachment");
const requiredSections = [
  "Overview and Goals",
  "Target Users",
  "Roles and Page Access",
  "Pages and Navigation",
  "Page Layout and Interactions",
  "Page Details",
  "Backend Entities",
  "Relationships and Cardinality",
  "CRUD Workflows",
  "Business Rules and Validation",
  "Search, Filter, and Sort",
  "Dashboards, Charts, and Reports",
  "Theme and Visual Direction",
  "Security and Permissions",
  "Integrations with Credentials (Creator-Supplied)",
  "Acceptance Criteria",
];

type TableRow = Record<string, string>;

interface PageDeclaration {
  name: string;
  slug: string;
  access: string[];
}

interface EntityDeclaration {
  name: string;
  fields: Set<string>;
  nonEditableFields: Set<string>;
}

function normalizeHeading(value: string): string {
  return value.trim().replace(/^\d+(?:\.\d+)*\.?\s*/, "").toLowerCase().replace(/\s+/g, " ");
}

function cleanCell(value: string): string {
  return value.trim().replace(/^`([^`]*)`$/, "$1").trim();
}

function markdownTables(section: string): Array<{ headers: string[]; rows: TableRow[] }> {
  const lines = section.split(/\r?\n/);
  const tables: Array<{ headers: string[]; rows: TableRow[] }> = [];
  for (let index = 0; index < lines.length - 1; index += 1) {
    const headerLine = lines[index] ?? "";
    const separatorLine = lines[index + 1] ?? "";
    if (!headerLine.includes("|") || !/^\s*\|?[\s:|-]+\|?\s*$/.test(separatorLine)) continue;
    const headers = headerLine.split("|").map(cleanCell).filter(Boolean);
    const rows: TableRow[] = [];
    for (index += 2; index < lines.length && (lines[index] ?? "").includes("|"); index += 1) {
      const cells = (lines[index] ?? "").split("|").map(cleanCell);
      if (cells.filter(Boolean).length === 0) continue;
      const values = cells.length === headers.length + 2 ? cells.slice(1, -1) : cells;
      if (values.length !== headers.length) continue;
      rows.push(Object.fromEntries(headers.map((header, cellIndex) => [header.toLowerCase(), values[cellIndex] ?? ""])));
    }
    tables.push({ headers, rows });
  }
  return tables;
}

function requiredTable(
  section: string,
  sectionName: string,
  columns: string[],
  issues: string[],
  allowEmpty = false,
): TableRow[] | undefined {
  const table = markdownTables(section).find(({ headers, rows }) =>
    columns.every((column) => headers.some((header) => header.toLowerCase() === column.toLowerCase())) &&
    (allowEmpty || rows.length > 0),
  );
  if (!table) {
    issues.push(`${sectionName} must contain a Markdown table with columns: ${columns.join(", ")}.`);
    return undefined;
  }
  return table?.rows;
}

function getSections(blueprint: string): Map<string, { heading: string; start: number; end: number }[]> {
  const headings: { heading: string; normalized: string; level: number; start: number; end: number }[] = [];
  const headingPattern = /^(#{1,6})\s+(.+?)\s*#*\s*$/gm;
  for (const match of blueprint.matchAll(headingPattern)) {
    const start = match.index ?? 0;
    const heading = match[2] ?? "";
    headings.push({ heading, normalized: normalizeHeading(heading), level: (match[1] ?? "").length, start, end: start + match[0].length });
  }
  const result = new Map<string, { heading: string; start: number; end: number }[]>();
  headings.forEach((heading, index) => {
    const entries = result.get(heading.normalized) ?? [];
    const nextSection = headings.slice(index + 1).find((candidate) => candidate.level <= heading.level);
    entries.push({ heading: heading.heading, start: heading.end, end: nextSection?.start ?? blueprint.length });
    result.set(heading.normalized, entries);
  });
  return result;
}

function listPages(pageTable: TableRow[], issues: string[]): PageDeclaration[] {
  const pages: PageDeclaration[] = [];
  const seenSlugs = new Set<string>();
  const seenNames = new Set<string>();
  for (const row of pageTable) {
    const name = cleanCell(row.page ?? "");
    const slug = cleanCell(row["exact slug"] ?? "");
    if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      issues.push("Every canonical page row must declare a page name and exact lowercase kebab-case slug.");
      continue;
    }
    if (seenSlugs.has(slug) || seenNames.has(name.toLowerCase())) issues.push(`The canonical page list duplicates page name or slug ${name} (${slug}).`);
    seenSlugs.add(slug);
    seenNames.add(name.toLowerCase());
    const access = normalizeRoles(row["access roles"] ?? "");
    if (access.length === 0) issues.push(`Canonical page "${name}" must declare at least one access role.`);
    pages.push({ name, slug, access });
  }
  if (pages.length === 0) issues.push("The canonical page list must contain at least one page.");
  return pages;
}

function normalizeRoles(value: string): string[] {
  return value.split(",").map(cleanCell).filter(Boolean).sort((left, right) => left.localeCompare(right));
}

function normalizePages(value: string): Array<{ name: string; slug: string }> {
  const pages: Array<{ name: string; slug: string }> = [];
  const pattern = /([^,;|]+?)\s*\(\s*`?([a-z0-9]+(?:-[a-z0-9]+)*)`?\s*\)/g;
  for (const match of value.matchAll(pattern)) {
    pages.push({ name: cleanCell(match[1] ?? ""), slug: match[2] ?? "" });
  }
  return pages;
}

function collectEntities(section: string, issues: string[]): EntityDeclaration[] {
  const headings = [...section.matchAll(/^###\s+Entity:\s*(.+?)\s*$/gim)];
  const entities: EntityDeclaration[] = [];
  for (let index = 0; index < headings.length; index += 1) {
    const current = headings[index];
    if (!current) continue;
    const start = (current.index ?? 0) + current[0].length;
    const end = headings[index + 1]?.index ?? section.length;
    const name = cleanCell(current[1] ?? "");
    const rows = requiredTable(
      section.slice(start, end),
      `Backend Entities entry "${name}"`,
      ["Field key", "Label", "Type", "Required", "Unique", "Primary key", "Auto-number"],
      issues,
    );
    if (!name || !rows) continue;
    const fields = new Set<string>();
    const nonEditableFields = new Set<string>();
    let primaryKeys = 0;
    for (const row of rows) {
      const field = cleanCell(row["field key"] ?? "");
      const type = cleanCell(row.type ?? "");
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(field)) {
        issues.push(`Entity "${name}" contains an invalid field key "${field}".`);
        continue;
      }
      if (fields.has(field.toLowerCase())) issues.push(`Entity "${name}" repeats field key "${field}".`);
      fields.add(field.toLowerCase());
      if (!(generatedFieldTypes as readonly string[]).includes(type)) issues.push(`Entity "${name}" field "${field}" uses unsupported type "${type}".`);
      if (!/^(?:yes|no)$/i.test(row.required ?? "") || !/^(?:yes|no)$/i.test(row.unique ?? "") || !/^(?:yes|no)$/i.test(row["primary key"] ?? "")) {
        issues.push(`Entity "${name}" field "${field}" must explicitly declare Required, Unique, and Primary key as Yes or No.`);
      }
      if (/^yes$/i.test(row.unique ?? "") && ["Array", "Object", "Location"].includes(type)) {
        issues.push(`Entity "${name}" field "${field}" of type ${type} cannot be unique.`);
      }
      const isPrimary = /^yes$/i.test(row["primary key"] ?? "");
      if (isPrimary) {
        primaryKeys += 1;
        nonEditableFields.add(field.toLowerCase());
        if (!(entityPrimaryKeyTypes as readonly string[]).includes(type)) {
          issues.push(`Entity "${name}" primary key "${field}" uses an unsupported primary-key type "${type}".`);
        }
        if (!/^yes$/i.test(row.required ?? "") || !/^yes$/i.test(row.unique ?? "")) {
          issues.push(`Entity "${name}" primary key "${field}" must be required and unique.`);
        }
      }
      if (cleanCell(row["auto-number"] ?? "").length > 0 && !/^(?:no|n\/a|none|—|-)$/.test(cleanCell(row["auto-number"] ?? "").toLowerCase())) {
        nonEditableFields.add(field.toLowerCase());
        if (type !== "String" || !/^yes$/i.test(row.required ?? "") || !/^yes$/i.test(row.unique ?? "")) {
          issues.push(`Entity "${name}" auto-number field "${field}" must be a required, unique String.`);
        }
        const autoNumber = row["auto-number"] ?? "";
        if (!/prefix\s*[:=]/i.test(autoNumber) || !/suffix\s*[:=]/i.test(autoNumber) ||
            !/(?:start(?:\s+at)?|startAt)\s*[:=]\s*\d+/i.test(autoNumber)) {
          issues.push(`Entity "${name}" auto-number field "${field}" must specify prefix, suffix, and start value.`);
        }
      }
    }
    if (primaryKeys !== 1) issues.push(`Entity "${name}" must declare exactly one internal primary-key field.`);
    entities.push({ name, fields, nonEditableFields });
  }
  if (entities.length === 0) issues.push("Backend Entities must declare every entity under its own '### Entity: <name>' heading and field table.");
  return entities;
}

export function generatedBlueprintQualityIssues(blueprint: string): string[] {
  const issues: string[] = [];
  if (!/^# Kritix BBP v1\s*$/m.test(blueprint)) issues.push("The document must begin with '# Kritix BBP v1'.");

  const sections = getSections(blueprint);
  const expectedHeadings = new Set(requiredSections.map(normalizeHeading));
  const topLevelHeadings = [...blueprint.matchAll(/^##\s+(.+?)\s*#*\s*$/gm)].map((match) => normalizeHeading(match[1] ?? ""));
  const seenTopLevelHeadings = new Set<string>();
  for (const [index, heading] of topLevelHeadings.entries()) {
    if (!expectedHeadings.has(heading)) issues.push(`Unexpected top-level section "${heading}".`);
    if (seenTopLevelHeadings.has(heading)) issues.push(`Top-level section "${heading}" is duplicated.`);
    seenTopLevelHeadings.add(heading);
    if (requiredSections[index] && heading !== normalizeHeading(requiredSections[index])) {
      issues.push(`Top-level sections must follow the required order; expected "${requiredSections[index]}".`);
    }
  }
  for (const sectionName of requiredSections) {
    const matches = sections.get(normalizeHeading(sectionName)) ?? [];
    if (matches.length !== 1) issues.push(`The "${sectionName}" section must appear exactly once.`);
  }
  const content = (name: string): string => {
    const matches = sections.get(normalizeHeading(name));
    return matches?.length === 1 ? blueprint.slice(matches[0]?.start, matches[0]?.end) : "";
  };

  const pageTable = requiredTable(
    content("Pages and Navigation"),
    "Pages and Navigation",
    ["Page", "Exact slug", "Purpose", "Access roles"],
    issues,
  );
  const pages = pageTable ? listPages(pageTable, issues) : [];
  const entities = collectEntities(content("Backend Entities"), issues);
  const entityNames = new Set<string>();
  for (const entity of entities) {
    if (entityNames.has(entity.name.toLowerCase())) issues.push(`Backend Entities repeats entity "${entity.name}".`);
    entityNames.add(entity.name.toLowerCase());
  }
  const layout = content("Page Layout and Interactions");
  if (layout.split(blueprintHierarchyNote).length - 1 !== 1) {
    issues.push("Page Layout and Interactions must include the exact Kritix hierarchy rule once.");
  }
  if (/\bSections?\s+(?:may|can|must|should)\s+contain\s+(?:(?:a|the)\s+)?Containers?\b/i.test(layout) ||
      /\bContainers?\s+(?:inside|within)\s+Sections?\b/i.test(layout)) {
    issues.push("Page Layout and Interactions contradicts Kritix's rule that Sections cannot contain Containers.");
  }
  const declaredComponents = [...layout.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");
  const componentLine = layout.match(/Components used:\s*([^\r\n]+)/i)?.[1] ?? "";
  const componentsUsed = new Set([...componentLine.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? ""));
  if (!componentLine) {
    issues.push("Page Layout and Interactions must explicitly list its used components.");
  } else {
    if (componentsUsed.size === 0) issues.push("The Components used list must contain at least one component.");
    for (const component of componentsUsed) {
      if (!(componentTypes as readonly string[]).includes(component)) issues.push(`Page Layout lists unsupported component "${component}".`);
    }
  }
  for (const component of declaredComponents) {
    if (component.includes(".")) continue;
    if (/^[A-Z]/.test(component) && !/^(?:Kritix|Sections?)$/.test(component) &&
      !(componentTypes as readonly string[]).includes(component) &&
      !(generatedFieldTypes as readonly string[]).includes(component) &&
      !(relationshipTypes as readonly string[]).includes(component)) {
      issues.push(`Page Layout references unsupported component or construct "${component}".`);
    }
  }

  const matrix = requiredTable(
    content("Roles and Page Access"),
    "Roles and Page Access",
    ["Role", "Page grants (exact page names and slugs)"],
    issues,
  );
  const grants = new Map<string, Set<string>>();
  if (matrix) {
    for (const row of matrix) {
      const role = cleanCell(row.role ?? "");
      if (!role) continue;
      if (grants.has(role.toLowerCase())) issues.push(`The role matrix repeats role "${role}".`);
      const slugs = new Set<string>();
      for (const reference of normalizePages(row["page grants (exact page names and slugs)"] ?? "")) {
        const declared = pages.find((page) => page.slug === reference.slug);
        if (!declared || declared.name.toLowerCase() !== reference.name.toLowerCase()) {
          issues.push(`Role "${role}" grants a page not declared with the exact canonical name and slug: ${reference.name} (${reference.slug}).`);
        }
        if (slugs.has(reference.slug)) issues.push(`Role "${role}" repeats page grant "${reference.slug}".`);
        slugs.add(reference.slug);
      }
      grants.set(role.toLowerCase(), slugs);
    }
    if (grants.size === 0) issues.push("The Roles and Page Access matrix must declare at least one role.");
    for (const page of pages) {
      page.access = [...grants.entries()]
        .filter(([, slugs]) => slugs.has(page.slug))
        .map(([role]) => role)
        .sort((left, right) => left.localeCompare(right));
      const canonicalRoles = page.access.sort();
      const declaredRoles = pageTable
        ? normalizeRoles(pageTable.find((row) => cleanCell(row["exact slug"] ?? "") === page.slug)?.["access roles"] ?? "")
          .map((role) => role.toLowerCase())
          .sort()
        : [];
      if (declaredRoles.length !== canonicalRoles.length || canonicalRoles.some((role, index) => role !== declaredRoles[index])) {
        issues.push(`Canonical page-list access for "${page.slug}" does not match the definitive role matrix.`);
      }
    }
  }

  const details = requiredTable(
    content("Page Details"),
    "Page Details",
    ["Page", "Exact slug", "Role access", "Data and visible controls"],
    issues,
  );
  if (details) {
    const seenDetailSlugs = new Set<string>();
    for (const row of details) {
      const name = cleanCell(row.page ?? "");
      const slug = cleanCell(row["exact slug"] ?? "");
      const page = pages.find((candidate) => candidate.slug === slug);
      if (!page || page.name.toLowerCase() !== name.toLowerCase()) {
        issues.push(`Page Details must use an exact page name and slug from the canonical page list: ${name} (${slug}).`);
      }
      if (seenDetailSlugs.has(slug)) issues.push(`Page Details repeats page "${slug}".`);
      seenDetailSlugs.add(slug);
      const expected = page?.access ?? [];
      const actual = normalizeRoles(row["role access"] ?? "").map((role) => role.toLowerCase()).sort();
      if (expected.length !== actual.length || expected.some((role, index) => role !== actual[index])) {
        issues.push(`Page Details access for "${slug}" does not match the definitive role matrix.`);
      }
      const visibleContent = row["data and visible controls"] ?? "";
      const namedComponents = [...visibleContent.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");
      const recognizedComponents = namedComponents.filter((name) => (componentTypes as readonly string[]).includes(name));
      if (recognizedComponents.length === 0 || !/\b(heading|content|show\w*|provid\w*|display\w*|form|table|list\w*|search|filter|summary|collection|chart|report|action|detail|profile|navigation|introduct\w*|dashboard)\b/i.test(visibleContent)) {
        issues.push(`Page "${slug}" needs a supported visible component and useful page content, not only layout wrappers.`);
      }
      for (const component of namedComponents) {
        if (component.includes(".")) continue;
        if (/^[A-Z]/.test(component) && !(componentTypes as readonly string[]).includes(component) &&
          !pages.some((declared) => declared.name === component) &&
          !entities.some((entity) => entity.name === component)) {
          issues.push(`Page "${slug}" references unsupported component "${component}".`);
        }
        if (recognizedComponents.includes(component) && !componentsUsed.has(component)) {
          issues.push(`Page "${slug}" uses component "${component}" that is missing from the Components used list.`);
        }
      }
    }
    for (const page of pages) {
      if (!seenDetailSlugs.has(page.slug)) issues.push(`Page Details is missing canonical page "${page.name}" (${page.slug}).`);
    }
  }

  const entityByName = new Map(entities.map((entity) => [entity.name.toLowerCase(), entity]));
  const allIdentifiers = new Set<string>([
    ...entities.flatMap((entity) => [entity.name.toLowerCase(), ...entity.fields]),
    ...pages.map((page) => page.slug),
    ...[...grants.keys()],
  ]);
  const relationships = requiredTable(
    content("Relationships and Cardinality"),
    "Relationships and Cardinality",
    ["Name", "Source entity", "Target entity", "Type", "Source field key", "Inverse field key", "Cardinality/meaning"],
    issues,
    true,
  );
  const relationshipNames = new Set<string>();
  const relationshipFields = new Map<string, Set<string>>();
  if (relationships) {
    for (const row of relationships) {
      const name = cleanCell(row.name ?? "");
      const sourceName = cleanCell(row["source entity"] ?? "");
      const targetName = cleanCell(row["target entity"] ?? "");
      const sourceField = cleanCell(row["source field key"] ?? "");
      const inverseField = cleanCell(row["inverse field key"] ?? "");
      const type = cleanCell(row.type ?? "");
      const source = entityByName.get(sourceName.toLowerCase());
      const target = entityByName.get(targetName.toLowerCase());
      if (!name || relationshipNames.has(name.toLowerCase())) issues.push(`Relationship name "${name}" is missing or duplicated.`);
      relationshipNames.add(name.toLowerCase());
      if (!source || !target) issues.push(`Relationship "${name}" must reference exact entities declared in Backend Entities.`);
      if (!(relationshipTypes as readonly string[]).includes(type)) issues.push(`Relationship "${name}" uses unsupported type "${type}".`);
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(sourceField) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(inverseField)) {
        issues.push(`Relationship "${name}" must declare valid source and inverse field keys.`);
      }
      if (source && target && sourceName.toLowerCase() === targetName.toLowerCase() && sourceField.toLowerCase() === inverseField.toLowerCase()) {
        issues.push(`Self-relationship "${name}" must use distinct source and inverse field keys.`);
      }
      if (source?.fields.has(sourceField.toLowerCase()) || target?.fields.has(inverseField.toLowerCase())) {
        issues.push(`Relationship "${name}" field keys must not duplicate ordinary entity fields.`);
      }
      const sourceEntityKey = sourceName.toLowerCase();
      const targetEntityKey = targetName.toLowerCase();
      const sourceKeys = relationshipFields.get(sourceEntityKey) ?? new Set<string>();
      const targetKeys = relationshipFields.get(targetEntityKey) ?? new Set<string>();
      if (sourceKeys.has(sourceField.toLowerCase()) || targetKeys.has(inverseField.toLowerCase())) {
        issues.push(`Relationship "${name}" reuses a relationship field key on an entity.`);
      }
      sourceKeys.add(sourceField.toLowerCase());
      targetKeys.add(inverseField.toLowerCase());
      relationshipFields.set(sourceEntityKey, sourceKeys);
      relationshipFields.set(targetEntityKey, targetKeys);
      allIdentifiers.add(name.toLowerCase());
      allIdentifiers.add(sourceField.toLowerCase());
      allIdentifiers.add(inverseField.toLowerCase());
    }
  }

  const detailContent = details?.map((row) => row["data and visible controls"] ?? "").join("\n") ?? "";
  const allFields = new Set(entities.flatMap((entity) => [...entity.fields, ...entity.nonEditableFields]));
  for (const [, entityName, fieldName] of detailContent.matchAll(/`([A-Za-z][A-Za-z0-9]*)\.([A-Za-z][A-Za-z0-9_]*)`/g)) {
    const entityKey = (entityName ?? "").toLowerCase();
    const fieldKey = (fieldName ?? "").toLowerCase();
    const entity = entityByName.get(entityKey);
    if (!entity || (!entity.fields.has(fieldKey) && !relationshipFields.get(entityKey)?.has(fieldKey))) {
      issues.push(`Page Details references undeclared entity-field pair "${entityName}.${fieldName}".`);
    }
  }
  for (const [, identifier] of detailContent.matchAll(/`([A-Za-z][A-Za-z0-9_-]*)`/g)) {
    const token = (identifier ?? "").toLowerCase();
    if (!token) continue;
    if ((componentTypes as readonly string[]).includes(identifier ?? "")) continue;
    if (allFields.has(token)) {
      issues.push(`Page Details must qualify field key "${identifier}" with its exact entity name.`);
      continue;
    }
    if (/^[a-z]/.test(identifier ?? "") && /[a-z]/.test(identifier ?? "") &&
      !allIdentifiers.has(token) &&
      !(componentTypes as readonly string[]).some((component) => component.toLowerCase() === token) &&
      !(generatedFieldTypes as readonly string[]).some((type) => type.toLowerCase() === token) &&
      !(relationshipTypes as readonly string[]).some((type) => type.toLowerCase() === token) &&
      !pages.some((page) => page.name.toLowerCase() === token)) {
      issues.push(`Page Details references undeclared entity, field, relationship, or slug "${identifier}".`);
    }
  }

  return [...new Set(issues)];
}
