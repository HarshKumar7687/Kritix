import { useEffect, useState } from "react";
import type { DataBindingConfiguration, EntityFieldType, JsonObject } from "@kritix/shared";
import { useRuntimeDataRefresh, useRuntimeDataToken } from "./RuntimeDataContext.js";

export interface RuntimeRecordEntry {
  id: string;
  data: JsonObject;
}

export interface RuntimeFieldValueHelp {
  id: string;
  name: string;
  type: "vhConfig" | "vhQuery";
  displayField?: string | undefined;
  secondaryField?: string | undefined;
  options: Array<{ value: string; label: string }>;
}

export interface RuntimeEntityFieldInfo {
  id: string;
  name: string;
  label: string;
  type: EntityFieldType;
  required: boolean;
  primaryKey: boolean;
  autoNumber?: { prefix: string; suffix: string; startAt: number } | undefined;
  relationMany?: boolean | undefined;
  valueHelp?: RuntimeFieldValueHelp | undefined;
  readable: boolean;
  writable: boolean;
}

export interface RuntimeBindingState {
  status: "idle" | "loading" | "ready" | "error";
  record: RuntimeRecordEntry | null;
  records: RuntimeRecordEntry[];
  total: number | null;
  fields: RuntimeEntityFieldInfo[];
  primaryKeyField: string | null;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  ownRecordsOnly: boolean;
  error: string | null;
}

const idleState: RuntimeBindingState = {
  status: "idle",
  record: null,
  records: [],
  total: null,
  fields: [],
  primaryKeyField: null,
  canRead: true,
  canCreate: false,
  canUpdate: false,
  canDelete: false,
  ownRecordsOnly: false,
  error: null,
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRecord(value: unknown): RuntimeRecordEntry | null {
  if (!isObject(value) || typeof value.id !== "string" || !isObject(value.data)) return null;
  const data = { ...value.data, recordId: value.id } as JsonObject;
  if (isObject(value.relations)) {
    for (const [fieldName, rawRelations] of Object.entries(value.relations)) {
      if (!Array.isArray(rawRelations)) continue;
      data[fieldName] = rawRelations.flatMap((relation) => {
        if (!isObject(relation) || !isObject(relation.data)) return [];
        const relationId = typeof relation.id === "string" ? relation.id : undefined;
        return [{ ...relation.data, ...(relationId ? { recordId: relationId } : {}) } as JsonObject];
      });
    }
  }
  return { id: value.id, data };
}

export function parseRuntimeEntityFieldInfo(item: unknown): RuntimeEntityFieldInfo | null {
  if (!isObject(item) || typeof item.id !== "string" || typeof item.name !== "string" || typeof item.label !== "string" || typeof item.type !== "string") return null;
  if (typeof item.required !== "boolean" || typeof item.primaryKey !== "boolean" || typeof item.readable !== "boolean" || typeof item.writable !== "boolean") return null;
  const autoNumber = isObject(item.autoNumber)
    && typeof item.autoNumber.prefix === "string"
    && typeof item.autoNumber.suffix === "string"
    && typeof item.autoNumber.startAt === "number"
    ? { prefix: item.autoNumber.prefix, suffix: item.autoNumber.suffix, startAt: item.autoNumber.startAt }
    : undefined;
  let valueHelp: RuntimeFieldValueHelp | undefined;
  if (isObject(item.valueHelp)
    && typeof item.valueHelp.id === "string"
    && typeof item.valueHelp.name === "string"
    && (item.valueHelp.type === "vhConfig" || item.valueHelp.type === "vhQuery")
    && Array.isArray(item.valueHelp.options)) {
    const options = item.valueHelp.options.flatMap((opt) =>
      isObject(opt) && typeof opt.value === "string" && typeof opt.label === "string"
        ? [{ value: opt.value, label: opt.label }]
        : [],
    );
    valueHelp = {
      id: item.valueHelp.id,
      name: item.valueHelp.name,
      type: item.valueHelp.type,
      ...(typeof item.valueHelp.displayField === "string" ? { displayField: item.valueHelp.displayField } : {}),
      ...(typeof item.valueHelp.secondaryField === "string" ? { secondaryField: item.valueHelp.secondaryField } : {}),
      options,
    };
  }
  return {
    id: item.id,
    name: item.name,
    label: item.label,
    type: item.type as EntityFieldType,
    required: item.required,
    primaryKey: item.primaryKey,
    ...(autoNumber ? { autoNumber } : {}),
    ...(typeof item.relationMany === "boolean" ? { relationMany: item.relationMany } : {}),
    ...(valueHelp ? { valueHelp } : {}),
    readable: item.readable,
    writable: item.writable,
  };
}

function errorMessage(payload: unknown, status: number): string {
  if (isObject(payload) && isObject(payload.error) && typeof payload.error.message === "string") {
    return payload.error.message;
  }
  return `The data service returned HTTP ${status}.`;
}

export function useRuntimeBinding(
  binding: DataBindingConfiguration | undefined,
  appSlug: string | undefined,
): RuntimeBindingState {
  const [state, setState] = useState<RuntimeBindingState>(idleState);
  const token = useRuntimeDataToken();
  const { revision } = useRuntimeDataRefresh();
  const bindingKey = JSON.stringify(binding ?? null);

  useEffect(() => {
    if (!binding) {
      setState(idleState);
      return;
    }
    if (!appSlug) {
      setState({ ...idleState, status: "error", error: "This data binding needs a published app slug." });
      return;
    }
    if (!binding.entityName && !binding.collectionName) {
      setState({ ...idleState, status: "error", error: "Choose an entity or collection for this binding." });
      return;
    }
    if (binding.mode === "record" && !binding.recordId) {
      setState({ ...idleState, status: "error", error: "This record binding needs a record id." });
      return;
    }

    const controller = new AbortController();
    setState({ ...idleState, status: "loading" });
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const request = binding.entityName
      ? fetch(`/api/runtime/${encodeURIComponent(appSlug)}/query/${encodeURIComponent(binding.entityName)}`, {
          method: "POST",
          headers: new Headers({ ...Object.fromEntries(headers.entries()), "Content-Type": "application/json" }),
          body: JSON.stringify({
            filters: binding.filters ?? [],
            ...(binding.mode === "record" && binding.recordId ? { recordId: binding.recordId } : {}),
            ...(binding.sortBy ? { sortBy: binding.sortBy } : {}),
            ...(binding.groupBy ? { groupBy: binding.groupBy } : {}),
            sortOrder: binding.sortOrder ?? "desc",
            page: 1,
            pageSize: binding.mode === "record" ? 1 : binding.pageSize ?? 25,
            includeRelations: binding.includeRelations ?? true,
          }),
          signal: controller.signal,
        })
      : (() => {
          const collectionPath = `/api/runtime/${encodeURIComponent(appSlug)}/${encodeURIComponent(binding.collectionName!)}`;
          const path = binding.mode === "record" ? `${collectionPath}/${encodeURIComponent(binding.recordId!)}` : `${collectionPath}?limit=${binding.pageSize ?? 100}`;
          return fetch(path, { headers, signal: controller.signal });
        })();

    void request
      .then(async (response) => {
        const payload: unknown = await response.json().catch(() => undefined);
        if (!response.ok) throw new Error(errorMessage(payload, response.status));
        if (!isObject(payload) || !isObject(payload.data)) throw new Error("The data service returned an invalid response.");

        if (binding.groupBy) {
          const groups = payload.data.groups;
          if (!Array.isArray(groups)) throw new Error("The chart query returned an invalid grouped response.");
          const records = groups.flatMap((item, index): RuntimeRecordEntry[] => {
            if (!isObject(item) || typeof item.label !== "string" || typeof item.value !== "number" || !Number.isFinite(item.value)) return [];
            return [{ id: `chart-group-${index}`, data: { label: item.label, value: item.value } }];
          });
          setState({ ...idleState, status: "ready", record: null, records });
          return;
        }

        const fields = Array.isArray(payload.data.fields)
          ? payload.data.fields.map(parseRuntimeEntityFieldInfo).filter((field): field is RuntimeEntityFieldInfo => field !== null)
          : [];
        const primaryKeyField = typeof payload.data.primaryKeyField === "string" ? payload.data.primaryKeyField : null;
        const canRead = payload.data.canRead !== false;
        const canCreate = payload.data.canCreate === true;
        const canUpdate = payload.data.canUpdate === true;
        const canDelete = payload.data.canDelete === true;
        const ownRecordsOnly = payload.data.ownRecordsOnly === true;

        if (binding.mode === "collection") {
          const items = binding.entityName ? payload.data.records : payload.data.data;
          if (!Array.isArray(items)) throw new Error("The data service returned an invalid collection.");
          const records = items.map(parseRecord).filter((record): record is RuntimeRecordEntry => record !== null);
          const total = typeof payload.data.total === "number" && Number.isFinite(payload.data.total) ? payload.data.total : records.length;
          setState({ status: "ready", record: null, records, total, fields, primaryKeyField, canRead, canCreate, canUpdate, canDelete, ownRecordsOnly, error: null });
          return;
        }

        const record = binding.entityName
          ? Array.isArray(payload.data.records) ? parseRecord(payload.data.records[0]) : null
          : parseRecord(payload.data.record);
        if (!record) throw new Error("The data service returned an invalid record.");
        setState({ status: "ready", record, records: [], total: 1, fields, primaryKeyField, canRead, canCreate, canUpdate, canDelete, ownRecordsOnly, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          ...idleState,
          status: "error",
          error: error instanceof Error ? error.message : "The data service could not be reached.",
        });
      });

    return () => controller.abort();
  }, [appSlug, bindingKey, revision, token]);

  return state;
}
