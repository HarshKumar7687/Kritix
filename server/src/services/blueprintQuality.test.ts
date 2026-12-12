import assert from "node:assert/strict";
import test from "node:test";
import { blueprintHierarchyNote } from "./blueprintPrompt.js";
import { generatedBlueprintQualityIssues } from "./blueprintQuality.js";

const exampleStructuredBlueprint = `# Kritix BBP v1
## Overview and Goals
A simple contact and case tracking app with searchable records.
## Target Users
Administrators maintain contacts and cases.
## Roles and Page Access
| Role | Page grants (exact page names and slugs) |
|---|---|
| Administrator | Home (\`home\`), Contact Directory (\`contact-directory\`), Manage Cases (\`manage-cases\`) |
## Pages and Navigation
| Page | Exact slug | Purpose | Access roles |
|---|---|---|---|
| Home | \`home\` | Summarize the workspace | Administrator |
| Contact Directory | \`contact-directory\` | Find contacts | Administrator |
| Manage Cases | \`manage-cases\` | Create and update cases | Administrator |
## Page Layout and Interactions
Components used: \`Heading\`, \`Text\`, \`Repeater\`, \`Form\`, \`Input\`, \`Button\`.
${blueprintHierarchyNote}
Use populated collection components and labeled forms; bind actions only to Forms or Buttons.
## Page Details
| Page | Exact slug | Role access | Data and visible controls |
|---|---|---|---|
| Home | \`home\` | Administrator | \`Heading\`, \`Text\`, and \`Repeater\` showing \`Contact.name\`. |
| Contact Directory | \`contact-directory\` | Administrator | \`Heading\`, \`Text\`, and \`Repeater\` listing \`Contact.name\`. |
| Manage Cases | \`manage-cases\` | Administrator | \`Heading\`, \`Form\`, \`Input\`, and \`Button\` for \`Case.title\`. |
## Backend Entities
### Entity: Contact
| Field key | Label | Type | Required | Unique | Primary key | Auto-number |
|---|---|---|---|---|---|---|
| \`contactKey\` | Contact Key | String | Yes | Yes | Yes | No |
| \`contactCode\` | Contact Code | String | Yes | Yes | No | prefix=CONTACT-, suffix=, start=1 |
| \`name\` | Name | String | Yes | No | No | No |
### Entity: Case
| Field key | Label | Type | Required | Unique | Primary key | Auto-number |
|---|---|---|---|---|---|---|
| \`caseKey\` | Case Key | String | Yes | Yes | Yes | No |
| \`title\` | Title | String | Yes | No | No | No |
## Relationships and Cardinality
| Name | Source entity | Target entity | Type | Source field key | Inverse field key | Cardinality/meaning |
|---|---|---|---|---|---|---|
| Case Contact | Case | Contact | one-to-many | \`contact\` | \`cases\` | A contact may have multiple cases. |
## CRUD Workflows
Administrators create and update cases through Manage Cases.
## Business Rules and Validation
Case titles are required.
## Search, Filter, and Sort
Search contacts by name.
## Dashboards, Charts, and Reports
Home summarizes contact records.
## Theme and Visual Direction
Use a responsive, accessible interface.
## Security and Permissions
Only Administrators can access the listed pages.
## Integrations with Credentials (Creator-Supplied)
None.
## Acceptance Criteria
- The pages, permissions, entities, and relationship match the declarations above.
- All listed fields and controls use supported Kritix features and valid references.
`;

test("accepts a BBP following the attached example's semantic structure", () => {
  assert.deepEqual(generatedBlueprintQualityIssues(exampleStructuredBlueprint), []);
});

test("rejects page-list, matrix, and detail access contradictions", () => {
  const mismatchedPageList = exampleStructuredBlueprint.replace(
    "| Home | \`home\` | Summarize the workspace | Administrator |",
    "| Home | \`home\` | Summarize the workspace | Viewer |",
  );
  const mismatchedAccess = exampleStructuredBlueprint.replace(
    "| Manage Cases | \`manage-cases\` | Administrator |",
    "| Manage Cases | \`manage-cases\` | Viewer |",
  );
  assert.ok(generatedBlueprintQualityIssues(mismatchedPageList).some((issue) => issue.includes('Canonical page-list access for "home"')));
  const issues = generatedBlueprintQualityIssues(mismatchedAccess);

  assert.ok(issues.some((issue) => issue.includes("does not match the definitive role matrix")));
});

test("rejects unsupported field types and undeclared page data references", () => {
  const unsupportedField = exampleStructuredBlueprint.replace("| \`name\` | Name | String |", "| \`name\` | Name | Script |");
  const unsupportedFieldType = exampleStructuredBlueprint.replace("| \`name\` | Name | String |", "| \`name\` | Name | Attachment |");
  const invalidAutoNumber = exampleStructuredBlueprint.replace("prefix=CONTACT-, suffix=, start=1", "prefix=CONTACT-, suffix=, start=next");
  const invalidBinding = exampleStructuredBlueprint.replaceAll("\`Contact.name\`", "\`Contact.unknownName\`");

  assert.ok(generatedBlueprintQualityIssues(unsupportedField).some((issue) => issue.includes('unsupported type "Script"')));
  assert.ok(generatedBlueprintQualityIssues(unsupportedFieldType).some((issue) => issue.includes('unsupported type "Attachment"')));
  assert.ok(generatedBlueprintQualityIssues(invalidAutoNumber).some((issue) => issue.includes("must specify prefix, suffix, and start value")));
  assert.ok(generatedBlueprintQualityIssues(invalidBinding).some((issue) => issue.includes('undeclared entity-field pair "Contact.unknownName"')));
});

test("rejects unsupported relationship types and duplicate required sections", () => {
  const unsupportedRelationship = exampleStructuredBlueprint.replace("| Case Contact | Case | Contact | one-to-many |", "| Case Contact | Case | Contact | hierarchical |");
  const duplicateSection = exampleStructuredBlueprint.replace("## CRUD Workflows", "## Overview and Goals\nDuplicate overview.\n## CRUD Workflows");

  assert.ok(generatedBlueprintQualityIssues(unsupportedRelationship).some((issue) => issue.includes('unsupported type "hierarchical"')));
  assert.ok(generatedBlueprintQualityIssues(duplicateSection).some((issue) => issue.includes('"Overview and Goals" section must appear exactly once')));
});

test("accepts generic self-relationships and rejects colliding self field keys", () => {
  const selfRelationship = exampleStructuredBlueprint
    .replace("| Case Contact | Case | Contact | one-to-many | `contact` | `cases` |", "| Case hierarchy | Case | Case | one-to-many | `children` | `parent` |");
  assert.deepEqual(generatedBlueprintQualityIssues(selfRelationship), []);

  const collidingKeys = selfRelationship.replace("| `children` | `parent` |", "| `children` | `CHILDREN` |");
  assert.ok(generatedBlueprintQualityIssues(collidingKeys).some((issue) => issue.includes("distinct source and inverse field keys")));
});

test("rejects unsupported components and illegal Section-to-Container nesting guidance", () => {
  const unsupportedComponent = exampleStructuredBlueprint.replace(
    "Components used: \`Heading\`,",
    "Components used: \`MagicWidget\`,",
  );
  const invalidHierarchy = exampleStructuredBlueprint.replace(
    blueprintHierarchyNote,
    `${blueprintHierarchyNote} A Section may contain a Container.`,
  );

  assert.ok(generatedBlueprintQualityIssues(unsupportedComponent).some((issue) => issue.includes('Page Layout lists unsupported component "MagicWidget"')));
  assert.ok(generatedBlueprintQualityIssues(invalidHierarchy).some((issue) => issue.includes("contradicts Kritix's rule")));
});

test("allows supported PascalCase UI components like Avatar even when an entity defines an avatar field", () => {
  const withAvatarComponentAndField = exampleStructuredBlueprint
    .replace("Components used: \`Heading\`, \`Text\`", "Components used: \`Heading\`, \`Text\`, \`Avatar\`")
    .replace("| Contact Directory | \`contact-directory\` | Administrator | \`Heading\`, \`Text\`, and \`Repeater\` listing \`Contact.name\`. |", "| Contact Directory | \`contact-directory\` | Administrator | \`Heading\`, \`Avatar\`, and \`Repeater\` listing \`Contact.name\` and \`Contact.avatar\`. |")
    .replace("| \`name\` | Name | String | Yes | No | No | No |", "| \`name\` | Name | String | Yes | No | No | No |\n| \`avatar\` | Avatar | File/Image | No | No | No | No |");

  assert.deepEqual(generatedBlueprintQualityIssues(withAvatarComponentAndField), []);
});
