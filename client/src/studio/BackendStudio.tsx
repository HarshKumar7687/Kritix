import { Component, useCallback, useEffect, useMemo, useState, type ChangeEvent, type ErrorInfo, type FormEvent, type ReactNode } from "react";
import { defaultAppPages, entityFieldTypes, entityPrimaryKeyTypes, type AppValueHelpDefinition, type EndUserAccountDefinition, type EntityAttachmentValue, type EntityFieldDefinition, type EntityFieldType, type EntityLocationValue, type EntityPrimaryKeyType, type EntityRelationship, type RelationshipType } from "@kritix/shared";
import { apiRequest } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.js";
import { AppearanceToggle, useStudioAppearance } from "./StudioAppearance.js";
import type { StudioApp } from "./types.js";
import { AccessStudio } from "./AccessStudio.js";
import { AppModeSwitchbar } from "./AppModeSwitchbar.js";
import { AppVersionHistory } from "./AppVersionHistory.js";
import { AppFileStorage } from "./AppFileStorage.js";
import { ValueHelpStudio } from "./ValueHelpStudio.js";
import { WorkflowStudio } from "./WorkflowStudio.js";
import { applyDocumentSeo, DEFAULT_SEO_DESCRIPTION } from "../seo/documentMeta.js";

type BackendEntity = {
  id: string;
  appId: string;
  name: string;
  slug: string;
  fields: EntityFieldDefinition[];
  createdAt: string;
  updatedAt: string;
  recordCount: number;
};
type BackendRecord = {
  id: string;
  data: Record<string, unknown>;
  ownerEndUserId?: string;
  createdAt: string;
  updatedAt: string;
  relations?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
};
type LocationDraft = { latitude: string; longitude: string; address: string };
type RecordsResponse = { records: BackendRecord[]; page: number; pageSize: number; total: number; totalPages: number };
type BackendTab = "entities" | "relationships" | "valueHelps" | "records" | "access" | "workflows" | "files" | "history";
type EntityDialog = { kind: "create" } | { kind: "rename"; entity: BackendEntity };
type AutoNumberDraft = { prefix: string; suffix: string; startAt: string };
type FieldDraft = {
  id?: string;
  name: string;
  label: string;
  type: EntityFieldType;
  required: boolean;
  unique: boolean;
  primaryKey: boolean;
  defaultText: string;
  description: string;
  min: string;
  max: string;
  minLength: string;
  maxLength: string;
  relationEntityId: string;
  relationMany: boolean;
  valueHelpId: string;
  autoNumber: AutoNumberDraft | null;
};
type RelationshipDraft = {
  id?: string;
  name: string;
  sourceEntityId: string;
  targetEntityId: string;
  type: RelationshipType;
  fieldName: string;
  inverseFieldName: string;
};

const blankField = (): FieldDraft => ({ name: "", label: "", type: "String", required: false, unique: false, primaryKey: false, defaultText: "", description: "", min: "", max: "", minLength: "", maxLength: "", relationEntityId: "", relationMany: false, valueHelpId: "", autoNumber: null });
const blankRelationship = (): RelationshipDraft => ({ name: "", sourceEntityId: "", targetEntityId: "", type: "one-to-many", fieldName: "", inverseFieldName: "" });

function dialogShell(title: string, children: ReactNode, onClose: () => void, danger = false) {
  return <div className="backend-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="backend-dialog" role="dialog" aria-modal="true" aria-label={title}><button type="button" className="backend-dialog-close" aria-label="Close" onClick={onClose}>×</button><span className={`backend-dialog-mark${danger ? " is-danger" : ""}`} aria-hidden="true">{danger ? "!" : "✦"}</span><h2>{title}</h2>{children}</section></div>;
}

function valueToText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value, null, 2);
}

function fieldDescription(field: EntityFieldDefinition, valueHelpById?: Map<string, AppValueHelpDefinition>): string {
  const parts = [field.required ? "Required" : "Optional", field.unique ? "Unique" : ""].filter(Boolean);
  if (field.autoNumber) parts.push(`Auto number from ${field.autoNumber.startAt}`);
  if (field.type === "Relation") parts.push(field.relationMany ? "Multiple references" : "Single reference");
  if (field.valueHelpId) {
    const vh = valueHelpById?.get(field.valueHelpId);
    if (vh) parts.push(`${vh.type === "vhConfig" ? "VH Config" : "VH Query"}: ${vh.name}`);
  }
  if (field.validation?.min !== undefined || field.validation?.max !== undefined) parts.push(`${field.validation.min ?? "−∞"} to ${field.validation.max ?? "∞"}`);
  if (field.validation?.minLength !== undefined || field.validation?.maxLength !== undefined) parts.push(`${field.validation.minLength ?? 0}–${field.validation.maxLength ?? "∞"} chars`);
  return parts.join(" · ");
}

function AutoNumberSettingsDialog({
  initial, fieldType, onClose, onSave,
}: { initial: AutoNumberDraft | null; fieldType: EntityFieldType; onClose: () => void; onSave: (settings: AutoNumberDraft) => void }) {
  const [prefix, setPrefix] = useState(initial?.prefix ?? "");
  const [suffix, setSuffix] = useState(initial?.suffix ?? "");
  const [startAt, setStartAt] = useState(initial?.startAt ?? "1");
  const [error, setError] = useState("");
  const save = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const startingValue = Number(startAt);
    if (!Number.isSafeInteger(startingValue) || startingValue < 0) { setError("Enter a whole number from 0 upward."); return; }
    onSave({ prefix: fieldType === "String" ? prefix : "", suffix: fieldType === "String" ? suffix : "", startAt: String(startingValue) });
  };
  return dialogShell("Configure auto number", <form className="backend-form" onSubmit={save}>
    <p className="backend-dialog-note">A new value is assigned each time a record is created. The sequence is saved with this field and continues after a restart.</p>
    <div className="backend-form-grid"><label>Prefix<input autoFocus maxLength={64} value={prefix} disabled={fieldType === "Number"} placeholder={fieldType === "Number" ? "String fields only" : "e.g. INV-"} onChange={(event) => setPrefix(event.currentTarget.value)} /></label><label>Suffix<input maxLength={64} value={suffix} disabled={fieldType === "Number"} placeholder={fieldType === "Number" ? "String fields only" : "e.g. -2026"} onChange={(event) => setSuffix(event.currentTarget.value)} /></label></div>
    <label>Starting point<input type="number" min="0" step="1" required value={startAt} onChange={(event) => setStartAt(event.currentTarget.value)} /><small>The first new record receives this number; each record after it increments by one.</small></label>
    {fieldType === "Number" && <p className="backend-dialog-note">Number fields store a numeric value, so prefix and suffix are available on String fields.</p>}
    <div className="backend-auto-number-preview"><span>Preview</span><strong>{fieldType === "Number" ? startAt || "1" : `${prefix}${startAt || "1"}${suffix}`}</strong></div>
    {error && <p className="backend-form-error" role="alert">{error}</p>}
    <div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={onClose}>Cancel</button><button type="submit" className="backend-button primary">Save auto number</button></div>
  </form>, onClose);
}

function FieldDialog({
  draft, entities, valueHelps, hasPrimaryKey, onClose, onSave,
}: { draft: FieldDraft; entities: BackendEntity[]; valueHelps: AppValueHelpDefinition[]; hasPrimaryKey: boolean; onClose: () => void; onSave: (draft: FieldDraft) => Promise<void> }) {
  const [value, setValue] = useState(draft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [autoNumberDialog, setAutoNumberDialog] = useState(false);
  const set = <K extends keyof FieldDraft>(key: K, next: FieldDraft[K]): void => setValue((current) => ({ ...current, [key]: next }));
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSaving(true); setError("");
    try { await onSave(value); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "The field could not be saved."); }
    finally { setSaving(false); }
  };
  const showsNumberRules = value.type === "Number";
  const showsTextRules = value.type === "String" || value.type === "Email";
  const compatibleValueHelps = value.autoNumber
    ? []
    : value.type === "Relation"
      ? valueHelps.filter((vh) => vh.type === "vhQuery" && vh.sourceEntityId === value.relationEntityId)
      : ["String", "Number", "Email"].includes(value.type)
        ? valueHelps.filter((vh) => vh.type === "vhConfig")
        : [];
  const showsValueHelp = !value.autoNumber && (["String", "Number", "Email"].includes(value.type) || (value.type === "Relation" && Boolean(value.relationEntityId)));
  const defaultType = value.type === "Number" ? "number" : value.type === "Date" ? "date" : value.type === "Boolean" ? "boolean" : ["Object", "Array", "Attachment", "Location"].includes(value.type) ? "json" : "text";
  return <>{dialogShell(draft.id ? "Edit field" : "Add a field", <form className="backend-form" onSubmit={(event) => void submit(event)}>
    <div className="backend-form-grid"><label>Field name<input autoFocus required value={value.name} placeholder="first_name" onChange={(event) => set("name", event.currentTarget.value)} /><small>Use letters, numbers, and underscores; begin with a letter.</small></label><label>Display label<input required value={value.label} placeholder="First name" onChange={(event) => set("label", event.currentTarget.value)} /></label></div>
    <label>Field type<select value={value.type === "Attachment" ? "File/Image" : value.type} onChange={(event) => { const type = event.currentTarget.value as EntityFieldType; setValue((current) => ({ ...current, type, autoNumber: type === "String" ? current.autoNumber : null, valueHelpId: "" })); }}>{entityFieldTypes.filter((type) => type !== "Attachment").map((type) => <option key={type} value={type} disabled={value.primaryKey && !entityPrimaryKeyTypes.includes(type as EntityPrimaryKeyType)}>{type}</option>)}</select></label>
    {value.type === "Relation" && <div className="backend-form-grid"><label>Related entity<select required value={value.relationEntityId} onChange={(event) => { const relationEntityId = event.currentTarget.value; setValue((current) => ({ ...current, relationEntityId, valueHelpId: "" })); }}><option value="">Choose an entity</option>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select></label><label className="backend-check-field"><input type="checkbox" checked={value.relationMany} onChange={(event) => set("relationMany", event.currentTarget.checked)} /><span>Allow multiple related records</span></label></div>}
    {value.type === "String" && <div className="backend-auto-number-toggle"><label className="backend-check-field"><input type="checkbox" checked={value.autoNumber !== null} onChange={(event) => { if (event.currentTarget.checked) setAutoNumberDialog(true); else { set("autoNumber", null); set("defaultText", ""); } }} /><span>Auto number</span></label>{value.autoNumber && <button type="button" className="backend-button secondary" onClick={() => setAutoNumberDialog(true)}>Configure…</button>}</div>}
    {showsValueHelp && (
      <label>
        {value.type === "Relation" ? "Value Help Query (VH Query)" : "Value Help Config (VH Config)"}
        <select value={compatibleValueHelps.some((vh) => vh.id === value.valueHelpId) ? value.valueHelpId : ""} onChange={(event) => set("valueHelpId", event.currentTarget.value)}>
          <option value="">None (standard input)</option>
          {compatibleValueHelps.map((vh) => (
            <option key={vh.id} value={vh.id}>
              {vh.name}{vh.type === "vhQuery" && vh.displayField ? ` (displays ${vh.displayField})` : ` (${vh.options.length} values)`}
            </option>
          ))}
        </select>
        <small>
          {compatibleValueHelps.length === 0
            ? value.type === "Relation"
              ? "Create a VH Query targeting this entity in the Value helps tab to display a friendly field instead of record IDs."
              : "Create a VH Config option list in the Value helps tab to make this field a selectable dropdown."
            : value.type === "Relation"
              ? "Displays the VH Query’s denormalized field while storing only the relation key."
              : "Users select from this VH Config’s predefined values."}
        </small>
      </label>
    )}
    {value.autoNumber && <p className="backend-dialog-note">Required and unique · starts at {value.autoNumber.startAt} · generated when a record is created.</p>}
    {!value.autoNumber && (defaultType === "json" ? <label>Default value (JSON)<textarea rows={3} value={value.defaultText} placeholder={value.type === "Array" || value.type === "Attachment" ? "[]" : value.type === "Location" ? '{"latitude":37.7749,"longitude":-122.4194}' : "{}"} onChange={(event) => set("defaultText", event.currentTarget.value)} /></label> : value.type === "Boolean" ? <label>Default value<select value={value.defaultText} onChange={(event) => set("defaultText", event.currentTarget.value)}><option value="">No default</option><option value="true">True</option><option value="false">False</option></select></label> : <label>Default value<input type={defaultType} value={value.defaultText} placeholder="Optional" onChange={(event) => set("defaultText", event.currentTarget.value)} /></label>)}
    {!value.autoNumber && (showsNumberRules || showsTextRules) && <fieldset className="backend-validation"><legend>Validation rules</legend><div className="backend-form-grid">{showsNumberRules ? <><label>Minimum<input type="number" value={value.min} onChange={(event) => set("min", event.currentTarget.value)} /></label><label>Maximum<input type="number" value={value.max} onChange={(event) => set("max", event.currentTarget.value)} /></label></> : <><label>Minimum length<input type="number" min="0" value={value.minLength} onChange={(event) => set("minLength", event.currentTarget.value)} /></label><label>Maximum length<input type="number" min="0" value={value.maxLength} onChange={(event) => set("maxLength", event.currentTarget.value)} /></label></>}</div></fieldset>}
    <label>Description<textarea rows={2} value={value.description} placeholder="What this field is for" onChange={(event) => set("description", event.currentTarget.value)} /></label>
    <div className="backend-check-row"><label className="backend-check-field"><input type="checkbox" checked={value.required || Boolean(value.autoNumber)} disabled={value.primaryKey || Boolean(value.autoNumber)} onChange={(event) => set("required", event.currentTarget.checked)} /><span>Required</span></label><label className="backend-check-field"><input type="checkbox" checked={value.unique || Boolean(value.autoNumber)} disabled={value.primaryKey || Boolean(value.autoNumber) || ["Array", "Object", "Attachment", "File/Image", "Location"].includes(value.type) || value.type === "Relation" && value.relationMany} onChange={(event) => set("unique", event.currentTarget.checked)} /><span>Unique</span></label><label className="backend-check-field"><input type="checkbox" checked={value.primaryKey} disabled={!value.primaryKey && (!entityPrimaryKeyTypes.includes(value.type as EntityPrimaryKeyType) || Boolean(value.autoNumber?.prefix || value.autoNumber?.suffix))} onChange={(event) => { const primaryKey = event.currentTarget.checked; setValue((current) => ({ ...current, primaryKey, ...(primaryKey ? { required: true, unique: true } : {}) })); }} /><span>Primary key</span></label></div>
    {value.primaryKey && <p className="backend-dialog-note">Primary keys are required and unique. This field’s name and scalar type can be changed; existing values will be converted when possible.</p>}
    {!value.primaryKey && hasPrimaryKey && <p className="backend-dialog-note">Making this the primary key will replace the current one. Existing records must have a value in this field, and all values must be unique.</p>}
    {error && <p className="backend-form-error" role="alert">{error}</p>}
    <div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="backend-button primary" disabled={saving}>{saving ? "Saving…" : draft.id ? "Save field" : "Add field"}</button></div>
  </form>, onClose)}{autoNumberDialog && <AutoNumberSettingsDialog initial={value.autoNumber} fieldType={value.type} onClose={() => setAutoNumberDialog(false)} onSave={(settings) => { setValue((current) => ({ ...current, autoNumber: settings, required: true, unique: true, defaultText: "", valueHelpId: "" })); setAutoNumberDialog(false); }} />}</>;
}

function RelationshipDialog({ draft, entities, onClose, onSave }: { draft: RelationshipDraft; entities: BackendEntity[]; onClose: () => void; onSave: (draft: RelationshipDraft) => Promise<void> }) {
  const [value, setValue] = useState(draft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof RelationshipDraft>(key: K, next: RelationshipDraft[K]): void => setValue((current) => ({ ...current, [key]: next }));
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault(); setSaving(true); setError("");
    try { await onSave(value); } catch (caught) { setError(caught instanceof Error ? caught.message : "The relationship could not be saved."); } finally { setSaving(false); }
  };
  return dialogShell(draft.id ? "Edit relationship" : "Connect entities", <form className="backend-form" onSubmit={(event) => void submit(event)}>
    <label>Relationship name<input autoFocus required value={value.name} placeholder="Project tasks" onChange={(event) => set("name", event.currentTarget.value)} /></label>
    <div className="backend-form-grid"><label>From entity<select required value={value.sourceEntityId} onChange={(event) => set("sourceEntityId", event.currentTarget.value)}><option value="">Choose source</option>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select></label><label>To entity<select required value={value.targetEntityId} onChange={(event) => set("targetEntityId", event.currentTarget.value)}><option value="">Choose target</option>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select></label></div>
    <label>Relationship type<select value={value.type} onChange={(event) => set("type", event.currentTarget.value as RelationshipType)}><option value="one-to-one">One to one</option><option value="one-to-many">One to many</option><option value="many-to-many">Many to many</option></select></label>
    <div className="backend-form-grid"><label>Reference field<input required value={value.fieldName} placeholder="tasks" onChange={(event) => set("fieldName", event.currentTarget.value)} /><small>Added to the source entity as a Relation field.</small></label><label>Inverse field name<input value={value.inverseFieldName} placeholder="project" onChange={(event) => set("inverseFieldName", event.currentTarget.value)} /><small>Optional name used on the target side.</small></label></div>
    <p className="backend-dialog-note">The source and target can be the same entity. Related records are available through the source and inverse field names; many-to-many links use a separate junction store.</p>
    {error && <p className="backend-form-error" role="alert">{error}</p>}
    <div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="backend-button primary" disabled={saving}>{saving ? "Saving…" : draft.id ? "Save relationship" : "Create relationship"}</button></div>
  </form>, onClose);
}

function recordInitialValues(entity: BackendEntity, record?: BackendRecord): Record<string, unknown> {
  return Object.fromEntries(entity.fields.map((field) => {
    let raw: unknown = record?.data[field.name];
    if (field.type === "Relation" && field.relationshipType === "many-to-many" && field.relationshipId) raw = record?.relations?.[field.name]?.map((related) => related.id) ?? [];
    if (raw === undefined && field.defaultValue !== undefined) raw = field.defaultValue;
    if (field.type === "Boolean") return [field.name, raw === true];
    if (field.relationMany && Array.isArray(raw)) return [field.name, raw.map((id) => typeof id === "string" ? id : String(id))];
    if (field.type === "Attachment") return [field.name, Array.isArray(raw) ? raw : []];
    if (field.type === "File/Image") return [field.name, raw === undefined || raw === null ? "" : raw];
    if (field.type === "Location") {
      const location = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
      return [field.name, { latitude: location.latitude === undefined ? "" : String(location.latitude), longitude: location.longitude === undefined ? "" : String(location.longitude), address: typeof location.address === "string" ? location.address : "" } satisfies LocationDraft];
    }
    if (raw instanceof Date) return [field.name, raw.toISOString().slice(0, 10)];
    if (field.type === "Object" || field.type === "Array") return [field.name, raw === undefined ? (field.type === "Array" ? "[]" : "{}") : valueToText(raw)];
    return [field.name, raw === undefined || raw === null ? "" : String(raw)];
  }));
}

function RecordDialog({
  appId, entity, record, entities, valueHelps, endUsers, token, onClose, onSaved,
}: { appId: string; entity: BackendEntity; record?: BackendRecord | undefined; entities: BackendEntity[]; valueHelps: AppValueHelpDefinition[]; endUsers: EndUserAccountDefinition[]; token: string; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, unknown>>(() => recordInitialValues(entity, record));
  const [ownerEndUserId, setOwnerEndUserId] = useState<string>(record?.ownerEndUserId ?? "");
  const [relationOptions, setRelationOptions] = useState<Record<string, BackendRecord[]>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const relationFields = entity.fields.filter((field) => field.type === "Relation" && field.relationEntityId);
    void Promise.all(relationFields.map(async (field) => {
      const relatedEntity = entities.find((item) => item.id === field.relationEntityId);
      if (!relatedEntity) return [field.name, []] as const;
      const result = await apiRequest<RecordsResponse>(`/api/apps/${appId}/entities/${relatedEntity.id}/records?page=1&pageSize=100`, {}, token);
      return [field.name, result.records] as const;
    })).then((pairs) => { if (active) setRelationOptions(Object.fromEntries(pairs)); }).catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Related records could not be loaded."); });
    return () => { active = false; };
  }, [appId, entities, entity, token]);
  const setValue = (fieldName: string, value: unknown): void => setValues((current) => ({ ...current, [fieldName]: value }));
  const uploadFieldImage = async (field: EntityFieldDefinition, file: File): Promise<void> => {
    const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
    if (!supportedTypes.has(file.type)) { setError("Choose a JPEG, PNG, WebP, GIF, or AVIF image."); return; }
    if (file.size > 5 * 1024 * 1024) { setError("Images must be 5 MB or smaller."); return; }
    setUploadingField(field.name); setError("");
    try {
      const result = await apiRequest<{ asset: { id: string; url: string; contentType: string; size: number } }>(`/api/apps/${appId}/assets`, { method: "POST", headers: { "Content-Type": file.type }, body: file }, token);
      setValue(field.name, { ...result.asset, name: file.name } satisfies EntityAttachmentValue);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The image could not be uploaded."); }
    finally { setUploadingField(null); }
  };
  const uploadFieldAttachments = async (field: EntityFieldDefinition, files: File[]): Promise<void> => {
    if (files.length !== 1) { setError("Choose one image for this attachment field."); return; }
    const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
    const unsupported = files.find((file) => !supportedTypes.has(file.type));
    if (unsupported) { setError("Choose JPEG, PNG, WebP, GIF, or AVIF images."); return; }
    const tooLarge = files.find((file) => file.size > 5 * 1024 * 1024);
    if (tooLarge) { setError(`${tooLarge.name} is larger than 5 MB.`); return; }
    setUploadingField(field.name); setError("");
    try {
      const uploaded: EntityAttachmentValue[] = [];
      for (const file of files) {
        const result = await apiRequest<{ asset: { id: string; url: string; contentType: string; size: number } }>(`/api/apps/${appId}/assets`, { method: "POST", headers: { "Content-Type": file.type }, body: file }, token);
        uploaded.push({ id: result.asset.id, url: result.asset.url, contentType: result.asset.contentType, size: result.asset.size, name: file.name });
      }
      setValue(field.name, uploaded);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The image attachments could not be uploaded."); }
    finally { setUploadingField(null); }
  };
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const data: Record<string, unknown> = {};
      for (const field of entity.fields) {
        if (field.autoNumber) continue;
        const value = values[field.name];
        if (field.type === "Boolean") { if (value !== undefined) data[field.name] = value === true; continue; }
        if (field.type === "Attachment") {
          const attachments = Array.isArray(value) ? value : [];
          if (field.required && attachments.length === 0) throw new Error(`${field.label} needs at least one image.`);
          data[field.name] = attachments;
          continue;
        }
        if (field.type === "Location") {
          const location = typeof value === "object" && value !== null && !Array.isArray(value) ? value as LocationDraft : { latitude: "", longitude: "", address: "" };
          const hasLatitude = location.latitude.trim() !== "";
          const hasLongitude = location.longitude.trim() !== "";
          const hasAnyLocationValue = hasLatitude || hasLongitude || location.address.trim() !== "";
          if (!hasAnyLocationValue) { if (field.required) throw new Error(`${field.label} needs a latitude and longitude.`); continue; }
          if (!hasLatitude || !hasLongitude) throw new Error(`${field.label} needs both a latitude and longitude.`);
          const latitude = Number(location.latitude); const longitude = Number(location.longitude);
          if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) throw new Error(`${field.label} latitude must be between -90 and 90.`);
          if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) throw new Error(`${field.label} longitude must be between -180 and 180.`);
          data[field.name] = { latitude, longitude, ...(location.address.trim() ? { address: location.address.trim() } : {}) } satisfies EntityLocationValue;
          continue;
        }
        if (value === "" || value === undefined || Array.isArray(value) && value.length === 0) { data[field.name] = field.relationMany ? [] : ""; continue; }
        if (field.type === "Number") data[field.name] = Number(value);
        else if (field.type === "Object" || field.type === "Array") data[field.name] = JSON.parse(String(value)) as unknown;
        else if (field.type === "Relation" && field.relationMany) data[field.name] = Array.isArray(value) ? value : [value];
        else data[field.name] = value;
      }
      const path = `/api/apps/${appId}/entities/${entity.id}/records${record ? `/${record.id}` : ""}`;
      await apiRequest<{ record: BackendRecord }>(path, {
        method: record ? "PUT" : "POST",
        body: JSON.stringify({ data, ownerEndUserId: ownerEndUserId || null }),
      }, token);
      onSaved();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The record could not be saved."); }
    finally { setSaving(false); }
  };
  return dialogShell(record ? `Edit ${entity.name} record` : `Add ${entity.name} record`, <form className="backend-form backend-record-form" onSubmit={(event) => void submit(event)}>
    {entity.fields.length === 0 && <p className="backend-dialog-note">This entity has no fields yet. Add fields first, or create an empty record.</p>}
    {entity.fields.map((field) => {
      const value = values[field.name];
      const label = <span className="backend-record-field-label">{field.label}{field.required && <i>*</i>}</span>;
      if (field.autoNumber) return <label className="backend-auto-number-record" key={field.id}>{label}<input type="text" value={String(value ?? "")} placeholder={`Generated from ${field.autoNumber.startAt}`} readOnly /><small>{record ? "This value is generated and cannot be changed." : `Starts at ${field.autoNumber.startAt}; generated when the record is created.`}</small></label>;
      if (field.type === "Boolean") return <label className="backend-check-field" key={field.id}><input type="checkbox" checked={value === true} onChange={(event) => setValue(field.name, event.currentTarget.checked)} /><span>{field.label}{field.required && <i>*</i>}</span></label>;
      if (field.type === "Object" || field.type === "Array") return <label key={field.id}>{label}<textarea required={field.required} rows={4} value={String(value ?? "")} placeholder={field.type === "Array" ? "[]" : "{}"} onChange={(event) => setValue(field.name, event.currentTarget.value)} /></label>;
      if (field.type === "Location") {
        const location = typeof value === "object" && value !== null && !Array.isArray(value) ? value as LocationDraft : { latitude: "", longitude: "", address: "" };
        const updateLocation = (key: keyof LocationDraft, next: string): void => setValue(field.name, { ...location, [key]: next });
        return <fieldset className="backend-location-field" key={field.id}><legend>{label}</legend><div className="backend-form-grid"><label>Latitude<input type="number" step="any" min="-90" max="90" required={field.required} value={location.latitude} placeholder="37.7749" onChange={(event) => updateLocation("latitude", event.currentTarget.value)} /></label><label>Longitude<input type="number" step="any" min="-180" max="180" required={field.required} value={location.longitude} placeholder="-122.4194" onChange={(event) => updateLocation("longitude", event.currentTarget.value)} /></label></div><label>Address or label<input type="text" maxLength={240} value={location.address} placeholder="Office address (optional)" onChange={(event) => updateLocation("address", event.currentTarget.value)} /></label><small>Click the location icon in a bound Map Card to open these coordinates in Google Maps.</small></fieldset>;
      }
      if (field.type === "Attachment") {
        const attachments = Array.isArray(value) ? value as EntityAttachmentValue[] : [];
        const attachment = attachments[0];
        return <div className="backend-file-field" key={field.id}><span className="backend-record-field-label">{label}</span><label className="backend-file-upload">{uploadingField === field.name ? "Uploading image…" : attachment ? "Replace image" : "＋ Add image"}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={uploadingField !== null} onChange={(event: ChangeEvent<HTMLInputElement>) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadFieldAttachments(field, [file]); }} /></label><small>One image · JPEG, PNG, WebP, GIF, or AVIF · maximum 5 MB</small>{attachment && <div className="backend-attachment-item"><img src={attachment.url} alt="" /><span><strong>{attachment.name}</strong><small>{(attachment.size / 1024).toFixed(0)} KB</small></span><button type="button" className="backend-button secondary" onClick={() => setValue(field.name, [])}>Remove</button></div>}</div>;
      }
      if (field.type === "Relation") {
        const options = relationOptions[field.name] ?? [];
        const vh = field.valueHelpId ? valueHelps.find((item) => item.id === field.valueHelpId && item.type === "vhQuery") : undefined;
        const isMany = field.relationMany === true;
        const selected = isMany ? (Array.isArray(value) ? value : []) : String(value ?? "");
        const optionLabel = (item: BackendRecord): string => {
          if (vh?.displayField) {
            const primary = item.data[vh.displayField];
            const secondary = vh.secondaryField ? item.data[vh.secondaryField] : undefined;
            const primaryText = primary !== undefined && primary !== null && String(primary).trim() ? String(primary).trim() : "";
            const secondaryText = secondary !== undefined && secondary !== null && String(secondary).trim() ? String(secondary).trim() : "";
            if (primaryText && secondaryText) return `${primaryText} (${secondaryText})`;
            if (primaryText) return primaryText;
          }
          return String(item.data.name ?? item.data.title ?? item.data.label ?? item.id);
        };
        return <label key={field.id}>{label}<select required={field.required} multiple={isMany} value={selected} onChange={(event) => setValue(field.name, isMany ? Array.from(event.currentTarget.selectedOptions, (option) => option.value) : event.currentTarget.value)}><option value="" disabled={isMany}>{vh ? `Select via ${vh.name}` : "Choose related records"}</option>{options.map((item) => <option key={item.id} value={item.id}>{optionLabel(item)}</option>)}</select>{vh?.displayField && <small>VH Query displays <code>{vh.displayField}</code> while saving relation reference.</small>}{options.length === 0 && <small>No related records exist yet.</small>}</label>;
      }
      if (field.type === "File/Image") {
        const uploadedImage = typeof value === "object" && value !== null && !Array.isArray(value) ? value as EntityAttachmentValue : undefined;
        const imageUrl = uploadedImage?.url ?? (typeof value === "string" ? value : "");
        return <div className="backend-file-field" key={field.id}><label>{label}<input type="text" required={field.required} value={imageUrl} placeholder="Image URL or /api/assets/..." onChange={(event) => setValue(field.name, event.currentTarget.value)} /></label><label className="backend-file-upload">{uploadingField === field.name ? "Uploading image…" : "Upload an image"}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={uploadingField !== null} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadFieldImage(field, file); }} /></label><small>One image · JPEG, PNG, WebP, GIF, or AVIF · maximum 5 MB</small>{imageUrl && <img className="backend-file-preview" src={imageUrl} alt={`Preview of ${field.label}`} />}</div>;
      }
      const vhConfig = field.valueHelpId ? valueHelps.find((item) => item.id === field.valueHelpId && item.type === "vhConfig") : undefined;
      if (vhConfig) {
        const current = String(value ?? "");
        return (
          <label key={field.id}>
            {label}
            <select required={field.required} value={current} onChange={(event) => setValue(field.name, event.currentTarget.value)}>
              <option value="">Select {field.label}</option>
              {vhConfig.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label ? `${option.label} (${option.value})` : option.value}
                </option>
              ))}
            </select>
            <small>VH Config: {vhConfig.name}</small>
          </label>
        );
      }
      const inputType = field.type === "Number" ? "number" : field.type === "Email" ? "email" : field.type === "Date" ? "date" : "text";
      const current = field.type === "Date" ? String(value ?? "").slice(0, 10) : String(value ?? "");
      return <label key={field.id}>{label}<input type={inputType} required={field.required} value={current} min={field.type === "Number" ? field.validation?.min : undefined} max={field.type === "Number" ? field.validation?.max : undefined} minLength={field.type === "String" || field.type === "Email" ? field.validation?.minLength : undefined} maxLength={field.type === "String" || field.type === "Email" ? field.validation?.maxLength : undefined} onChange={(event) => setValue(field.name, event.currentTarget.value)} /></label>;
    })}
    {endUsers.length > 0 && (
      <label className="backend-owner-assign">
        <span>Assigned app user (optional)</span>
        <select value={ownerEndUserId} onChange={(event) => setOwnerEndUserId(event.currentTarget.value)}>
          <option value="">None (or matched automatically by Email field)</option>
          {endUsers.map((account) => (
            <option key={account.id} value={account.id}>{account.name} ({account.email})</option>
          ))}
        </select>
        <small>Used when a role has &ldquo;User&apos;s own records only&rdquo; enabled.</small>
      </label>
    )}
    {error && <p className="backend-form-error" role="alert">{error}</p>}
    <div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="backend-button primary" disabled={saving}>{saving ? "Saving…" : record ? "Save changes" : "Create record"}</button></div>
  </form>, onClose);
}

function fieldDraftFromField(field: EntityFieldDefinition): FieldDraft {
  const draft = blankField();
  return {
    ...draft, id: field.id, name: field.name, label: field.label, type: field.type,
    required: field.required, unique: field.unique, primaryKey: field.primaryKey === true, defaultText: valueToText(field.defaultValue),
    description: field.description ?? "", min: field.validation?.min === undefined ? "" : String(field.validation.min),
    max: field.validation?.max === undefined ? "" : String(field.validation.max),
    minLength: field.validation?.minLength === undefined ? "" : String(field.validation.minLength),
    maxLength: field.validation?.maxLength === undefined ? "" : String(field.validation.maxLength),
    relationEntityId: field.relationEntityId ?? "", relationMany: field.relationMany === true,
    valueHelpId: field.valueHelpId ?? "",
    autoNumber: field.autoNumber ? { prefix: field.autoNumber.prefix, suffix: field.autoNumber.suffix, startAt: String(field.autoNumber.startAt) } : null,
  };
}

function fieldDraftToBody(draft: FieldDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: draft.name.trim(), label: draft.label.trim(), type: draft.type,
    required: draft.primaryKey || Boolean(draft.autoNumber) || draft.required, unique: draft.primaryKey || Boolean(draft.autoNumber) || draft.unique, primaryKey: draft.primaryKey,
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
  };
  if (draft.type === "Relation") {
    body.relationEntityId = draft.relationEntityId;
    body.relationMany = draft.relationMany;
  }
  if (!draft.autoNumber && draft.valueHelpId) body.valueHelpId = draft.valueHelpId;
  if (draft.autoNumber) body.autoNumber = { prefix: draft.autoNumber.prefix, suffix: draft.autoNumber.suffix, startAt: Number(draft.autoNumber.startAt) };
  if (!draft.autoNumber && draft.defaultText.trim()) {
    if (draft.type === "Number") body.defaultValue = Number(draft.defaultText);
    else if (draft.type === "Boolean") body.defaultValue = draft.defaultText.trim().toLowerCase() === "true";
    else if (["Object", "Array", "Attachment", "Location"].includes(draft.type)) body.defaultValue = JSON.parse(draft.defaultText) as unknown;
    else body.defaultValue = draft.defaultText;
  }
  const validation: Record<string, number> = {};
  if (!draft.autoNumber && draft.type === "Number") {
    if (draft.min !== "") validation.min = Number(draft.min);
    if (draft.max !== "") validation.max = Number(draft.max);
  }
  if (!draft.autoNumber && (draft.type === "String" || draft.type === "Email")) {
    if (draft.minLength !== "") validation.minLength = Number(draft.minLength);
    if (draft.maxLength !== "") validation.maxLength = Number(draft.maxLength);
  }
  if (Object.keys(validation).length) body.validation = validation;
  return body;
}

function fieldValueLabel(field: EntityFieldDefinition, value: unknown, record: BackendRecord, valueHelpById?: Map<string, AppValueHelpDefinition>): string {
  const vh = field.valueHelpId ? valueHelpById?.get(field.valueHelpId) : undefined;
  if (field.type === "Boolean") return value === true ? "Yes" : value === false ? "No" : "—";
  if (field.type === "File/Image") {
    if (typeof value === "string") return value || "—";
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const image = value as Record<string, unknown>;
      if (typeof image.url === "string") return typeof image.name === "string" ? image.name : image.url;
    }
  }
  if (field.type === "Attachment" && Array.isArray(value)) return `${value.length} image${value.length === 1 ? "" : "s"}`;
  if (field.type === "Relation") {
    const labels = record.relations?.[field.name]?.map((related) => {
      if (vh?.type === "vhQuery" && vh.displayField) {
        const displayVal = related.data[vh.displayField];
        if (displayVal !== undefined && displayVal !== null && String(displayVal).trim()) return String(displayVal);
      }
      return String(related.data.name ?? related.data.title ?? related.data.label ?? related.id);
    });
    if (labels?.length) return labels.join(", ");
  }
  if (vh?.type === "vhConfig" && value !== undefined && value !== null && value !== "") {
    const match = vh.options.find((opt) => opt.value === String(value));
    if (match?.label) return match.label;
  }
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function RelationshipGraph({ entities, relationships }: { entities: BackendEntity[]; relationships: EntityRelationship[] }) {
  const columns = Math.min(3, Math.max(1, entities.length));
  const rows = Math.max(1, Math.ceil(entities.length / 3));
  const height = Math.max(250, rows * 158 + 30);
  const position = (entityId: string) => {
    const index = entities.findIndex((entity) => entity.id === entityId);
    if (index < 0) return { x: 0, y: 0 };
    return { x: 16 + (index % 3) * 292, y: 18 + Math.floor(index / 3) * 158 };
  };
  return <div className="backend-graph" style={{ height }}>
    <svg className="backend-graph-edges" viewBox={`0 0 ${columns * 292} ${height}`} preserveAspectRatio="none" aria-hidden="true"><defs><marker id="backend-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" /></marker></defs>{relationships.map((relationship) => {
      const from = position(relationship.sourceEntityId); const to = position(relationship.targetEntityId);
      if (relationship.sourceEntityId === relationship.targetEntityId) {
        const x = from.x + 212; const y = from.y + 14;
        return <g key={relationship.id}><path d={`M ${x} ${y} C ${x + 80} ${y - 38}, ${x + 80} ${y + 90}, ${x} ${y + 76}`} markerEnd="url(#backend-arrow)" /><text x={x + 28} y={y + 30}>{relationship.name}</text></g>;
      }
      const x1 = from.x + 244; const y1 = from.y + 50; const x2 = to.x; const y2 = to.y + 50;
      const midpoint = (x1 + x2) / 2;
      return <g key={relationship.id}><path d={`M ${x1} ${y1} C ${midpoint} ${y1}, ${midpoint} ${y2}, ${x2} ${y2}`} markerEnd="url(#backend-arrow)" /><text x={midpoint} y={(y1 + y2) / 2 - 7}>{relationship.name}</text></g>;
    })}</svg>
    {entities.map((entity, index) => { const point = position(entity.id); return <article className="backend-graph-node" key={entity.id} style={{ left: point.x, top: point.y }}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{entity.name}</strong><small>{entity.fields.length} fields · {entity.recordCount} records</small></div></article>; })}
    {entities.length === 0 && <div className="backend-graph-empty">Create at least one entity to start mapping relationships.</div>}
  </div>;
}

class BackendTabErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { errorMessage: string | null }> {
  override state: { errorMessage: string | null } = { errorMessage: null };

  static getDerivedStateFromError(error: Error): { errorMessage: string } {
    return { errorMessage: error.message || "An unexpected error occurred while rendering this section." };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("BackendStudio section error:", error, info);
  }

  override componentDidUpdate(prevProps: { resetKey: string }): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.errorMessage !== null) {
      this.setState({ errorMessage: null });
    }
  }

  override render(): ReactNode {
    if (this.state.errorMessage !== null) {
      return (
        <div className="backend-alert" role="alert">
          <span>This section encountered an error: {this.state.errorMessage}</span>
          <button type="button" onClick={() => this.setState({ errorMessage: null })}>Retry</button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function BackendStudio({ app }: { app: StudioApp }) {
  const { token } = useAuth();
  const { appearance } = useStudioAppearance();
  const [tab, setTab] = useState<BackendTab>("entities");
  const [entities, setEntities] = useState<BackendEntity[]>([]);
  const [relationships, setRelationships] = useState<EntityRelationship[]>([]);
  const [valueHelps, setValueHelps] = useState<AppValueHelpDefinition[]>([]);
  const [endUsers, setEndUsers] = useState<EndUserAccountDefinition[]>([]);
  const [selectedEntityId, setSelectedEntityId] = useState("");
  const [entitySearch, setEntitySearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [entityDialog, setEntityDialog] = useState<EntityDialog | null>(null);
  const [entityNameDraft, setEntityNameDraft] = useState("");
  const [primaryKeyNameDraft, setPrimaryKeyNameDraft] = useState("id");
  const [primaryKeyTypeDraft, setPrimaryKeyTypeDraft] = useState<EntityPrimaryKeyType>("String");
  const [entitySaving, setEntitySaving] = useState(false);
  const [deletingEntity, setDeletingEntity] = useState<BackendEntity | null>(null);
  const [fieldDialog, setFieldDialog] = useState<FieldDraft | null>(null);
  const [relationshipDialog, setRelationshipDialog] = useState<RelationshipDraft | null>(null);
  const [deletingRelationship, setDeletingRelationship] = useState<EntityRelationship | null>(null);
  const [recordDialog, setRecordDialog] = useState<BackendRecord | "new" | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<BackendRecord | null>(null);
  const [records, setRecords] = useState<RecordsResponse>({ records: [], page: 1, pageSize: 20, total: 0, totalPages: 1 });
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [recordSearch, setRecordSearch] = useState("");
  const [filterField, setFilterField] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const selectedEntity = entities.find((entity) => entity.id === selectedEntityId) ?? entities[0];
  const primaryKeyField = selectedEntity?.fields.find((field) => field.primaryKey === true);
  const valueHelpById = useMemo(() => new Map(valueHelps.map((vh) => [vh.id, vh])), [valueHelps]);
  const refreshMetadata = useCallback(async (): Promise<void> => {
    if (!token) return;
    const [entityResult, relationshipResult, valueHelpResult, endUserResult] = await Promise.all([
      apiRequest<{ entities: BackendEntity[] }>(`/api/apps/${app.id}/entities`, {}, token),
      apiRequest<{ relationships: EntityRelationship[] }>(`/api/apps/${app.id}/relationships`, {}, token),
      apiRequest<{ valueHelps: AppValueHelpDefinition[] }>(`/api/apps/${app.id}/value-helps`, {}, token).catch(() => ({ valueHelps: [] })),
      apiRequest<{ accounts: EndUserAccountDefinition[] }>(`/api/apps/${app.id}/end-users`, {}, token).catch(() => ({ accounts: [] })),
    ]);
    setEntities(entityResult.entities);
    setRelationships(relationshipResult.relationships);
    setValueHelps(valueHelpResult.valueHelps);
    setEndUsers(endUserResult.accounts);
    setSelectedEntityId((current) => entityResult.entities.some((entity) => entity.id === current) ? current : entityResult.entities[0]?.id ?? "");
  }, [app.id, token]);

  useEffect(() => {
    applyDocumentSeo({
      title: `Backend ${app.name} — Kritix Studio`,
      description: DEFAULT_SEO_DESCRIPTION,
      robots: "noindex, nofollow",
      canonicalPath: `/backend/${encodeURIComponent(app.id)}`,
    });
  }, [app.id, app.name]);

  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    void refreshMetadata().catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Backend metadata could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshMetadata]);

  const refreshRecords = useCallback(async (pageOverride = records.page): Promise<void> => {
    if (!token || !selectedEntity) { setRecords({ records: [], page: 1, pageSize: 20, total: 0, totalPages: 1 }); return; }
    setRecordsLoading(true);
    const query = new URLSearchParams({ page: String(pageOverride), pageSize: String(records.pageSize), sortOrder, includeRelations: "true" });
    if (recordSearch.trim()) query.set("search", recordSearch.trim());
    if (filterField && filterValue.trim()) { query.set("filterField", filterField); query.set("filterValue", filterValue.trim()); }
    if (sortBy) query.set("sortBy", sortBy);
    try {
      const result = await apiRequest<RecordsResponse>(`/api/apps/${app.id}/entities/${selectedEntity.id}/records?${query}`, {}, token);
      setRecords(result);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Records could not be loaded."); }
    finally { setRecordsLoading(false); }
  }, [app.id, filterField, filterValue, recordSearch, records.page, records.pageSize, selectedEntity, sortBy, sortOrder, token]);

  useEffect(() => {
    if (tab !== "records") return;
    const timer = window.setTimeout(() => { void refreshRecords(); }, 180);
    return () => window.clearTimeout(timer);
  }, [tab, refreshRecords]);

  const showNotice = (message: string): void => { setNotice(message); window.setTimeout(() => setNotice(""), 3_500); };
  const openCreateEntity = (): void => {
    setEntityNameDraft(""); setPrimaryKeyNameDraft("id"); setPrimaryKeyTypeDraft("String"); setEntityDialog({ kind: "create" });
  };

  const saveEntityName = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!token || !entityDialog) return;
    setEntitySaving(true); setError("");
    try {
      const name = entityNameDraft.trim();
      if (entityDialog.kind === "create") {
        const result = await apiRequest<{ entity: BackendEntity }>(`/api/apps/${app.id}/entities`, { method: "POST", body: JSON.stringify({ name, primaryKey: { name: primaryKeyNameDraft.trim(), type: primaryKeyTypeDraft } }) }, token);
        await refreshMetadata(); setSelectedEntityId(result.entity.id); showNotice(`${name} entity created.`);
      } else {
        await apiRequest<{ entity: BackendEntity }>(`/api/apps/${app.id}/entities/${entityDialog.entity.id}`, { method: "PATCH", body: JSON.stringify({ name }) }, token);
        await refreshMetadata(); showNotice("Entity renamed.");
      }
      setEntityDialog(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The entity could not be saved."); }
    finally { setEntitySaving(false); }
  };

  const deleteEntity = async (): Promise<void> => {
    if (!token || !deletingEntity) return;
    try {
      await apiRequest<void>(`/api/apps/${app.id}/entities/${deletingEntity.id}`, { method: "DELETE" }, token);
      setDeletingEntity(null); await refreshMetadata(); showNotice("Entity and its records deleted.");
    } catch (caught) { setDeletingEntity(null); setError(caught instanceof Error ? caught.message : "The entity could not be deleted."); }
  };

  const saveField = async (draft: FieldDraft): Promise<void> => {
    if (!token || !selectedEntity) throw new Error("Choose an entity first.");
    const body = fieldDraftToBody(draft);
    await apiRequest(`/api/apps/${app.id}/entities/${selectedEntity.id}/fields${draft.id ? `/${draft.id}` : ""}`, { method: draft.id ? "PUT" : "POST", body: JSON.stringify(body) }, token);
    setFieldDialog(null); await refreshMetadata(); showNotice(draft.id ? "Field updated." : "Field added.");
  };

  const deleteField = async (field: EntityFieldDefinition): Promise<void> => {
    if (!token || !selectedEntity || !window.confirm(`Delete the “${field.label}” field and remove its values from existing ${selectedEntity.name} records?`)) return;
    try {
      await apiRequest<void>(`/api/apps/${app.id}/entities/${selectedEntity.id}/fields/${field.id}`, { method: "DELETE" }, token);
      await refreshMetadata(); showNotice("Field deleted.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The field could not be deleted."); }
  };

  const saveRelationship = async (draft: RelationshipDraft): Promise<void> => {
    if (!token) throw new Error("Sign in again to save this relationship.");
    const body = { name: draft.name.trim(), sourceEntityId: draft.sourceEntityId, targetEntityId: draft.targetEntityId, type: draft.type, fieldName: draft.fieldName.trim(), ...(draft.inverseFieldName.trim() ? { inverseFieldName: draft.inverseFieldName.trim() } : {}) };
    await apiRequest(`/api/apps/${app.id}/relationships${draft.id ? `/${draft.id}` : ""}`, { method: draft.id ? "PUT" : "POST", body: JSON.stringify(body) }, token);
    setRelationshipDialog(null); await refreshMetadata(); showNotice(draft.id ? "Relationship updated." : "Relationship created.");
  };

  const deleteRelationship = async (): Promise<void> => {
    if (!token || !deletingRelationship) return;
    try {
      await apiRequest<void>(`/api/apps/${app.id}/relationships/${deletingRelationship.id}`, { method: "DELETE" }, token);
      setDeletingRelationship(null); await refreshMetadata(); showNotice("Relationship removed.");
    } catch (caught) { setDeletingRelationship(null); setError(caught instanceof Error ? caught.message : "The relationship could not be removed."); }
  };

  const saveRecord = async (): Promise<void> => {
    const savedFromCreate = recordDialog === "new";
    const targetPage = savedFromCreate ? 1 : records.page;
    setRecordDialog(null); setRecords((current) => ({ ...current, page: 1 }));
    if (selectedEntity && savedFromCreate) setEntities((current) => current.map((entity) => entity.id === selectedEntity.id ? { ...entity, recordCount: entity.recordCount + 1 } : entity));
    await refreshMetadata(); await refreshRecords(targetPage); showNotice(savedFromCreate ? "Record created." : "Record updated.");
  };

  const deleteRecord = async (): Promise<void> => {
    if (!token || !selectedEntity || !deletingRecord) return;
    try {
      await apiRequest<void>(`/api/apps/${app.id}/entities/${selectedEntity.id}/records/${deletingRecord.id}`, { method: "DELETE" }, token);
      const targetPage = Math.min(records.page, Math.max(1, Math.ceil((records.total - 1) / records.pageSize)));
      setDeletingRecord(null); setRecords((current) => ({ ...current, page: targetPage })); await refreshMetadata(); await refreshRecords(targetPage); showNotice("Record deleted.");
    } catch (caught) { setDeletingRecord(null); setError(caught instanceof Error ? caught.message : "The record could not be deleted."); }
  };

  const filteredEntities = useMemo(() => entities.filter((entity) => entity.name.toLowerCase().includes(entitySearch.trim().toLowerCase())), [entities, entitySearch]);
  const totalRecordsCount = useMemo(() => entities.reduce((sum, entity) => sum + entity.recordCount, 0), [entities]);
  const tabs: Array<{ id: BackendTab; label: string; glyph: string; badge?: number }> = [
    { id: "entities", label: "Entities", glyph: "▦", badge: entities.length },
    { id: "relationships", label: "Relationships", glyph: "⌁", badge: relationships.length },
    { id: "valueHelps", label: "Value helps", glyph: "❖", badge: valueHelps.length },
    { id: "records", label: "Data records", glyph: "▤", badge: totalRecordsCount },
    { id: "access", label: "Roles & access", glyph: "♙", badge: endUsers.length },
    { id: "workflows", label: "Workflows", glyph: "⟳" },
    { id: "files", label: "Files", glyph: "▧" },
    { id: "history", label: "Versions", glyph: "↺" },
  ];

  return <main className="backend-studio" data-studio-theme={appearance}>
    <AppModeSwitchbar appId={app.id} active="backend" />
    <header className="backend-header">
      <a className="studio-brand" href="/"><span className="studio-mark">K</span><span>Kritix<span className="brand-muted"> Studio</span></span></a>
      <span className="backend-header-divider" />
      <div className="backend-app-title"><strong>{app.name}</strong><small>Backend workspace</small></div>
      <div className="backend-header-actions">
        {app.isPublished && <a className="backend-button secondary" href={`/live/${encodeURIComponent(app.slug)}`} target="_blank" rel="noopener noreferrer">↗ Open live app</a>}
        <AppearanceToggle />
      </div>
    </header>
    <div className="backend-shell">
      <div className="backend-intro">
        <div>
          <p className="backend-eyebrow"><span aria-hidden="true">✦</span> APP DATA MODEL &amp; ACCESS</p>
          <h1>Backend</h1>
          <p>Define entities, configure role &amp; row-level permissions, manage records, and automate in-app notifications.</p>
        </div>
        <div className="backend-stats-strip" aria-label="Backend overview">
          <div className="backend-stat-chip"><strong>{entities.length}</strong><span>Entities</span></div>
          <div className="backend-stat-chip"><strong>{totalRecordsCount}</strong><span>Records</span></div>
          <div className="backend-stat-chip"><strong>{endUsers.length}</strong><span>App users</span></div>
          <span className={`backend-app-pill${app.isPublished ? " is-live" : ""}`}>{app.isPublished ? "● Live" : "Draft"} · {app.slug}</span>
        </div>
      </div>
      <nav className="backend-tabs" aria-label="Backend sections">{tabs.map((item) => <button type="button" key={item.id} className={tab === item.id ? "is-active" : ""} aria-current={tab === item.id ? "page" : undefined} onClick={() => setTab(item.id)}><span>{item.glyph}</span>{item.label}{item.badge !== undefined && <i>{item.badge}</i>}</button>)}</nav>
      {error && <div className="backend-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")}>Dismiss</button></div>}
      {notice && <div className="backend-notice" role="status">✓ {notice}</div>}
      {loading ? <div className="backend-loading"><span className="workspace-spinner" /><p>Loading backend metadata…</p></div> : <BackendTabErrorBoundary resetKey={`${app.id}:${tab}`}>{tab === "history" ? <AppVersionHistory app={app} token={token} /> : tab === "files" ? <AppFileStorage appId={app.id} token={token} /> : tab === "access" ? <AccessStudio appId={app.id} appSlug={app.slug} isPublished={app.isPublished} pages={app.pages?.length ? app.pages : defaultAppPages(app.ast)} token={token ?? ""} /> : tab === "workflows" ? <WorkflowStudio appId={app.id} token={token ?? ""} /> : tab === "valueHelps" ? <ValueHelpStudio appId={app.id} token={token ?? ""} entities={entities} valueHelps={valueHelps} onChanged={refreshMetadata} /> : tab === "entities" ? <section className="backend-content">
        <aside className="backend-entity-sidebar"><div className="backend-panel-heading"><div><small>DATA MODEL</small><h2>Entities <span>{entities.length}</span></h2></div><button type="button" className="backend-icon-button" onClick={openCreateEntity} aria-label="Create entity" title="Create entity">＋</button></div><label className="backend-search"><span>⌕</span><input value={entitySearch} onChange={(event) => setEntitySearch(event.currentTarget.value)} placeholder="Search entities" aria-label="Search entities" /></label><div className="backend-entity-list">{filteredEntities.map((entity) => <button type="button" key={entity.id} className={`backend-entity-item${selectedEntity?.id === entity.id ? " is-active" : ""}`} onClick={() => setSelectedEntityId(entity.id)}><span className="backend-entity-glyph">▦</span><span><strong>{entity.name}</strong><small>{entity.fields.length} fields · {entity.recordCount} records</small></span><b>›</b></button>)}{filteredEntities.length === 0 && <p className="backend-empty-small">{entities.length ? "No matching entities." : "Create your first entity to define app data."}</p>}</div><button type="button" className="backend-create-entity" onClick={openCreateEntity}>＋ Create entity</button></aside>
        <section className="backend-main-panel">
          {selectedEntity ? <>
            <div className="backend-main-heading"><div><p className="backend-eyebrow">ENTITY DETAILS</p><h2>{selectedEntity.name}</h2><p>{selectedEntity.slug} · {selectedEntity.recordCount} records</p></div><div className="backend-heading-actions"><button type="button" className="backend-button secondary" onClick={() => setTab("records")}>View records →</button><button type="button" className="backend-button secondary" onClick={() => { setEntityNameDraft(selectedEntity.name); setEntityDialog({ kind: "rename", entity: selectedEntity }); }}>Rename</button><button type="button" className="backend-button danger" onClick={() => setDeletingEntity(selectedEntity)}>Delete</button></div></div>
            <div className="backend-section-heading"><div><h3>Fields</h3><p>Shape and validation rules for records in this entity.</p></div><button type="button" className="backend-button primary" onClick={() => setFieldDialog(blankField())}>＋ Add field</button></div>
            <div className="backend-table-scroll"><table className="backend-table"><thead><tr><th>Field</th><th>Type</th><th>Rules</th><th>Default</th><th aria-label="Actions" /></tr></thead><tbody>
              {!selectedEntity.fields.some((field) => field.primaryKey) && <tr className="backend-system-field"><td><strong>Record ID</strong><small>Internal MongoDB identifier</small></td><td><span className="backend-type-pill">ObjectId</span></td><td>Required · Unique</td><td>Generated automatically</td><td><span className="backend-locked">System</span></td></tr>}
              {selectedEntity.fields.map((field) => <tr key={field.id}><td><strong>{field.label}{field.primaryKey && <span className="backend-primary-key-chip">Primary key</span>}</strong><small>{field.name}{field.description ? ` · ${field.description}` : ""}</small></td><td><span className="backend-type-pill">{field.type === "Attachment" ? "File/Image" : field.type}</span></td><td>{fieldDescription(field, valueHelpById)}</td><td className="backend-default-value">{field.defaultValue === undefined ? "—" : valueToText(field.defaultValue)}</td><td><div className="backend-row-actions"><button type="button" onClick={() => setFieldDialog(fieldDraftFromField(field))} aria-label={`Edit ${field.label}`}>Edit</button><button type="button" className="is-danger" onClick={() => void deleteField(field)} aria-label={`Delete ${field.label}`}>Delete</button></div></td></tr>)}
            </tbody></table></div>
            {selectedEntity.fields.length === 0 && <div className="backend-empty-state"><span>✦</span><h3>Define your first field</h3><p>Add fields such as names, dates, statuses, and relationships. Every record also has an internal ID.</p><button type="button" className="backend-button primary" onClick={() => setFieldDialog(blankField())}>＋ Add a field</button></div>}
          </> : <div className="backend-empty-state"><span>▦</span><h3>No entity selected</h3><p>Create an entity to start defining your app’s data.</p><button type="button" className="backend-button primary" onClick={openCreateEntity}>＋ Create entity</button></div>}
        </section>
      </section> : tab === "relationships" ? <section className="backend-section-panel"><div className="backend-section-heading"><div><p className="backend-eyebrow">ENTITY CONNECTIONS</p><h2>Relationship designer</h2><p>Connect records across entities or within the same entity. Many-to-many links use a separate junction store.</p></div><button type="button" className="backend-button primary" disabled={entities.length === 0} onClick={() => setRelationshipDialog({ ...blankRelationship(), sourceEntityId: entities[0]?.id ?? "", targetEntityId: entities[1]?.id ?? entities[0]?.id ?? "" })}>＋ Add relationship</button></div><RelationshipGraph entities={entities} relationships={relationships} />{relationships.length > 0 ? <div className="backend-relationship-list">{relationships.map((relationship) => <article className="backend-relationship-card" key={relationship.id}><span className="backend-relationship-glyph">⌁</span><div><strong>{relationship.name}</strong><p>{entities.find((entity) => entity.id === relationship.sourceEntityId)?.name ?? "Unknown entity"}.<code>{relationship.fieldName}</code> <span>→</span> {entities.find((entity) => entity.id === relationship.targetEntityId)?.name ?? "Unknown entity"}{relationship.inverseFieldName && <small> · inverse <code>{relationship.inverseFieldName}</code></small>}</p></div><span className="backend-type-pill">{relationship.type}</span><div className="backend-row-actions"><button type="button" onClick={() => setRelationshipDialog({ id: relationship.id, name: relationship.name, sourceEntityId: relationship.sourceEntityId, targetEntityId: relationship.targetEntityId, type: relationship.type, fieldName: relationship.fieldName, inverseFieldName: relationship.inverseFieldName ?? "" })}>Edit</button><button type="button" className="is-danger" onClick={() => setDeletingRelationship(relationship)}>Delete</button></div></article>)}</div> : <div className="backend-empty-state compact"><span>⌁</span><h3>No relationships yet</h3><p>Connect records across entities or within the same entity to make related records available to your app.</p>{entities.length === 0 && <small>Create an entity first.</small>}</div>}</section> : <section className="backend-section-panel"><div className="backend-section-heading"><div><p className="backend-eyebrow">APP DATA</p><h2>Data records</h2><p>Browse, filter, sort, and edit records using each entity’s fields.</p></div><button type="button" className="backend-button primary" disabled={!selectedEntity} onClick={() => setRecordDialog("new")}>＋ Add record</button></div><div className="backend-record-toolbar"><label>Entity<select value={selectedEntity?.id ?? ""} onChange={(event) => { setSelectedEntityId(event.currentTarget.value); setRecords((current) => ({ ...current, page: 1 })); }}><option value="">Choose an entity</option>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select></label><label className="backend-record-search">Search<input value={recordSearch} onChange={(event) => { setRecordSearch(event.currentTarget.value); setRecords((current) => ({ ...current, page: 1 })); }} placeholder="Search text and email fields" /></label><label>Filter by<select value={filterField} onChange={(event) => { setFilterField(event.currentTarget.value); setRecords((current) => ({ ...current, page: 1 })); }}><option value="">No filter</option>{selectedEntity?.fields.map((field) => <option key={field.id} value={field.name}>{field.label}</option>)}</select></label><label>Value<input value={filterValue} onChange={(event) => { setFilterValue(event.currentTarget.value); setRecords((current) => ({ ...current, page: 1 })); }} placeholder="Filter value" disabled={!filterField} /></label><label>Sort by<select value={sortBy} onChange={(event) => setSortBy(event.currentTarget.value)}><option value="">Created date</option>{selectedEntity?.fields.map((field) => <option key={field.id} value={field.name}>{field.label}</option>)}</select></label><button type="button" className="backend-sort-order" onClick={() => setSortOrder((current) => current === "asc" ? "desc" : "asc")} title={`Current order: ${sortOrder}`}>{sortOrder === "asc" ? "↑ Asc" : "↓ Desc"}</button></div>
        {selectedEntity ? <><div className="backend-table-scroll backend-record-table-scroll"><table className="backend-table backend-record-table"><thead><tr><th>{primaryKeyField?.label ?? "Record ID"}</th>{selectedEntity.fields.filter((field) => field.id !== primaryKeyField?.id).map((field) => <th key={field.id}>{field.label}</th>)}<th>Updated</th><th aria-label="Actions" /></tr></thead><tbody>{records.records.map((record) => <tr key={record.id}><td><code title={primaryKeyField ? String(record.data[primaryKeyField.name] ?? "") : record.id}>{primaryKeyField ? fieldValueLabel(primaryKeyField, record.data[primaryKeyField.name], record, valueHelpById) : `${record.id.slice(0, 8)}…`}</code></td>{selectedEntity.fields.filter((field) => field.id !== primaryKeyField?.id).map((field) => <td key={field.id} title={fieldValueLabel(field, record.data[field.name], record, valueHelpById)}>{fieldValueLabel(field, record.data[field.name], record, valueHelpById)}</td>)}<td>{new Date(record.updatedAt).toLocaleDateString()}</td><td><div className="backend-row-actions"><button type="button" onClick={() => setRecordDialog(record)}>Edit</button><button type="button" className="is-danger" onClick={() => setDeletingRecord(record)}>Delete</button></div></td></tr>)}</tbody></table>{recordsLoading && <div className="backend-table-loading"><span className="workspace-spinner" /> Loading records…</div>}{!recordsLoading && records.records.length === 0 && <div className="backend-record-empty"><span>▤</span><strong>{recordSearch || filterField ? "No records match those filters" : "No records yet"}</strong><small>Create a record or adjust your filters.</small></div>}</div><div className="backend-pagination"><span>{records.total} total {records.total === 1 ? "record" : "records"}</span><div><button type="button" className="backend-button secondary" disabled={records.page <= 1 || recordsLoading} onClick={() => setRecords((current) => ({ ...current, page: current.page - 1 }))}>← Previous</button><span>Page {records.page} of {records.totalPages}</span><button type="button" className="backend-button secondary" disabled={records.page >= records.totalPages || recordsLoading} onClick={() => setRecords((current) => ({ ...current, page: current.page + 1 }))}>Next →</button></div></div></> : <div className="backend-empty-state"><span>▦</span><h3>Create an entity to manage records</h3><p>Records are generated from entity field definitions.</p><button type="button" className="backend-button primary" onClick={() => { setTab("entities"); openCreateEntity(); }}>＋ Create entity</button></div>}</section>}</BackendTabErrorBoundary>}
    </div>

    {entityDialog && dialogShell(entityDialog.kind === "create" ? "Create entity" : "Rename entity", <form className="backend-form" onSubmit={(event) => void saveEntityName(event)}>
      <label>Entity name<input autoFocus required maxLength={80} value={entityNameDraft} onChange={(event) => setEntityNameDraft(event.currentTarget.value)} placeholder="e.g. Customer" /></label>
      {entityDialog.kind === "create" ? <fieldset className="backend-primary-key-setup"><legend>Primary key</legend><div className="backend-form-grid"><label>Property name<input required pattern="[A-Za-z][A-Za-z0-9_]{0,63}" value={primaryKeyNameDraft} onChange={(event) => setPrimaryKeyNameDraft(event.currentTarget.value)} placeholder="id" /><small>This is created as the first entity field.</small></label><label>Property type<select value={primaryKeyTypeDraft} onChange={(event) => setPrimaryKeyTypeDraft(event.currentTarget.value as EntityPrimaryKeyType)}>{entityPrimaryKeyTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></label></div><p className="backend-dialog-note">The key field is required and unique. You can rename it or change its type later, and any scalar property can be promoted to the primary key.</p></fieldset> : <p className="backend-dialog-note">Record identifiers remain stable when you rename the entity.</p>}
      {entitySaving && <small>Saving entity…</small>}
      <div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={() => setEntityDialog(null)} disabled={entitySaving}>Cancel</button><button type="submit" className="backend-button primary" disabled={entitySaving || !entityNameDraft.trim() || entityDialog.kind === "create" && !primaryKeyNameDraft.trim()}>{entitySaving ? "Saving…" : entityDialog.kind === "create" ? "Create entity" : "Save name"}</button></div>
    </form>, () => setEntityDialog(null))}
    {fieldDialog && <FieldDialog draft={fieldDialog} entities={entities} valueHelps={valueHelps} hasPrimaryKey={selectedEntity?.fields.some((field) => field.primaryKey === true && field.id !== fieldDialog.id) ?? false} onClose={() => setFieldDialog(null)} onSave={saveField} />}
    {relationshipDialog && <RelationshipDialog draft={relationshipDialog} entities={entities} onClose={() => setRelationshipDialog(null)} onSave={saveRelationship} />}
    {recordDialog && selectedEntity && token && <RecordDialog appId={app.id} entity={selectedEntity} record={recordDialog === "new" ? undefined : recordDialog} entities={entities} valueHelps={valueHelps} endUsers={endUsers} token={token} onClose={() => setRecordDialog(null)} onSaved={() => void saveRecord()} />}
    {deletingEntity && dialogShell("Delete entity?", <><p>Delete <strong>{deletingEntity.name}</strong>, its fields, all {deletingEntity.recordCount} records, and relationships to it? This cannot be undone.</p><div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={() => setDeletingEntity(null)}>Cancel</button><button type="button" className="backend-button danger" onClick={() => void deleteEntity()}>Delete entity and data</button></div></>, () => setDeletingEntity(null), true)}
    {deletingRelationship && dialogShell("Delete relationship?", <><p>Remove the <strong>{deletingRelationship.name}</strong> relationship and its saved links?</p><div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={() => setDeletingRelationship(null)}>Cancel</button><button type="button" className="backend-button danger" onClick={() => void deleteRelationship()}>Delete relationship</button></div></>, () => setDeletingRelationship(null), true)}
    {deletingRecord && dialogShell("Delete record?", <><p>Delete record <code>{deletingRecord.id}</code> from {selectedEntity?.name}? This cannot be undone.</p><div className="backend-dialog-actions"><button type="button" className="backend-button secondary" onClick={() => setDeletingRecord(null)}>Cancel</button><button type="button" className="backend-button danger" onClick={() => void deleteRecord()}>Delete record</button></div></>, () => setDeletingRecord(null), true)}
    <footer className="backend-footer"><span>KRITIX BACKEND</span><span>{entities.length} entities · {relationships.length} relationships · {valueHelps.length} value helps</span></footer>
  </main>;
}
