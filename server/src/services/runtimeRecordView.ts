import type { Types } from "mongoose";
import type { AppRecordShape } from "../models/AppRecord.js";

export type RuntimeEntityRecord = AppRecordShape & { _id: Types.ObjectId };

export function toPlainRuntimeRecord<T extends AppRecordShape & { _id: Types.ObjectId }>(record: T): T {
  const candidate = record as T & { toObject?: () => T };
  return typeof candidate.toObject === "function" ? candidate.toObject() : record;
}

export function maskRuntimeRecordData(
  record: RuntimeEntityRecord,
  policy: { canRead: boolean; readFields: Set<string> } | null,
): RuntimeEntityRecord {
  const plain = toPlainRuntimeRecord(record);
  if (!policy) return plain;
  if (!policy.canRead) return { ...plain, data: {} };
  return {
    ...plain,
    data: Object.fromEntries(Object.entries(plain.data ?? {}).filter(([field]) => policy.readFields.has(field))),
  };
}

export function runtimeRecordView(record: AppRecordShape & { _id: Types.ObjectId }) {
  const plain = toPlainRuntimeRecord(record);
  return {
    id: plain._id.toString(),
    data: plain.data,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}
