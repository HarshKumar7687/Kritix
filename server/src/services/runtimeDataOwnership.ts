import { Types } from "mongoose";
import type { EntityFieldDefinition } from "@kritix/shared";
import { EndUserAccountModel } from "../models/EndUserAccount.js";

const autoEmailFieldNames = new Set(["email", "user_email", "employee_email", "work_email", "account_email", "owner_email"]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function fieldEmailMatchCondition(field: EntityFieldDefinition, email: string): Record<string, unknown> {
  const normalized = email.trim().toLowerCase();
  if (field.type === "Email") {
    return { [`data.${field.name}`]: normalized };
  }
  return { [`data.${field.name}`]: { $regex: `^${escapeRegExp(normalized)}$`, $options: "i" } };
}

export function candidateOwnershipEmailFields(fields: EntityFieldDefinition[], ownerField?: string): EntityFieldDefinition[] {
  if (ownerField) {
    const field = fields.find((item) => item.name === ownerField);
    return field ? [field] : [];
  }
  return fields.filter((field) => field.type === "Email" || autoEmailFieldNames.has(field.name.toLowerCase()));
}

export function buildRecordOwnershipConstraint(
  account: { _id: Types.ObjectId; email: string } | null,
  fields: EntityFieldDefinition[],
  ownerField?: string,
): Record<string, unknown> {
  if (!account) return { _id: { $exists: false } };
  const branches: Array<Record<string, unknown>> = [{ ownerEndUserId: account._id }];

  if (ownerField) {
    const field = fields.find((item) => item.name === ownerField);
    if (field) {
      return {
        $or: [
          fieldEmailMatchCondition(field, account.email),
          {
            ownerEndUserId: account._id,
            $or: [
              { [`data.${field.name}`]: { $exists: false } },
              { [`data.${field.name}`]: null },
              { [`data.${field.name}`]: "" },
            ],
          },
        ],
      };
    }
    return { ownerEndUserId: account._id };
  }

  branches.push({ createdByEndUserId: account._id });
  for (const field of candidateOwnershipEmailFields(fields)) {
    branches.push(fieldEmailMatchCondition(field, account.email));
  }
  return { $or: branches };
}

export async function resolveRecordOwnerEndUserIds(input: {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  fields: EntityFieldDefinition[];
  recordData: Record<string, unknown>;
  ownerEndUserId?: Types.ObjectId | null;
  createdByEndUserId?: Types.ObjectId | null;
}): Promise<Types.ObjectId[]> {
  const ids = new Map<string, Types.ObjectId>();
  if (input.ownerEndUserId) ids.set(input.ownerEndUserId.toString(), input.ownerEndUserId);
  if (input.createdByEndUserId) ids.set(input.createdByEndUserId.toString(), input.createdByEndUserId);

  const emails = new Set<string>();
  for (const field of candidateOwnershipEmailFields(input.fields)) {
    const raw = input.recordData[field.name];
    if (typeof raw === "string" && raw.includes("@")) {
      emails.add(raw.trim().toLowerCase());
    }
  }
  if (emails.size > 0) {
    const accounts = await EndUserAccountModel.find({
      appId: input.appId,
      workspaceId: input.workspaceId,
      isActive: true,
      email: { $in: [...emails] },
    }).select("_id").lean();
    for (const account of accounts) {
      ids.set(account._id.toString(), account._id);
    }
  }
  return [...ids.values()];
}
