import { useMemo, useState, type FormEvent } from "react";
import type {
  AppValueHelpDefinition,
  EntityFieldDefinition,
  ValueHelpConfigOption,
  ValueHelpType,
} from "@kritix/shared";
import { apiRequest } from "../api/client.js";

export interface ValueHelpStudioEntity {
  id: string;
  name: string;
  slug: string;
  fields: EntityFieldDefinition[];
}

export interface ValueHelpDraft {
  id?: string;
  name: string;
  type: ValueHelpType;
  description: string;
  options: ValueHelpConfigOption[];
  sourceEntityId: string;
  displayField: string;
  secondaryField: string;
}

export const blankValueHelpDraft = (entities: ValueHelpStudioEntity[]): ValueHelpDraft => {
  const firstEntity = entities[0];
  const defaultDisplay = firstEntity?.fields.find((field) => !field.primaryKey && field.type !== "Relation")?.name
    ?? firstEntity?.fields[0]?.name
    ?? "";
  return {
    name: "",
    type: "vhConfig",
    description: "",
    options: [{ value: "", label: "" }],
    sourceEntityId: firstEntity?.id ?? "",
    displayField: defaultDisplay,
    secondaryField: "",
  };
};

export function parseBulkValueHelpLines(rawText: string): ValueHelpConfigOption[] {
  const rows: ValueHelpConfigOption[] = [];
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const divider = trimmed.indexOf("|");
    if (divider < 0) {
      rows.push({ value: trimmed });
    } else {
      const value = trimmed.slice(0, divider).trim();
      const label = trimmed.slice(divider + 1).trim();
      if (value) rows.push({ value, ...(label ? { label } : {}) });
    }
  }
  return rows;
}

export function buildValueHelpInput(draft: ValueHelpDraft): Record<string, unknown> {
  const name = draft.name.trim();
  if (!name) throw new Error("Enter a Value Help name.");
  const description = draft.description.trim();

  if (draft.type === "vhConfig") {
    const options = draft.options
      .map((option) => ({
        value: option.value.trim(),
        ...(option.label?.trim() ? { label: option.label.trim() } : {}),
      }))
      .filter((option) => option.value.length > 0);
    if (options.length === 0) throw new Error("Add at least one option value for VH Config.");
    const seen = new Set<string>();
    for (const option of options) {
      const key = option.value.toLowerCase();
      if (seen.has(key)) throw new Error(`Duplicate option value “${option.value}”.`);
      seen.add(key);
    }
    return {
      name,
      type: "vhConfig",
      ...(description ? { description } : {}),
      options,
    };
  }

  if (!draft.sourceEntityId) throw new Error("Choose a target entity for VH Query.");
  if (!draft.displayField) throw new Error("Choose a denormalized display field for VH Query.");
  return {
    name,
    type: "vhQuery",
    ...(description ? { description } : {}),
    options: [],
    sourceEntityId: draft.sourceEntityId,
    displayField: draft.displayField,
    ...(draft.secondaryField && draft.secondaryField !== draft.displayField ? { secondaryField: draft.secondaryField } : {}),
  };
}

export function ValueHelpStudio({
  appId,
  token,
  entities,
  valueHelps,
  onChanged,
}: {
  appId: string;
  token: string;
  entities: ValueHelpStudioEntity[];
  valueHelps: AppValueHelpDefinition[];
  onChanged: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<ValueHelpDraft>(() => blankValueHelpDraft(entities));
  const [bulkText, setBulkText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<{
    id: string;
    name: string;
    primaryKeyField?: string | null;
    displayField?: string | null;
    options: Array<{ value: string; label: string; primaryKeyValue?: string }>;
  } | null>(null);

  const selectedSourceEntity = useMemo(
    () => entities.find((entity) => entity.id === draft.sourceEntityId),
    [entities, draft.sourceEntityId],
  );
  const sourceEntityFields = useMemo(
    () => (selectedSourceEntity?.fields ?? []).filter((field) => !["Object", "Array", "Attachment", "File/Image", "Relation"].includes(field.type)),
    [selectedSourceEntity],
  );
  const sourcePkField = selectedSourceEntity?.fields.find((field) => field.primaryKey === true);

  const assignedFieldsByVh = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const entity of entities) {
      for (const field of entity.fields) {
        if (!field.valueHelpId) continue;
        const list = map.get(field.valueHelpId) ?? [];
        list.push(`${entity.name}.${field.name}`);
        map.set(field.valueHelpId, list);
      }
    }
    return map;
  }, [entities]);

  const setField = <K extends keyof ValueHelpDraft>(key: K, value: ValueHelpDraft[K]): void => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const resetForm = (): void => {
    setDraft(blankValueHelpDraft(entities));
    setBulkText("");
    setError("");
  };

  const appendBulkOptions = (): void => {
    const parsed = parseBulkValueHelpLines(bulkText);
    if (parsed.length === 0) return;
    setDraft((current) => {
      const existing = current.options.filter((item) => item.value.trim().length > 0);
      const seen = new Set(existing.map((item) => item.value.trim().toLowerCase()));
      const additions = parsed.filter((item) => !seen.has(item.value.trim().toLowerCase()));
      return { ...current, options: [...existing, ...additions] };
    });
    setBulkText("");
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!token || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const body = buildValueHelpInput(draft);
      await apiRequest<{ valueHelp: AppValueHelpDefinition }>(
        `/api/apps/${appId}/value-helps${draft.id ? `/${draft.id}` : ""}`,
        { method: draft.id ? "PUT" : "POST", body: JSON.stringify(body) },
        token,
      );
      await onChanged();
      setNotice(draft.id ? "Value Help updated." : "Value Help created.");
      resetForm();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Value Help could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (vh: AppValueHelpDefinition): void => {
    setError("");
    setNotice("");
    setBulkText("");
    setDraft({
      id: vh.id,
      name: vh.name,
      type: vh.type,
      description: vh.description ?? "",
      options: vh.type === "vhConfig" && vh.options.length > 0
        ? vh.options.map((option) => ({ value: option.value, label: option.label ?? "" }))
        : [{ value: "", label: "" }],
      sourceEntityId: vh.sourceEntityId ?? entities[0]?.id ?? "",
      displayField: vh.displayField ?? "",
      secondaryField: vh.secondaryField ?? "",
    });
  };

  const handleDelete = async (vh: AppValueHelpDefinition): Promise<void> => {
    if (!token || !window.confirm(`Delete Value Help “${vh.name}”? Any entity field using it will revert to standard input.`)) return;
    setError("");
    setNotice("");
    try {
      await apiRequest<void>(`/api/apps/${appId}/value-helps/${vh.id}`, { method: "DELETE" }, token);
      if (draft.id === vh.id) resetForm();
      if (preview?.id === vh.id) setPreview(null);
      await onChanged();
      setNotice(`Value Help “${vh.name}” deleted.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Value Help could not be deleted.");
    }
  };

  const handlePreview = async (vh: AppValueHelpDefinition): Promise<void> => {
    if (!token) return;
    setError("");
    try {
      const result = await apiRequest<{
        type: ValueHelpType;
        primaryKeyField?: string | null;
        displayField?: string | null;
        options: Array<{ value: string; label: string; primaryKeyValue?: string }>;
      }>(`/api/apps/${appId}/value-helps/${vh.id}/options`, {}, token);
      setPreview({
        id: vh.id,
        name: vh.name,
        primaryKeyField: result.primaryKeyField ?? null,
        displayField: result.displayField ?? null,
        options: result.options,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not preview Value Help options.");
    }
  };

  return (
    <section className="backend-section-panel">
      <div className="backend-section-heading">
        <div>
          <p className="backend-eyebrow">VALUE HELPS (VH)</p>
          <h2>Value Help Config &amp; Query</h2>
          <p>Define reusable manual picklists (<strong>VH Config</strong>) for scalar fields or dynamic relation lookups (<strong>VH Query</strong>) with denormalized display fields.</p>
        </div>
      </div>

      {error && <div className="backend-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")}>Dismiss</button></div>}
      {notice && <div className="backend-notice" role="status">✓ {notice}</div>}

      <div className="automation-columns">
        <form className="automation-form" onSubmit={(event) => void handleSave(event)}>
          <div className="workflow-actions-heading">
            <div>
              <strong>{draft.id ? "Edit Value Help" : "Create Value Help"}</strong>
              <small>{draft.type === "vhConfig" ? "Manual selectable values for String, Number, or Email fields" : "Entity relation lookup showing a denormalized display field"}</small>
            </div>
            {draft.id && (
              <button type="button" className="backend-button secondary" onClick={resetForm}>
                New Value Help
              </button>
            )}
          </div>

          <label>
            Name
            <input
              required
              maxLength={80}
              value={draft.name}
              placeholder={draft.type === "vhConfig" ? "e.g. Indian States" : "e.g. Powers Lookup"}
              onChange={(event) => setField("name", event.currentTarget.value)}
            />
          </label>

          <label>
            Value Help type
            <select
              value={draft.type}
              onChange={(event) => {
                const nextType = event.currentTarget.value as ValueHelpType;
                setDraft((current) => ({
                  ...current,
                  type: nextType,
                  sourceEntityId: current.sourceEntityId || entities[0]?.id || "",
                }));
              }}
            >
              <option value="vhConfig">VH Config (Manual option list)</option>
              <option value="vhQuery">VH Query (Related entity + denormalized display field)</option>
            </select>
          </label>

          <label>
            Description (optional)
            <input
              maxLength={300}
              value={draft.description}
              placeholder="Where this Value Help is used"
              onChange={(event) => setField("description", event.currentTarget.value)}
            />
          </label>

          {draft.type === "vhConfig" ? (
            <div className="vh-config-editor">
              <div className="workflow-actions-heading">
                <div>
                  <strong>Configured Values ({draft.options.filter((item) => item.value.trim()).length})</strong>
                  <small>Add exact stored values and optional friendly display labels.</small>
                </div>
                <button
                  type="button"
                  className="backend-button secondary"
                  onClick={() => setField("options", [...draft.options, { value: "", label: "" }])}
                >
                  ＋ Add value
                </button>
              </div>

              <div className="vh-option-list">
                {draft.options.map((option, index) => (
                  <div className="vh-option-row" key={`vh-opt-${index}`}>
                    <input
                      aria-label={`Option value ${index + 1}`}
                      value={option.value}
                      placeholder="Stored value (e.g. MH)"
                      onChange={(event) => {
                        const val = event.currentTarget.value;
                        setDraft((current) => ({
                          ...current,
                          options: current.options.map((item, i) => (i === index ? { ...item, value: val } : item)),
                        }));
                      }}
                    />
                    <input
                      aria-label={`Option label ${index + 1}`}
                      value={option.label ?? ""}
                      placeholder="Display label (e.g. Maharashtra)"
                      onChange={(event) => {
                        const lbl = event.currentTarget.value;
                        setDraft((current) => ({
                          ...current,
                          options: current.options.map((item, i) => (i === index ? { ...item, label: lbl } : item)),
                        }));
                      }}
                    />
                    <button
                      type="button"
                      className="backend-button danger"
                      aria-label={`Remove option ${index + 1}`}
                      disabled={draft.options.length <= 1}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          options: current.options.filter((_, i) => i !== index),
                        }))
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>

              <div className="vh-bulk-box">
                <label>
                  Quick paste list (one per line, or <code>value|Display Label</code>)
                  <textarea
                    rows={3}
                    value={bulkText}
                    placeholder={"MH|Maharashtra\nKA|Karnataka\nDL|Delhi"}
                    onChange={(event) => setBulkText(event.currentTarget.value)}
                  />
                </label>
                <button type="button" className="backend-button secondary" onClick={appendBulkOptions} disabled={!bulkText.trim()}>
                  ＋ Append pasted values
                </button>
              </div>
            </div>
          ) : (
            <div className="vh-query-editor">
              <label>
                Target entity (source of records)
                <select
                  required
                  value={draft.sourceEntityId}
                  onChange={(event) => {
                    const nextEntityId = event.currentTarget.value;
                    const nextEntity = entities.find((entity) => entity.id === nextEntityId);
                    const nextDisplay = nextEntity?.fields.find((f) => !f.primaryKey && f.type !== "Relation")?.name
                      ?? nextEntity?.fields[0]?.name
                      ?? "";
                    setDraft((current) => ({
                      ...current,
                      sourceEntityId: nextEntityId,
                      displayField: nextDisplay,
                      secondaryField: "",
                    }));
                  }}
                >
                  <option value="">Choose target entity</option>
                  {entities.map((entity) => (
                    <option key={entity.id} value={entity.id}>{entity.name}</option>
                  ))}
                </select>
              </label>

              {selectedSourceEntity && (
                <p className="backend-dialog-note">
                  Stored link: internal relation ID / primary key ({sourcePkField ? <code>{sourcePkField.name}</code> : "Record ID"}). Choose a denormalized field below to display in place of the key.
                </p>
              )}

              <label>
                Denormalized display field (shown to users)
                <select
                  required
                  value={draft.displayField}
                  onChange={(event) => setField("displayField", event.currentTarget.value)}
                >
                  <option value="">Choose display field</option>
                  {sourceEntityFields.map((field) => (
                    <option key={field.id} value={field.name}>
                      {field.label} ({field.name}){field.primaryKey ? " · Primary key" : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Secondary helper field (optional)
                <select
                  value={draft.secondaryField}
                  onChange={(event) => setField("secondaryField", event.currentTarget.value)}
                >
                  <option value="">None</option>
                  {sourceEntityFields
                    .filter((field) => field.name !== draft.displayField)
                    .map((field) => (
                      <option key={field.id} value={field.name}>
                        {field.label} ({field.name})
                      </option>
                    ))}
                </select>
              </label>
            </div>
          )}

          <button type="submit" className="backend-button primary" disabled={saving}>
            {saving ? "Saving…" : draft.id ? "Save Value Help" : "Create Value Help"}
          </button>
        </form>

        <div className="workflow-list">
          {valueHelps.length === 0 ? (
            <div className="backend-empty-state compact">
              <span>❖</span>
              <h3>No Value Helps yet</h3>
              <p>Create a <strong>VH Config</strong> list (like 28 states) or a <strong>VH Query</strong> relation lookup, then assign it to any entity field.</p>
            </div>
          ) : (
            valueHelps.map((vh) => {
              const sourceEntity = vh.sourceEntityId ? entities.find((entity) => entity.id === vh.sourceEntityId) : undefined;
              const assigned = assignedFieldsByVh.get(vh.id) ?? [];
              return (
                <article className="workflow-card is-enabled" key={vh.id}>
                  <div className="workflow-card-heading">
                    <span className="workflow-state-mark" aria-hidden="true">{vh.type === "vhConfig" ? "≡" : "⌕"}</span>
                    <div>
                      <strong>{vh.name}</strong>
                      <small>
                        {vh.type === "vhConfig"
                          ? `VH Config · ${vh.options.length} option${vh.options.length === 1 ? "" : "s"}`
                          : `VH Query · ${sourceEntity?.name ?? "Unknown entity"} → displays ${vh.displayField ?? "PK"}${vh.secondaryField ? ` (${vh.secondaryField})` : ""}`}
                      </small>
                    </div>
                    <span className="backend-type-pill">{vh.type === "vhConfig" ? "VH Config" : "VH Query"}</span>
                  </div>
                  {vh.description && <p>{vh.description}</p>}
                  <p>
                    <strong>Assigned fields:</strong>{" "}
                    {assigned.length > 0 ? assigned.join(", ") : "None yet (assign in Entities → Edit field)"}
                  </p>
                  <div className="backend-row-actions">
                    <button type="button" onClick={() => void handlePreview(vh)}>Preview options</button>
                    <button type="button" onClick={() => handleEdit(vh)}>Edit</button>
                    <button type="button" className="is-danger" onClick={() => void handleDelete(vh)}>Delete</button>
                  </div>
                </article>
              );
            })
          )}

          {preview && (
            <article className="workflow-card" aria-live="polite">
              <div className="workflow-card-heading">
                <div>
                  <strong>Preview: {preview.name}</strong>
                  <small>
                    {preview.displayField
                      ? `Displaying denormalized field “${preview.displayField}” while storing relation ID`
                      : `${preview.options.length} configured options`}
                  </small>
                </div>
                <button type="button" className="backend-button secondary" onClick={() => setPreview(null)}>Close</button>
              </div>
              {preview.options.length === 0 ? (
                <p>No options available yet.</p>
              ) : (
                <ul className="vh-preview-list">
                  {preview.options.slice(0, 15).map((opt) => (
                    <li key={opt.value}>
                      <strong>{opt.label}</strong>
                      <code>{opt.primaryKeyValue ?? opt.value}</code>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          )}
        </div>
      </div>
    </section>
  );
}
