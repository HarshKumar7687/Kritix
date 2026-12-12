import type { AppValueHelpDefinition, EntityFieldDefinition, ValueHelpConfigOption } from "@kritix/shared";
import { AppValueHelpModel, type AppValueHelpShape } from "../models/AppValueHelp.js";
import { badRequest } from "../http/errors.js";
import type { Types } from "mongoose";

export function valueHelpView(
  valueHelp: AppValueHelpShape & { _id: Types.ObjectId },
): AppValueHelpDefinition {
  return {
    id: valueHelp._id.toString(),
    appId: valueHelp.appId.toString(),
    workspaceId: valueHelp.workspaceId.toString(),
    name: valueHelp.name,
    slug: valueHelp.slug,
    type: valueHelp.type,
    ...(valueHelp.description ? { description: valueHelp.description } : {}),
    options: (valueHelp.options ?? []).map((option) => ({
      value: option.value,
      ...(option.label ? { label: option.label } : {}),
    })),
    ...(valueHelp.sourceEntityId ? { sourceEntityId: valueHelp.sourceEntityId.toString() } : {}),
    ...(valueHelp.displayField ? { displayField: valueHelp.displayField } : {}),
    ...(valueHelp.secondaryField ? { secondaryField: valueHelp.secondaryField } : {}),
    createdAt: valueHelp.createdAt.toISOString(),
    updatedAt: valueHelp.updatedAt.toISOString(),
  };
}

function scalarLabel(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (typeof obj.address === "string" && obj.address.trim()) return obj.address.trim();
    if (typeof obj.name === "string" && obj.name.trim()) return obj.name.trim();
    if (typeof obj.title === "string" && obj.title.trim()) return obj.title.trim();
  }
  return "";
}

/**
 * Formats a human-readable dropdown label using the chosen denormalized display field
 * (plus optional secondary helper field) instead of exposing raw record identifiers.
 */
export function formatValueHelpQueryLabel(
  data: Record<string, unknown>,
  displayField: string | null | undefined,
  secondaryField: string | null | undefined,
  primaryKeyField: string | null | undefined,
  fallbackId: string,
): string {
  const primary = displayField ? scalarLabel(data[displayField]) : "";
  const secondary = secondaryField && secondaryField !== displayField ? scalarLabel(data[secondaryField]) : "";
  const pkValue = primaryKeyField ? scalarLabel(data[primaryKeyField]) : "";

  if (primary && secondary) return `${primary} (${secondary})`;
  if (primary) return primary;
  if (secondary) return secondary;
  if (pkValue) return pkValue;
  return fallbackId;
}

export function assertFieldValueHelpCompatible(
  field: Pick<EntityFieldDefinition, "type" | "label" | "autoNumber" | "relationEntityId">,
  valueHelp: Pick<AppValueHelpShape, "name" | "type" | "sourceEntityId">,
): void {
  if (field.autoNumber) {
    throw badRequest(`${field.label} uses Auto Number and cannot be assigned a Value Help.`);
  }
  if (valueHelp.type === "vhConfig") {
    if (!["String", "Number", "Email"].includes(field.type)) {
      throw badRequest(`VH Config “${valueHelp.name}” can only be assigned to String, Number, or Email fields.`);
    }
    return;
  }
  if (field.type !== "Relation") {
    throw badRequest(`VH Query “${valueHelp.name}” only works with Relation fields.`);
  }
  const sourceEntityId = valueHelp.sourceEntityId?.toString();
  if (!field.relationEntityId || field.relationEntityId !== sourceEntityId) {
    throw badRequest(`VH Query “${valueHelp.name}” must target the same entity as ${field.label}'s relationship.`);
  }
}

export function assertValueMatchesConfig(
  field: Pick<EntityFieldDefinition, "label" | "type">,
  value: unknown,
  options: ValueHelpConfigOption[],
): void {
  if (options.length === 0) return;
  const matched = options.some((option) => {
    if (field.type === "Number") {
      const numericOption = Number(option.value);
      return Number.isFinite(numericOption) && numericOption === value;
    }
    if (field.type === "Email" && typeof value === "string") {
      return option.value.trim().toLowerCase() === value.trim().toLowerCase();
    }
    return option.value === value;
  });
  if (!matched) {
    throw badRequest(`${field.label} must match one of the configured Value Help options.`);
  }
}

/**
 * Enforces configured VH Config option constraints for every populated scalar field
 * on an entity record before persistence.
 */
export async function assertRecordValueHelps(
  appId: Types.ObjectId,
  fields: EntityFieldDefinition[],
  normalized: Record<string, unknown>,
): Promise<void> {
  const vhFields = fields.filter(
    (field) => field.valueHelpId && Object.hasOwn(normalized, field.name) && normalized[field.name] !== undefined && normalized[field.name] !== "",
  );
  if (vhFields.length === 0) return;

  const valueHelps = await AppValueHelpModel.find({
    _id: { $in: vhFields.map((field) => field.valueHelpId!) },
    appId,
  }).lean();
  const byId = new Map(valueHelps.map((vh) => [vh._id.toString(), vh]));

  for (const field of vhFields) {
    const vh = byId.get(field.valueHelpId!);
    if (!vh || vh.type !== "vhConfig") continue;
    assertValueMatchesConfig(field, normalized[field.name], vh.options ?? []);
  }
}
