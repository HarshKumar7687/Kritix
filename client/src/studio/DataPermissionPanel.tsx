import { useEffect, useMemo, useState } from "react";
import {
  entityQueryOperators,
  setAppDataPermissionInputSchema,
  type AppDataPermissionDefinition,
  type AppRoleDefinition,
  type EntityDefinition,
  type EntityQueryFilter,
  type EntityQueryOperator,
  type JsonValue,
} from "@kritix/shared";
import { apiRequest } from "../api/client.js";

type FilterDraftRow = {
  id: string;
  field: string;
  operator: EntityQueryOperator;
  valueText: string;
};

function parseFilterValue(operator: EntityQueryOperator, raw: string, fieldType?: string): JsonValue {
  if (operator === "in") {
    return raw.split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
      if (fieldType === "Number" && Number.isFinite(Number(part))) return Number(part);
      if (fieldType === "Boolean" && (part === "true" || part === "false")) return part === "true";
      return part;
    });
  }
  const trimmed = raw.trim();
  if (fieldType === "Number" && trimmed !== "" && Number.isFinite(Number(trimmed))) return Number(trimmed);
  if (fieldType === "Boolean" && (trimmed === "true" || trimmed === "false")) return trimmed === "true";
  return trimmed;
}

function filterValueToText(value: JsonValue): string {
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ");
  return String(value ?? "");
}

function summarizePermission(permission: AppDataPermissionDefinition | undefined): { label: string; scope: string; tone: "none" | "own" | "all" } {
  if (!permission) return { label: "Unrestricted (no rule)", scope: "Default", tone: "none" };
  const ops = [
    permission.canRead ? "Read" : "",
    permission.canCreate ? "Create" : "",
    permission.canUpdate ? "Update" : "",
    permission.canDelete ? "Delete" : "",
  ].filter(Boolean);
  if (ops.length === 0) return { label: "No access", scope: "Blocked", tone: "none" };
  return {
    label: ops.join(" · "),
    scope: permission.ownRecordsOnly ? "Own data only" : "All records",
    tone: permission.ownRecordsOnly ? "own" : "all",
  };
}

export function DataPermissionPanel({ appId, roles, token }: { appId: string; roles: AppRoleDefinition[]; token: string }) {
  const [entities, setEntities] = useState<EntityDefinition[]>([]);
  const [permissions, setPermissions] = useState<AppDataPermissionDefinition[]>([]);
  const [roleId, setRoleId] = useState("");
  const [entityId, setEntityId] = useState("");
  const [readFields, setReadFields] = useState<string[]>([]);
  const [writeFields, setWriteFields] = useState<string[]>([]);
  const [recordActions, setRecordActions] = useState({ canRead: false, canCreate: false, canUpdate: false, canDelete: false });
  const [ownRecordsOnly, setOwnRecordsOnly] = useState(false);
  const [ownerField, setOwnerField] = useState("");
  const [filterRows, setFilterRows] = useState<FilterDraftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      apiRequest<{ entities: EntityDefinition[] }>(`/api/apps/${appId}/entities`, {}, token),
      apiRequest<{ permissions: AppDataPermissionDefinition[] }>(`/api/apps/${appId}/data-permissions`, {}, token),
    ]).then(([entityResult, permissionResult]) => {
      if (!active) return;
      setEntities(entityResult.entities);
      setPermissions(permissionResult.permissions);
      setRoleId((current) => roles.some((role) => role.id === current) ? current : roles[0]?.id ?? "");
      setEntityId((current) => entityResult.entities.some((entity) => entity.id === current) ? current : entityResult.entities[0]?.id ?? "");
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "Entity permissions could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [appId, roles, token]);

  const entity = entities.find((item) => item.id === entityId);
  const selectedRole = roles.find((item) => item.id === roleId);
  const currentPermission = useMemo(
    () => permissions.find((item) => item.roleId === roleId && item.entityId === entityId),
    [permissions, roleId, entityId],
  );

  useEffect(() => {
    setError("");
    setNotice("");
    if (currentPermission) {
      setReadFields(currentPermission.readFields);
      setWriteFields(currentPermission.writeFields);
      setRecordActions({
        canRead: currentPermission.canRead,
        canCreate: currentPermission.canCreate,
        canUpdate: currentPermission.canUpdate,
        canDelete: currentPermission.canDelete,
      });
      setOwnRecordsOnly(currentPermission.ownRecordsOnly ?? false);
      setOwnerField(currentPermission.ownerField ?? "");
      setFilterRows(currentPermission.recordFilters.map((filter, idx) => ({
        id: `filter-${idx}-${filter.field}`,
        field: filter.field,
        operator: filter.operator,
        valueText: filterValueToText(filter.value),
      })));
    } else {
      setReadFields([]);
      setWriteFields([]);
      setRecordActions({ canRead: false, canCreate: false, canUpdate: false, canDelete: false });
      setOwnRecordsOnly(false);
      setOwnerField("");
      setFilterRows([]);
    }
  }, [currentPermission, entityId, roleId]);

  const applyPreset = (preset: "readonly" | "selfEdit" | "full" | "none"): void => {
    if (!entity) return;
    const allFields = entity.fields.map((field) => field.name);
    const editableFields = entity.fields.filter((field) => !field.autoNumber).map((field) => field.name);
    if (preset === "none") {
      setRecordActions({ canRead: false, canCreate: false, canUpdate: false, canDelete: false });
      setReadFields([]);
      setWriteFields([]);
      setOwnRecordsOnly(false);
    } else if (preset === "readonly") {
      setRecordActions({ canRead: true, canCreate: false, canUpdate: false, canDelete: false });
      setReadFields(allFields);
      setWriteFields([]);
      setOwnRecordsOnly(false);
    } else if (preset === "selfEdit") {
      setRecordActions({ canRead: true, canCreate: false, canUpdate: true, canDelete: false });
      setReadFields(allFields);
      setWriteFields(editableFields);
      setOwnRecordsOnly(true);
    } else {
      setRecordActions({ canRead: true, canCreate: true, canUpdate: true, canDelete: true });
      setReadFields(allFields);
      setWriteFields(editableFields);
      setOwnRecordsOnly(false);
    }
  };

  const save = async (): Promise<void> => {
    if (!entity || !roleId) return;
    const recordFilters: EntityQueryFilter[] = [];
    for (const row of filterRows) {
      if (!row.field) continue;
      const fieldMeta = entity.fields.find((item) => item.name === row.field);
      recordFilters.push({
        field: row.field,
        operator: row.operator,
        value: parseFilterValue(row.operator, row.valueText, fieldMeta?.type),
      });
    }
    const input = setAppDataPermissionInputSchema.safeParse({
      roleId,
      entityId,
      ...recordActions,
      ownRecordsOnly,
      ...(ownRecordsOnly && ownerField ? { ownerField } : {}),
      readFields,
      writeFields,
      recordFilters,
    });
    if (!input.success) {
      setError(input.error.issues[0]?.message ?? "The data access rule is invalid.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{ permission: AppDataPermissionDefinition }>(`/api/apps/${appId}/data-permissions`, {
        method: "PUT",
        body: JSON.stringify(input.data),
      }, token);
      setPermissions((current) => [...current.filter((item) => !(item.roleId === roleId && item.entityId === entityId)), result.permission]);
      setNotice(`Data access saved for ${selectedRole?.name ?? "role"} on ${entity.name}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Data access could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const toggleField = (value: string, values: string[], setter: (next: string[]) => void, checked: boolean): void => {
    setter(checked ? [...new Set([...values, value])] : values.filter((item) => item !== value));
  };

  const remove = async (): Promise<void> => {
    if (!currentPermission) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest<void>(`/api/apps/${appId}/data-permissions/${currentPermission.id}`, { method: "DELETE" }, token);
      setPermissions((current) => current.filter((item) => item.id !== currentPermission.id));
      setNotice("The data permission rule was removed.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The data permission could not be removed.");
    } finally {
      setSaving(false);
    }
  };

  const addFilterRow = (): void => {
    const firstField = entity?.fields[0]?.name ?? "";
    setFilterRows((current) => [...current, { id: crypto.randomUUID(), field: firstField, operator: "eq", valueText: "" }]);
  };

  const emailCandidateFields = entity?.fields.filter((field) => field.type === "Email" || field.type === "String") ?? [];

  return (
    <section className="access-panel data-permission-panel">
      <div className="access-panel-heading">
        <div>
          <h3>Entity & row-level permissions</h3>
          <p>Control which entities each role can read, create, edit, or delete—and whether users see all records or only their own data.</p>
        </div>
      </div>
      {error && <p className="backend-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")}>Dismiss</button></p>}
      {notice && <p className="backend-notice" role="status">✓ {notice}</p>}
      {loading ? (
        <div className="backend-loading"><span className="workspace-spinner" /><p>Loading entity access…</p></div>
      ) : roles.length === 0 || entities.length === 0 ? (
        <p className="access-empty">Create at least one app role and one entity to configure data access.</p>
      ) : (
        <>
          <div className="data-permission-selectors">
            <label>
              Role
              <select value={roleId} onChange={(event) => setRoleId(event.currentTarget.value)}>
                {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
            </label>
            <label>
              Entity
              <select value={entityId} onChange={(event) => setEntityId(event.currentTarget.value)}>
                {entities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          </div>

          <div className="data-permission-matrix" aria-label={`Entity access summary for ${selectedRole?.name ?? "role"}`}>
            {entities.map((item) => {
              const rule = permissions.find((perm) => perm.roleId === roleId && perm.entityId === item.id);
              const summary = summarizePermission(rule);
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`data-permission-entity-card${item.id === entityId ? " is-selected" : ""}`}
                  onClick={() => setEntityId(item.id)}
                >
                  <div className="data-permission-entity-top">
                    <strong>{item.name}</strong>
                    <span className={`data-permission-scope-pill is-${summary.tone}`}>{summary.scope}</span>
                  </div>
                  <small>{summary.label}</small>
                </button>
              );
            })}
          </div>

          <div className="data-permission-presets">
            <span>Quick presets:</span>
            <button type="button" className="backend-button secondary" onClick={() => applyPreset("readonly")}>Read all</button>
            <button type="button" className="backend-button secondary" onClick={() => applyPreset("selfEdit")}>Own data (Read & Edit)</button>
            <button type="button" className="backend-button secondary" onClick={() => applyPreset("full")}>Full CRUD (All)</button>
            <button type="button" className="backend-button secondary" onClick={() => applyPreset("none")}>No access</button>
          </div>

          <p className="data-permission-current">
            {currentPermission
              ? `Active rule for ${selectedRole?.name} on ${entity?.name}.`
              : `No rule saved for ${selectedRole?.name} on ${entity?.name} yet. Save a rule below to restrict operations, fields, or row ownership.`}
          </p>

          <fieldset className="data-permission-scope">
            <legend>Row visibility & ownership</legend>
            <div className="data-permission-scope-options">
              <label className={`data-permission-scope-option${!ownRecordsOnly ? " is-active" : ""}`}>
                <input type="radio" name="record-scope" checked={!ownRecordsOnly} onChange={() => setOwnRecordsOnly(false)} />
                <div>
                  <strong>All records</strong>
                  <small>Users in this role can view/manage every record in {entity?.name ?? "this entity"} (e.g. shared lists like Departments).</small>
                </div>
              </label>
              <label className={`data-permission-scope-option${ownRecordsOnly ? " is-active" : ""}`}>
                <input type="radio" name="record-scope" checked={ownRecordsOnly} onChange={() => setOwnRecordsOnly(true)} />
                <div>
                  <strong>User&apos;s own records only</strong>
                  <small>Each user only sees and modifies their own {entity?.name ?? "entity"} record. Other entities are unaffected.</small>
                </div>
              </label>
            </div>
            {ownRecordsOnly && (
              <label className="data-permission-owner-field">
                <span>Match user ownership by</span>
                <select value={ownerField} onChange={(event) => setOwnerField(event.currentTarget.value)}>
                  <option value="">Auto (assigned owner, creator account, or matching Email field)</option>
                  {emailCandidateFields.map((field) => (
                    <option key={field.id} value={field.name}>
                      {field.label} ({field.name} · {field.type})
                    </option>
                  ))}
                </select>
                <small>For pre-loaded records (like 500 employees), matching by an Email field automatically links each record to the signed-in employee&apos;s email.</small>
              </label>
            )}
          </fieldset>

          <fieldset className="data-permission-actions">
            <legend>Allowed operations</legend>
            {([
              ["canRead", "Read records"],
              ["canCreate", "Create records"],
              ["canUpdate", "Edit / Update records"],
              ["canDelete", "Delete records"],
            ] as const).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={recordActions[key]}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setRecordActions((current) => ({ ...current, [key]: checked }));
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>

          <div className="data-permission-fields">
            <div className="data-permission-field-toolbar">
              <span>Field-level access</span>
              <div>
                <button type="button" onClick={() => setReadFields(entity?.fields.map((f) => f.name) ?? [])}>All Read</button>
                <button type="button" onClick={() => setReadFields([])}>No Read</button>
                <button type="button" onClick={() => setWriteFields(entity?.fields.filter((f) => !f.autoNumber).map((f) => f.name) ?? [])}>All Write</button>
                <button type="button" onClick={() => setWriteFields([])}>No Write</button>
              </div>
            </div>
            <div className="data-permission-field-header"><strong>Field</strong><strong>Read</strong><strong>Write</strong></div>
            {entity?.fields.map((field) => (
              <div className="data-permission-field-row" key={field.id}>
                <span>
                  <strong>{field.label}</strong>
                  <small>{field.name} · {field.type}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={`Allow ${field.name} read`}
                  checked={readFields.includes(field.name)}
                  onChange={(event) => toggleField(field.name, readFields, setReadFields, event.currentTarget.checked)}
                />
                <input
                  type="checkbox"
                  aria-label={`Allow ${field.name} write`}
                  disabled={Boolean(field.autoNumber)}
                  checked={writeFields.includes(field.name)}
                  onChange={(event) => toggleField(field.name, writeFields, setWriteFields, event.currentTarget.checked)}
                />
              </div>
            ))}
          </div>

          <div className="data-permission-filter-builder">
            <div className="data-permission-field-toolbar">
              <span>Additional record filters (optional)</span>
              <button type="button" onClick={addFilterRow}>＋ Add filter</button>
            </div>
            {filterRows.length === 0 ? (
              <small className="access-help">No extra field filters. Multiple filters combine with AND; multiple roles combine with OR.</small>
            ) : (
              <div className="data-permission-filter-rows">
                {filterRows.map((row) => (
                  <div className="data-permission-filter-row" key={row.id}>
                    <select aria-label="Filter field" value={row.field} onChange={(event) => {
                      const next = event.currentTarget.value;
                      setFilterRows((current) => current.map((item) => item.id === row.id ? { ...item, field: next } : item));
                    }}>
                      <option value="">Field…</option>
                      {entity?.fields.map((field) => <option key={field.id} value={field.name}>{field.label}</option>)}
                    </select>
                    <select aria-label="Filter operator" value={row.operator} onChange={(event) => {
                      const next = event.currentTarget.value as EntityQueryOperator;
                      setFilterRows((current) => current.map((item) => item.id === row.id ? { ...item, operator: next } : item));
                    }}>
                      {entityQueryOperators.map((op) => <option key={op} value={op}>{op}</option>)}
                    </select>
                    <input
                      aria-label="Filter value"
                      value={row.valueText}
                      placeholder={row.operator === "in" ? "val1, val2" : "value"}
                      onChange={(event) => {
                        const next = event.currentTarget.value;
                        setFilterRows((current) => current.map((item) => item.id === row.id ? { ...item, valueText: next } : item));
                      }}
                    />
                    <button type="button" className="backend-button danger" aria-label="Remove filter" onClick={() => setFilterRows((current) => current.filter((item) => item.id !== row.id))}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="data-permission-actions-row">
            <button className="backend-button primary" type="button" disabled={saving} onClick={() => void save()}>
              {saving ? "Saving access…" : "Save data permissions"}
            </button>
            {currentPermission && (
              <button className="backend-button danger" type="button" disabled={saving} onClick={() => void remove()}>
                Remove rule
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
