import { createContext, createElement, Fragment, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDroppable } from "@dnd-kit/core";
import { motion, useReducedMotion, type MotionProps, type Variants } from "framer-motion";
import type { AppAst, ComponentNode, EntityAttachmentValue, JsonObject, JsonValue } from "@kritix/shared";
import { canContainChildren } from "../studio/astOperations.js";
import { parseRuntimeEntityFieldInfo, useRuntimeBinding, type RuntimeBindingState, type RuntimeEntityFieldInfo, type RuntimeRecordEntry } from "./useRuntimeBinding.js";
import { closeImageLightboxOnBackdropClick, openImageLightboxFromClick } from "./imageLightboxInteraction.js";
import { extractImageInitials, recordDisplayLabel } from "./imageFallback.js";
import { RuntimeDataProvider, useRuntimeDataRefresh, useRuntimeDataToken, useRuntimeNotifications } from "./RuntimeDataContext.js";
import { bindComponentValue, componentRegistry } from "./componentRegistry.js";
import { collectFormValues, submitRuntimeAction } from "./runtimeAction.js";

export interface ASTRendererProps {
  ast: AppAst;
  appSlug?: string | undefined;
  runtimeToken?: string | null | undefined;
  className?: string | undefined;
  editable?: boolean;
  selectedNodeId?: string | null | undefined;
  editingNodeId?: string | null | undefined;
  onSelectNode?: ((nodeId: string) => void) | undefined;
  onClearSelection?: (() => void) | undefined;
  onStartEditing?: ((nodeId: string) => void) | undefined;
  onCancelEditing?: (() => void) | undefined;
  onCommitText?: ((nodeId: string, value: string) => void) | undefined;
}

interface NodeRenderProps {
  node: ComponentNode;
  appSlug?: string | undefined;
  dataContext?: JsonObject | undefined;
  staggered?: boolean;
  editable?: boolean;
  selectedNodeId?: string | null | undefined;
  editingNodeId?: string | null | undefined;
  onSelectNode?: ((nodeId: string) => void) | undefined;
  onStartEditing?: ((nodeId: string) => void) | undefined;
  onCancelEditing?: (() => void) | undefined;
  onCommitText?: ((nodeId: string, value: string) => void) | undefined;
}

const styleKeys = new Set<keyof CSSProperties>([
  "backgroundColor",
  "color",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "textAlign",
  "textDecoration",
  "letterSpacing",
  "whiteSpace",
  "wordBreak",
  "margin",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "padding",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "width",
  "minWidth",
  "maxWidth",
  "height",
  "minHeight",
  "maxHeight",
  "display",
  "flexDirection",
  "flexWrap",
  "alignItems",
  "alignSelf",
  "justifyContent",
  "justifySelf",
  "gap",
  "rowGap",
  "columnGap",
  "gridTemplateColumns",
  "gridTemplateRows",
  "gridColumn",
  "gridRow",
  "borderRadius",
  "borderWidth",
  "borderColor",
  "borderStyle",
  "boxShadow",
  "opacity",
  "objectFit",
  "overflow",
  "aspectRatio",
]);

const safeInputTypes = new Set(["text", "email", "number", "tel", "url", "password", "search", "date", "datetime-local", "time", "month", "week", "checkbox", "radio"]);
const safeButtonTypes = new Set(["button", "submit", "reset"]);
const headingTags = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(object: JsonObject, key: string, fallback = ""): string {
  const value = object[key];
  return typeof value === "string" ? value : fallback;
}

function getNumber(object: JsonObject, key: string, fallback: number): number {
  const value = object[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function getBoolean(object: JsonObject, key: string, fallback = false): boolean {
  const value = object[key];
  return typeof value === "boolean" ? value : fallback;
}

function textValue(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function displayValue(value: JsonValue | undefined, preferredKeys: string[] = ["label", "title", "name", "full_name", "team_name", "ability_name", "text", "value"]): string {
  if (isJsonObject(value)) {
    for (const key of preferredKeys) {
      const candidate = value[key];
      if (candidate !== undefined && candidate !== null && typeof candidate !== "object") return textValue(candidate);
    }
    const fallbackKey = Object.keys(value).find((key) => {
      if (key === "recordId" || key.endsWith("_id")) return false;
      const candidate = value[key];
      return typeof candidate === "string" && candidate.trim().length > 0 && !candidate.startsWith("/api/");
    });
    if (fallbackKey) return textValue(value[fallbackKey]);
  }
  return textValue(value);
}

function tableHeaderLabel(header: string): string {
  return header
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

const RuntimeFormFieldsContext = createContext<ReadonlyMap<string, RuntimeEntityFieldInfo> | null>(null);

function tableCellValue(value: JsonValue | undefined, preferredKeys?: string[]): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    return value
      .map((item) => isJsonObject(item) ? displayValue(item, preferredKeys) : textValue(item))
      .filter(Boolean)
      .join(", ");
  }
  return isJsonObject(value) ? displayValue(value, preferredKeys) : textValue(value);
}

function tableCellImage(value: JsonValue | undefined): { src: string; alt: string } | undefined {
  if (typeof value === "string") {
    const href = safeHref(value);
    const isImage = value.startsWith("/api/assets/") || /\.(?:avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(value);
    return href && isImage ? { src: href, alt: "Image attachment" } : undefined;
  }
  if (!isJsonObject(value) || typeof value.url !== "string") return undefined;
  const href = safeHref(value.url);
  if (!href) return undefined;
  const name = typeof value.name === "string" ? value.name : "Image attachment";
  const isImage = typeof value.contentType === "string" && value.contentType.startsWith("image/")
    || /\.(?:avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(name);
  return isImage ? { src: href, alt: name } : undefined;
}

function tableCellContent(value: JsonValue | undefined, field?: RuntimeEntityFieldInfo, recordData?: JsonObject): ReactNode {
  const fallbackInitials = extractImageInitials("", recordData);
  const fallbackLabel = recordDisplayLabel("", recordData);
  if (Array.isArray(value)) {
    const images = value.map(tableCellImage).filter((image): image is { src: string; alt: string } => Boolean(image));
    if (images.length > 0) return <span className="ast-table-images">{images.map((image, index) => <ImageView key={`${image.src}-${index}`} src={image.src} alt={image.alt} fallbackInitials={extractImageInitials(image.alt, recordData)} style={{}} editable={false} imageClassName="ast-table-image" isolateInteractions />)}</span>;
  }
  const image = tableCellImage(value);
  if (image) return <ImageView src={image.src} alt={image.alt} fallbackInitials={extractImageInitials(image.alt, recordData)} style={{}} editable={false} imageClassName="ast-table-image" isolateInteractions />;
  if (field?.type === "File/Image") {
    return (
      <span
        className="ast-table-image-fallback"
        role="img"
        aria-label={fallbackLabel ? `${fallbackLabel} image placeholder` : "Image placeholder"}
        title={fallbackLabel || undefined}
      >
        <span>{fallbackInitials}</span>
      </span>
    );
  }
  if (field?.valueHelp?.type === "vhConfig" && (typeof value === "string" || typeof value === "number")) {
    const match = field.valueHelp.options.find((opt) => opt.value === String(value));
    if (match) return match.label;
  }
  const preferredKeys = field?.valueHelp?.type === "vhQuery" && field.valueHelp.displayField
    ? [field.valueHelp.displayField, ...(field.valueHelp.secondaryField ? [field.valueHelp.secondaryField] : []), "label", "title", "name", "full_name", "team_name", "ability_name", "text", "value"]
    : undefined;
  return tableCellValue(value, preferredKeys);
}

function runtimeRecordFieldValue(value: JsonValue | undefined, field?: RuntimeEntityFieldInfo, recordData?: JsonObject): ReactNode {
  if (field?.type === "File/Image") return tableCellContent(value, field, recordData);
  if (isJsonObject(value) && typeof value.latitude === "number" && typeof value.longitude === "number") {
    const query = `${value.latitude},${value.longitude}`;
    const address = typeof value.address === "string" && value.address.trim() ? value.address : query;
    return <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`} target="_blank" rel="noopener noreferrer">{address}</a>;
  }
  if (isJsonObject(value) && typeof value.url === "string") return tableCellContent(value, field, recordData);
  if (Array.isArray(value)) {
    const attachmentContent = tableCellContent(value, field, recordData);
    return attachmentContent || (value.length ? tableCellValue(value) : "—");
  }
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (isJsonObject(value)) return <pre className="runtime-record-json">{JSON.stringify(value, null, 2)}</pre>;
  return tableCellContent(value, field, recordData);
}

function runtimeFieldRelationIds(value: JsonValue | undefined): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      if (isJsonObject(item) && typeof item.recordId === "string") return item.recordId;
      return "";
    })
    .filter(Boolean)
    .join(", ");
}

function runtimeFieldImageUrl(value: JsonValue | undefined): string {
  if (typeof value === "string") return value;
  if (isJsonObject(value) && typeof value.url === "string") return value.url;
  return "";
}

function RuntimeBoundTable({
  id,
  nodeId,
  title,
  style,
  records,
  fields,
  primaryKeyField,
  visibleFields,
  canCreate,
  canUpdate,
  canDelete,
  ownRecordsOnly,
  appSlug,
  entityName,
}: {
  id?: string | undefined;
  nodeId: string;
  title: string;
  style: CSSProperties;
  records: RuntimeRecordEntry[];
  fields: RuntimeEntityFieldInfo[];
  primaryKeyField: string | null;
  visibleFields?: string[] | undefined;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  ownRecordsOnly: boolean;
  appSlug: string;
  entityName: string;
}) {
  const runtimeToken = useRuntimeDataToken();
  const { refresh } = useRuntimeDataRefresh();
  const { ingestActionNotifications } = useRuntimeNotifications();
  const [selectedRecord, setSelectedRecord] = useState<RuntimeRecordEntry | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RuntimeRecordEntry | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<RuntimeRecordEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploadedImages, setUploadedImages] = useState<Record<string, EntityAttachmentValue>>({});
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState("");
  const readableFields = fields.filter((field) => field.readable);
  const writableFields = fields.filter((field) => field.writable && !field.autoNumber);
  const canEditRecords = canUpdate && writableFields.length > 0;
  const fieldMap = new Map(fields.map((field) => [field.name, field]));
  const columns = (visibleFields ?? readableFields.map((field) => field.name))
    .filter((name, index, all) => all.indexOf(name) === index && fieldMap.get(name)?.readable);
  const pkVisible = Boolean(primaryKeyField && columns.includes(primaryKeyField));
  const showActionsColumn = !pkVisible;
  const detailFields = readableFields.length > 0
    ? readableFields
    : Object.keys(records[0]?.data ?? {}).filter((key) => key !== "recordId").map((name) => ({ name, label: tableHeaderLabel(name) } as RuntimeEntityFieldInfo));

  const openCreate = (): void => {
    setError("");
    setUploadError("");
    setUploadedImages({});
    setNotice("");
    setEditingRecord(null);
    setShowCreate(true);
  };

  const openEdit = (record: RuntimeRecordEntry): void => {
    setError("");
    setUploadError("");
    setUploadedImages({});
    setNotice("");
    setShowCreate(false);
    setSelectedRecord(null);
    setEditingRecord(record);
  };

  const uploadImageForField = async (field: RuntimeEntityFieldInfo, file: File): Promise<void> => {
    const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
    if (!supportedTypes.has(file.type)) {
      setUploadError("Choose a JPEG, PNG, WebP, GIF, or AVIF image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("Images must be 5 MB or smaller.");
      return;
    }
    setUploadingField(field.name);
    setUploadError("");
    const headers = new Headers({ "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) });
    if (runtimeToken) headers.set("Authorization", `Bearer ${runtimeToken}`);
    try {
      const response = await fetch(`/api/runtime/${encodeURIComponent(appSlug)}/entities/${encodeURIComponent(entityName)}/assets/${encodeURIComponent(field.name)}`, { method: "POST", headers, body: file });
      const payload: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        const message = isObject(payload) && isObject(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : `The image upload returned HTTP ${response.status}.`;
        throw new Error(message);
      }
      if (!isObject(payload) || !isObject(payload.data) || !isObject(payload.data.asset)) throw new Error("The image service returned an invalid response.");
      const asset = payload.data.asset;
      if (typeof asset.id !== "string" || typeof asset.name !== "string" || typeof asset.url !== "string" || typeof asset.contentType !== "string" || typeof asset.size !== "number") throw new Error("The image service returned an invalid image reference.");
      const uploadedImage: EntityAttachmentValue = { id: asset.id, name: asset.name, url: asset.url, contentType: asset.contentType, size: asset.size };
      setUploadedImages((current) => ({ ...current, [field.name]: uploadedImage }));
    } catch (uploadFailure) {
      setUploadError(uploadFailure instanceof Error ? uploadFailure.message : "The image could not be uploaded.");
    } finally {
      setUploadingField(null);
    }
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>, targetRecord: RuntimeRecordEntry | null): Promise<void> => {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const data: JsonObject = {};
    try {
      for (const field of writableFields) {
        const uploadedImage = uploadedImages[field.name];
        const existingValue = targetRecord?.data[field.name];
        if (field.type === "File/Image") {
          const imageUrl = String(formData.get(field.name) ?? "").trim();
          if (uploadedImage) data[field.name] = uploadedImage;
          else if (imageUrl) {
            if (isJsonObject(existingValue) && existingValue.url === imageUrl) data[field.name] = existingValue;
            else data[field.name] = imageUrl;
          } else if (targetRecord) {
            data[field.name] = "";
          }
          continue;
        }
        if (field.type === "Attachment") {
          if (uploadedImage) {
            data[field.name] = [uploadedImage];
          } else {
            const rawText = String(formData.get(field.name) ?? "").trim();
            if (rawText) {
              let parsed: unknown;
              try { parsed = JSON.parse(rawText) as unknown; }
              catch { throw new Error(`${field.label} must contain valid JSON attachments.`); }
              data[field.name] = parsed as JsonValue;
            } else if (targetRecord) {
              data[field.name] = [];
            }
          }
          continue;
        }
        if (field.type === "Location") {
          const address = String(formData.get(`${field.name}.__address`) ?? "").trim();
          const latitudeText = String(formData.get(`${field.name}.__latitude`) ?? "").trim();
          const longitudeText = String(formData.get(`${field.name}.__longitude`) ?? "").trim();
          if (!address && !latitudeText && !longitudeText) continue;
          const latitude = Number(latitudeText);
          const longitude = Number(longitudeText);
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new Error(`${field.label} needs both latitude and longitude.`);
          data[field.name] = { latitude, longitude, ...(address ? { address } : {}) };
          continue;
        }
        if (field.type === "Boolean") {
          data[field.name] = formData.get(field.name) === "on";
          continue;
        }
        const value = String(formData.get(field.name) ?? "").trim();
        if (field.type === "Number") {
          if (!value) continue;
          const number = Number(value);
          if (!Number.isFinite(number)) throw new Error(`${field.label} must be a number.`);
          data[field.name] = number;
        } else if (field.type === "Object" || field.type === "Array") {
          if (!value) continue;
          let parsed: unknown;
          try { parsed = JSON.parse(value) as unknown; }
          catch { throw new Error(`${field.label} must contain valid JSON.`); }
          if (field.type === "Object" && (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))) throw new Error(`${field.label} must be a JSON object.`);
          if (field.type === "Array" && !Array.isArray(parsed)) throw new Error(`${field.label} must be a JSON array.`);
          data[field.name] = parsed as JsonValue;
        } else if (field.type === "Relation") {
          const allValues = formData.getAll(field.name).map((item) => String(item).trim()).filter(Boolean);
          const ids = allValues.flatMap((entry) => entry.split(",").map((item) => item.trim()).filter(Boolean));
          if (ids.length === 0) {
            if (targetRecord) data[field.name] = field.relationMany ? [] : "";
            continue;
          }
          data[field.name] = field.relationMany ? ids : ids[0] ?? "";
        } else {
          if (!value && !targetRecord && !field.required) continue;
          data[field.name] = value;
        }
      }
      setSaving(true);
      const isEdit = Boolean(targetRecord);
      const result = await submitRuntimeAction(
        appSlug,
        { entityName, action: isEdit ? "update" : "create", ...(targetRecord ? { recordId: targetRecord.id } : {}) },
        data,
        runtimeToken,
      );
      setShowCreate(false);
      setEditingRecord(null);
      setNotice(isEdit ? "Record updated." : "Record saved to the backend.");
      ingestActionNotifications(result.notifications, {
        title: isEdit ? `${entityName} updated` : `${entityName} created`,
        message: isEdit ? `Your changes to ${entityName} were saved.` : `A new ${entityName} record was created.`,
        kind: "success",
      });
      refresh();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "The record could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteRecord = async (): Promise<void> => {
    if (!deletingRecord || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await submitRuntimeAction(
        appSlug,
        { entityName, action: "delete", recordId: deletingRecord.id },
        {},
        runtimeToken,
      );
      setDeletingRecord(null);
      setSelectedRecord(null);
      setNotice("Record deleted.");
      ingestActionNotifications(result.notifications, {
        title: `${entityName} deleted`,
        message: `Record removed from ${entityName}.`,
        kind: "warning",
      });
      refresh();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "The record could not be deleted.");
    } finally {
      setSaving(false);
    }
  };

  const renderEditableField = (field: RuntimeEntityFieldInfo, record: RuntimeRecordEntry | null): ReactNode => {
    const rawValue = record?.data[field.name];
    const common = { name: field.name, required: field.required, "aria-label": field.label };
    if (field.type === "Boolean") {
      return <label className="runtime-record-checkbox" key={field.id}><input type="checkbox" name={field.name} defaultChecked={rawValue === true} />{field.label}</label>;
    }
    if (field.type === "Location") {
      const loc = isJsonObject(rawValue) ? rawValue : undefined;
      return <fieldset className="runtime-record-location" key={field.id}><legend>{field.label}{field.required ? " *" : ""}</legend><label>Address<input name={`${field.name}.__address`} defaultValue={typeof loc?.address === "string" ? loc.address : ""} placeholder="Street, city" /></label><div><label>Latitude<input name={`${field.name}.__latitude`} type="number" step="any" min={-90} max={90} defaultValue={typeof loc?.latitude === "number" ? String(loc.latitude) : ""} placeholder="e.g. 37.7749" required={field.required} /></label><label>Longitude<input name={`${field.name}.__longitude`} type="number" step="any" min={-180} max={180} defaultValue={typeof loc?.longitude === "number" ? String(loc.longitude) : ""} placeholder="e.g. -122.4194" required={field.required} /></label></div></fieldset>;
    }
    if (field.type === "Attachment") {
      const uploaded = uploadedImages[field.name];
      const defaultJson = uploaded
        ? JSON.stringify([uploaded])
        : Array.isArray(rawValue) ? JSON.stringify(rawValue) : "[]";
      return <div className="runtime-record-field runtime-record-upload-field" key={field.id}>
        <span>{field.label}{field.required ? " *" : ""}</span>
        <textarea {...common} rows={2} key={`${record?.id ?? "new"}-${field.name}-${uploaded?.id ?? "init"}`} defaultValue={defaultJson} placeholder="[]" />
        <label className="runtime-record-upload-btn">
          {uploadingField === field.name ? "Uploading image…" : uploaded ? `Uploaded: ${uploaded.name}` : "＋ Upload image"}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={uploadingField !== null} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadImageForField(field, file); }} />
        </label>
      </div>;
    }
    if (field.type === "File/Image") {
      const uploaded = uploadedImages[field.name];
      const defaultUrl = uploaded?.url ?? runtimeFieldImageUrl(rawValue);
      return <div className="runtime-record-field runtime-record-upload-field" key={field.id}>
        <span>{field.label}{field.required ? " *" : ""}</span>
        <input {...common} type="text" key={`${record?.id ?? "new"}-${field.name}-${uploaded?.id ?? "init"}`} defaultValue={defaultUrl} placeholder="Image URL or /api/assets/..." />
        <label className="runtime-record-upload-btn">
          {uploadingField === field.name ? "Uploading image…" : uploaded ? `Uploaded: ${uploaded.name}` : "＋ Upload image"}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={uploadingField !== null} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadImageForField(field, file); }} />
        </label>
      </div>;
    }
    if (field.type === "Object" || field.type === "Array") {
      const defaultJson = rawValue !== undefined ? JSON.stringify(rawValue, null, 2) : (field.type === "Object" ? "{}" : "[]");
      return <label className="runtime-record-field" key={field.id}><span>{field.label}{field.required ? " *" : ""}</span><textarea {...common} rows={3} defaultValue={defaultJson} placeholder={field.type === "Object" ? "{}" : "[]"} /></label>;
    }
    if (field.type === "Relation") {
      if (field.valueHelp?.type === "vhQuery") {
        const isMany = field.relationMany === true;
        const selectedIds = runtimeFieldRelationIds(rawValue).split(",").map((item) => item.trim()).filter(Boolean);
        return (
          <label className="runtime-record-field" key={field.id}>
            <span>{field.label}{field.required ? " *" : ""}</span>
            <select
              {...common}
              multiple={isMany}
              defaultValue={isMany ? selectedIds : (selectedIds[0] ?? "")}
            >
              {!isMany && <option value="">Choose {field.label}</option>}
              {field.valueHelp.options.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>
        );
      }
      return <label className="runtime-record-field" key={field.id}><span>{field.label}{field.required ? " *" : ""}</span><input {...common} type="text" defaultValue={runtimeFieldRelationIds(rawValue)} placeholder={field.relationMany ? "Record IDs, comma separated" : "Related record ID"} /></label>;
    }
    if (field.valueHelp?.type === "vhConfig") {
      return (
        <label className="runtime-record-field" key={field.id}>
          <span>{field.label}{field.required ? " *" : ""}</span>
          <select {...common} defaultValue={textValue(rawValue)}>
            <option value="">Choose {field.label}</option>
            {field.valueHelp.options.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>
      );
    }
    const inputType = field.type === "Email" ? "email" : field.type === "Number" ? "number" : field.type === "Date" ? "date" : "text";
    const defaultValue = field.type === "Date"
      ? textValue(rawValue).slice(0, 10)
      : textValue(rawValue);
    return <label className="runtime-record-field" key={field.id}><span>{field.label}{field.required ? " *" : ""}</span><input {...common} type={inputType} step={field.type === "Number" ? "any" : undefined} defaultValue={defaultValue} /></label>;
  };

  return <>
    <div id={id} className="ast-table-wrap runtime-bound-table" data-ast-node={nodeId} style={style}>
      {(canCreate || notice || ownRecordsOnly) && (
        <div className="runtime-table-toolbar">
          {ownRecordsOnly && <span className="runtime-scope-badge" title="Filtered by your role to show only your own records">My data only</span>}
          {notice && <span role="status">{notice}</span>}
          {canCreate && <button type="button" onClick={openCreate}>＋ Add record</button>}
        </div>
      )}
      <table className="ast-table"><caption>{title}</caption><thead><tr>{columns.map((name) => <th key={`${nodeId}-head-${name}`} scope="col">{fieldMap.get(name)?.label ?? tableHeaderLabel(name)}</th>)}{showActionsColumn && <th scope="col">Actions</th>}</tr></thead>
        <tbody>{records.map((record) => <tr key={record.id}>{columns.map((name) => {
          const field = fieldMap.get(name);
          const value = record.data[name];
          const isPrimaryKey = name === primaryKeyField;
          return <td key={`${record.id}-${name}`}>{isPrimaryKey
            ? <button type="button" className="runtime-record-link" onClick={() => setSelectedRecord(record)}>{tableCellValue(value) || "View record"}</button>
            : tableCellContent(value, field, record.data)}</td>;
        })}{showActionsColumn && <td className="runtime-table-row-actions">
          <button type="button" className="runtime-record-link" onClick={() => setSelectedRecord(record)}>View</button>
        </td>}</tr>)}
          {records.length === 0 && <tr><td className="runtime-table-empty" colSpan={Math.max(1, columns.length + (showActionsColumn ? 1 : 0))}>No records match this query yet.</td></tr>}
        </tbody>
      </table>
    </div>
    {selectedRecord && <div className="runtime-record-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedRecord(null); }}>
      <section className="runtime-record-dialog" role="dialog" aria-modal="true" aria-label="Record details">
        <button type="button" className="runtime-record-close" aria-label="Close record details" onClick={() => setSelectedRecord(null)}>×</button>
        <p className="runtime-record-kicker">{title || "Record details"}</p><h2>{primaryKeyField ? tableCellValue(selectedRecord.data[primaryKeyField]) || "Record details" : "Record details"}</h2>
        <dl>{detailFields.map((field) => <div key={field.name}><dt>{field.label}</dt><dd>{runtimeRecordFieldValue(selectedRecord.data[field.name], field, selectedRecord.data)}</dd></div>)}</dl>
        <div className="runtime-record-actions">
          {canDelete && <button type="button" className="runtime-record-danger" onClick={() => { setError(""); setDeletingRecord(selectedRecord); }}>Delete</button>}
          {canEditRecords && <button type="button" onClick={() => openEdit(selectedRecord)}>Edit</button>}
          <button type="button" className="runtime-record-primary" onClick={() => setSelectedRecord(null)}>Close</button>
        </div>
      </section>
    </div>}
    {(showCreate || editingRecord) && <div className="runtime-record-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) { setShowCreate(false); setEditingRecord(null); } }}>
      <section className="runtime-record-dialog runtime-record-create-dialog" role="dialog" aria-modal="true" aria-label={editingRecord ? "Edit record" : "Add record"}>
        <button type="button" className="runtime-record-close" aria-label={editingRecord ? "Close edit record" : "Close add record"} onClick={() => { setShowCreate(false); setEditingRecord(null); }} disabled={saving}>×</button>
        <p className="runtime-record-kicker">{title || "Backend data"}</p><h2>{editingRecord ? "Edit record" : "Add record"}</h2>
        <form key={editingRecord ? `edit-${editingRecord.id}` : "create-new"} onSubmit={(event) => void saveRecord(event, editingRecord)}>
          <div className="runtime-record-form-fields">{writableFields.length ? writableFields.map((field) => renderEditableField(field, editingRecord)) : <p>All fields are generated automatically for this entity.</p>}</div>
          {uploadError && <p className="runtime-record-error" role="alert">{uploadError}</p>}
          {error && <p className="runtime-record-error" role="alert">{error}</p>}
          <div className="runtime-record-actions"><button type="button" onClick={() => { setShowCreate(false); setEditingRecord(null); }} disabled={saving}>Cancel</button><button type="submit" className="runtime-record-primary" disabled={saving || uploadingField !== null}>{saving ? "Saving…" : editingRecord ? "Save changes" : "Save record"}</button></div>
        </form>
      </section>
    </div>}
    {deletingRecord && <div className="runtime-record-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setDeletingRecord(null); }}>
      <section className="runtime-record-dialog" role="dialog" aria-modal="true" aria-label="Delete record">
        <button type="button" className="runtime-record-close" aria-label="Close delete confirmation" onClick={() => setDeletingRecord(null)} disabled={saving}>×</button>
        <p className="runtime-record-kicker">{title || "Backend data"}</p>
        <h2>Delete this record?</h2>
        <p className="runtime-record-delete-copy">This permanently removes the record from {entityName}. This action cannot be undone.</p>
        {error && <p className="runtime-record-error" role="alert">{error}</p>}
        <div className="runtime-record-actions">
          <button type="button" onClick={() => setDeletingRecord(null)} disabled={saving}>Cancel</button>
          <button type="button" className="runtime-record-danger" disabled={saving} onClick={() => void confirmDeleteRecord()}>{saving ? "Deleting…" : "Delete record"}</button>
        </div>
      </section>
    </div>}
  </>;
}

interface ChartDatum {
  label: string;
  value: number;
}

function parseChartData(source: JsonValue | undefined): ChartDatum[] {
  const rows: Array<{ label: JsonValue; value: JsonValue }> = [];
  if (Array.isArray(source)) {
    source.slice(0, 12).forEach((item, index) => {
      if (Array.isArray(item)) {
        const label = item[0];
        const value = item[1];
        if (label !== undefined && value !== undefined) rows.push({ label, value });
      } else if (isJsonObject(item)) {
        const label = item.label ?? item.name ?? `Item ${index + 1}`;
        const value = item.value;
        if (value !== undefined) rows.push({ label, value });
      }
    });
  } else if (typeof source === "string") {
    for (const [index, line] of source.split(/\r?\n/).entries()) {
      const row = line.trim();
      if (!row) continue;
      const separator = Math.max(row.lastIndexOf(","), row.lastIndexOf("|"));
      if (separator < 0) continue;
      const label = row.slice(0, separator).trim() || `Item ${index + 1}`;
      const value = Number(row.slice(separator + 1).trim());
      if (Number.isFinite(value)) rows.push({ label, value });
      if (rows.length === 12) break;
    }
  }

  return rows.flatMap(({ label, value }) => {
    const numericValue = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
    return Number.isFinite(numericValue) ? [{ label: textValue(label), value: Math.max(0, numericValue) }] : [];
  });
}

function chartAxisScale(values: number[]): { maximum: number; ticks: number[] } {
  const dataMaximum = Math.max(0, ...values);
  if (dataMaximum === 0) return { maximum: 1, ticks: [0, 1] };

  if (values.every(Number.isInteger) && dataMaximum <= 5) {
    return {
      maximum: dataMaximum,
      ticks: Array.from({ length: dataMaximum + 1 }, (_, index) => index),
    };
  }

  const roughStep = dataMaximum / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalizedStep = roughStep / magnitude;
  const niceStep = (normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 5 ? 5 : 10) * magnitude;
  const maximum = Math.ceil(dataMaximum / niceStep) * niceStep;
  const tickCount = Math.round(maximum / niceStep);

  return {
    maximum,
    ticks: Array.from({ length: tickCount + 1 }, (_, index) => Number((index * niceStep).toPrecision(10))),
  };
}

function formatChartAxisValue(value: number): string {
  return Number(value.toPrecision(6)).toString();
}

function lookupPath(data: JsonObject | undefined, path: string): JsonValue | undefined {
  if (!data) return undefined;
  let current: JsonValue | undefined = data;
  for (const segment of path.split(".")) {
    if (segment === "__proto__" || segment === "prototype" || segment === "constructor") return undefined;
    if (!isJsonObject(current)) return undefined;
    current = Object.hasOwn(current, segment) ? current[segment] : undefined;
  }
  return current;
}

function interpolateText(value: string, data: JsonObject | undefined): string {
  return value.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, path: string) =>
    textValue(lookupPath(data, path)),
  );
}

function resolveJson(value: JsonValue, data: JsonObject | undefined): JsonValue {
  if (typeof value === "string") return interpolateText(value, data);
  if (Array.isArray(value)) return value.map((item) => resolveJson(item, data));
  if (isJsonObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveJson(item, data)]));
  }
  return value;
}

function resolveProps(props: JsonObject | undefined, data: JsonObject | undefined): JsonObject {
  return Object.fromEntries(Object.entries(props ?? {}).map(([key, value]) => [key, resolveJson(value, data)]));
}

function safeStyle(style: ComponentNode["style"]): CSSProperties {
  const result: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(style ?? {})) {
    if (!styleKeys.has(key as keyof CSSProperties)) continue;
    if (typeof value === "string" && (/url\s*\(|expression\s*\(|javascript:|[;{}]/i.test(value) || value.length > 512)) continue;
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    result[key] = value;
  }
  return result as CSSProperties;
}

function componentStyle(node: ComponentNode, props: JsonObject): CSSProperties {
  const defaults: CSSProperties = {};
  if (node.type === "Stack") {
    defaults.display = "flex";
    defaults.flexDirection = getString(props, "direction", "column") === "row" ? "row" : "column";
    defaults.gap = getNumber(props, "gap", 16);
  }
  if (node.type === "Grid") {
    const columns = Math.max(1, Math.min(8, Math.floor(getNumber(props, "columns", 3))));
    const gap = Math.max(0, Math.min(240, getNumber(props, "gap", 18)));
    const columnGap = Math.max(0, Math.min(240, getNumber(props, "columnGap", gap)));
    defaults.display = "grid";
    defaults.gridTemplateColumns = `repeat(auto-fit, minmax(min(100%, calc((100% - ${columnGap * (columns - 1)}px) / ${columns})), 1fr))`;
    defaults.gap = gap;
    if (typeof props.rowGap === "number") defaults.rowGap = Math.max(0, Math.min(240, props.rowGap));
    if (typeof props.columnGap === "number") defaults.columnGap = columnGap;
  }
  if (node.type === "Form") {
    const columns = Math.max(1, Math.min(4, Math.floor(getNumber(props, "columns", 1))));
    const gap = Math.max(0, Math.min(120, getNumber(props, "gap", 16)));
    defaults.display = "grid";
    defaults.gridTemplateColumns = `repeat(auto-fit, minmax(min(100%, calc((100% - ${gap * (columns - 1)}px) / ${columns})), 1fr))`;
    defaults.gap = gap;
  }
  if (node.type === "Spacer") defaults.height = getNumber(props, "size", 24);
  return { ...defaults, ...safeStyle(node.style) };
}

function safeHref(value: string): string | undefined {
  const href = value.trim();
  if (!href || href.startsWith("//") || href.startsWith("\\\\")) return undefined;
  if (href.startsWith("#") || href.startsWith("/") || href.startsWith("./") || href.startsWith("../")) return href;
  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

function resolveImageHref(raw: string): string | undefined {
  let candidate = raw;
  if (candidate.startsWith("{")) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (isObject(parsed) && typeof parsed.url === "string") candidate = parsed.url;
    } catch {
      // Keep literal value if not JSON.
    }
  }
  return safeHref(candidate);
}

function safeId(value: string): string | undefined {
  return /^[A-Za-z][A-Za-z0-9_:-]{0,63}$/.test(value) ? value : undefined;
}

function safeTarget(value: string): string | undefined {
  return ["_blank", "_self", "_parent", "_top"].includes(value) ? value : undefined;
}

function parseTextRows(value: string, separator = "|"): string[][] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => line.split(separator).map((cell) => cell.trim()));
}

function materialSymbolGlyph(value: string): string {
  const normalized = value.trim();
  const explicitCodePoint = /^(?:u\+|&#x)([\da-f]{4,6});?$/i.exec(normalized)?.[1];
  const bareGoogleCodePoint = /^(?:e|f)[\da-f]{3,5}$/i.test(normalized) ? normalized : undefined;
  const codePoint = explicitCodePoint ?? bareGoogleCodePoint;
  if (!codePoint) return normalized;
  const parsed = Number.parseInt(codePoint, 16);
  return parsed <= 0x10ffff ? String.fromCodePoint(parsed) : "";
}

function NavbarView({
  nodeId,
  id,
  ariaLabel,
  brand,
  brandHref,
  links,
  sticky,
  style,
  editable,
  children,
}: {
  nodeId: string;
  id?: string | undefined;
  ariaLabel?: string | undefined;
  brand: string;
  brandHref: string;
  links: Array<{ label: string; href: string }>;
  sticky: boolean;
  style: CSSProperties;
  editable: boolean;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const linksId = `${id ?? nodeId}-navigation`;
  const navStyle = sticky ? { ...style, position: "sticky", top: 0, zIndex: 20 } as CSSProperties : style;
  const closeMenu = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (editable) event.preventDefault();
    setMenuOpen(false);
  };
  const normalizedBrandHref = safeHref(brandHref) ?? "#";
  const currentPath = typeof window === "undefined" ? "" : window.location.pathname.replace(/\/$/, "") || "/";
  return (
    <nav id={id} className={`ast-navbar${sticky ? " is-sticky" : ""}${menuOpen ? " is-menu-open" : ""}`} aria-label={ariaLabel || "Main navigation"} data-ast-node={nodeId} style={navStyle}>
      <a className="ast-navbar-brand" href={normalizedBrandHref} onClick={closeMenu}>{brand}</a>
      <button className="ast-navbar-menu-toggle" type="button" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen} aria-controls={linksId} onClick={() => setMenuOpen((open) => !open)}>
        <span aria-hidden="true" />
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </button>
      <div id={linksId} className={`ast-navbar-links${menuOpen ? " is-open" : ""}`}>
        {links.map((link, index) => {
          const isCurrentPage = link.href.startsWith("/") && link.href.replace(/\/$/, "") === currentPath;
          return <a key={`${nodeId}-link-${index}`} href={link.href} aria-current={isCurrentPage ? "page" : undefined} onClick={closeMenu}>{link.label}</a>;
        })}
      </div>
      {children}
    </nav>
  );
}

function Children({ nodes, appSlug, dataContext, staggered = false, ...editorProps }: {
  nodes: ComponentNode[];
  appSlug?: string | undefined;
  dataContext?: JsonObject | undefined;
  staggered?: boolean;
  editable?: boolean;
  selectedNodeId?: string | null | undefined;
  editingNodeId?: string | null | undefined;
  onSelectNode?: ((nodeId: string) => void) | undefined;
  onStartEditing?: ((nodeId: string) => void) | undefined;
  onCancelEditing?: (() => void) | undefined;
  onCommitText?: ((nodeId: string, value: string) => void) | undefined;
}) {
  return (
    <>
      {nodes.length === 0 && editorProps.editable && <div className="ast-empty-drop-placeholder">Drop components here</div>}
      {nodes.map((node) => <ASTNode key={node.id} node={node} appSlug={appSlug} dataContext={dataContext} staggered={staggered} {...editorProps} />)}
    </>
  );
}

function AccordionView({
  id,
  nodeId,
  title,
  defaultOpen,
  editable,
  style,
  children,
}: {
  id?: string | undefined;
  nodeId: string;
  title: string;
  defaultOpen: boolean;
  editable: boolean;
  style: CSSProperties;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(() => defaultOpen || editable);
  const panelId = `accordion-${nodeId}-panel`;
  return (
    <section id={id} className={`ast-accordion${isOpen ? " is-open" : ""}`} data-ast-node={nodeId} style={style}>
      <button className="ast-accordion-trigger" type="button" aria-expanded={isOpen} aria-controls={panelId} onClick={() => setIsOpen((current) => !current)}>
        <span>{title || "More details"}</span><span className="ast-accordion-indicator" aria-hidden="true">{isOpen ? "−" : "+"}</span>
      </button>
      {isOpen && <div id={panelId} className="ast-accordion-content">{children}</div>}
    </section>
  );
}

function ChartView({
  nodeId,
  id,
  title,
  chartType,
  source,
  style,
}: {
  nodeId: string;
  id?: string | undefined;
  title: string;
  chartType: string;
  source: JsonValue | undefined;
  style: CSSProperties;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotSize, setPlotSize] = useState({ width: 640, height: 300 });
  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const updateSize = (): void => {
      const bounds = plot.getBoundingClientRect();
      const width = Math.max(160, Math.round(bounds.width));
      const height = Math.max(120, Math.round(bounds.height));
      setPlotSize((current) => current.width === width && current.height === height ? current : { width, height });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);
  const data = parseChartData(source);
  const kind = ["line", "area", "donut"].includes(chartType) ? chartType : "bar";
  const colors = ["var(--theme-primary)", "var(--theme-secondary)", "var(--theme-success)", "#e8a84b", "#dc6681", "#8c78e8", "#42a8a0", "#7c91aa"];
  const values = data.map((item) => item.value);
  const axisScale = chartAxisScale(values);
  const chartStyle: CSSProperties = { ...style, display: "grid", gridTemplateRows: title ? "auto minmax(0, 1fr)" : "minmax(0, 1fr)", overflow: "hidden" };

  if (kind === "donut") {
    const total = values.reduce((sum, value) => sum + value, 0);
    const radius = 72;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    return (
      <figure id={id} className={`ast-chart ast-chart-donut${title ? " has-title" : ""}`} role="img" aria-label={`${title || "Data"}, donut chart with ${data.length} values`} data-ast-node={nodeId} style={chartStyle}>
        {title && <figcaption className="ast-chart-title">{title}</figcaption>}
        {data.length === 0 ? <div className="ast-chart-empty">No data matches this chart. Add rows or connect a backend source.</div> : (
          <div className="ast-donut-layout">
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r={radius} fill="none" stroke="var(--theme-border)" strokeWidth="28" />
              {total > 0 && data.map((item, index) => {
                const segment = (item.value / total) * circumference;
                const circle = <circle key={`${nodeId}-segment-${index}`} cx="100" cy="100" r={radius} fill="none" stroke={colors[index % colors.length]} strokeWidth="28" strokeDasharray={`${segment} ${circumference - segment}`} strokeDashoffset={-offset} transform="rotate(-90 100 100)" />;
                offset += segment;
                return circle;
              })}
              <text x="100" y="96" className="ast-donut-total" textAnchor="middle">{textValue(total)}</text>
              <text x="100" y="116" className="ast-donut-caption" textAnchor="middle">total</text>
            </svg>
            <ul className="ast-chart-legend">
              {data.map((item, index) => <li key={`${nodeId}-legend-${index}`}><span style={{ backgroundColor: colors[index % colors.length] }} /><span>{item.label}</span><strong>{item.value}</strong></li>)}
            </ul>
          </div>
        )}
      </figure>
    );
  }

  const plotWidth = plotSize.width;
  const plotHeight = plotSize.height;
  const left = Math.min(48, Math.max(32, plotWidth * 0.09));
  const right = plotWidth - 16;
  const top = 14;
  const bottom = plotHeight - 40;
  const dataWidth = right - left;
  const dataHeight = bottom - top;
  const slotWidth = data.length > 0 ? dataWidth / data.length : dataWidth;
  const points = data.map((item, index) => ({
    x: left + slotWidth * (index + 0.5),
    y: bottom - (item.value / axisScale.maximum) * dataHeight,
  }));
  const linePoints = points.map((point) => `${point.x},${point.y}`).join(" ");
  const areaPath = points.length > 0
    ? `M ${points[0]?.x ?? left} ${bottom} L ${points.map((point) => `${point.x} ${point.y}`).join(" L ")} L ${points.at(-1)?.x ?? right} ${bottom} Z`
    : "";

  return (
    <figure id={id} className={`ast-chart ast-chart-${kind}${title ? " has-title" : ""}`} role="img" aria-label={`${title || "Data"}, ${kind} chart with ${data.length} values`} data-ast-node={nodeId} style={chartStyle}>
      {title && <figcaption className="ast-chart-title">{title}</figcaption>}
      {data.length === 0 ? <div className="ast-chart-empty">No data matches this chart. Add rows or connect a backend source.</div> : (
        <div className="ast-chart-plot" ref={plotRef}>
        <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} aria-hidden="true" preserveAspectRatio="none">
          {axisScale.ticks.slice().reverse().map((value, step) => {
            const y = top + ((axisScale.maximum - value) / axisScale.maximum) * dataHeight;
            return <g key={`${nodeId}-grid-${step}`}><line x1={left} x2={right} y1={y} y2={y} stroke="var(--theme-border)" strokeDasharray="3 5" /><text x={left - 9} y={y + 4} className="ast-chart-axis" textAnchor="end">{formatChartAxisValue(value)}</text></g>;
          })}
          {kind === "bar" && data.map((item, index) => {
            const point = points[index];
            if (!point) return null;
            const width = Math.min(plotWidth * 0.08, slotWidth * 0.62);
            const height = Math.max(0, bottom - point.y);
            return <rect key={`${nodeId}-bar-${index}`} x={point.x - width / 2} y={point.y} width={width} height={height} rx="6" fill="var(--theme-primary)" />;
          })}
          {kind === "area" && <path d={areaPath} fill="var(--theme-primary)" fillOpacity="0.14" />}
          {(kind === "line" || kind === "area") && points.length > 1 && <polyline points={linePoints} fill="none" stroke="var(--theme-primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />}
          {(kind === "line" || kind === "area") && points.map((point, index) => <circle key={`${nodeId}-point-${index}`} cx={point.x} cy={point.y} r="5" fill="var(--theme-surface)" stroke="var(--theme-primary)" strokeWidth="3" />)}
          {data.map((item, index) => {
            const point = points[index];
            if (!point) return null;
            const maxLabelCharacters = Math.max(4, Math.min(24, Math.floor(slotWidth / 7)));
            const label = item.label.length > maxLabelCharacters ? `${item.label.slice(0, maxLabelCharacters - 1)}…` : item.label;
            return <text key={`${nodeId}-label-${index}`} x={point.x} y={plotHeight - 8} className="ast-chart-axis ast-chart-x-label" textAnchor="middle"><title>{item.label}</title>{label}</text>;
          })}
        </svg>
        </div>
      )}
    </figure>
  );
}

function CarouselView({
  id,
  nodeId,
  label,
  props,
  style,
  slides,
  editable,
}: {
  id?: string | undefined;
  nodeId: string;
  label: string;
  props: JsonObject;
  style: CSSProperties;
  slides: ReactNode[];
  editable: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const prefersReducedMotion = useReducedMotion();
  const slideCount = slides.length;
  const activeSlide = slideCount > 0 ? Math.min(activeIndex, slideCount - 1) : 0;
  const showArrows = getBoolean(props, "showArrows", true);
  const showDots = getBoolean(props, "showDots", true);
  const autoPlay = getBoolean(props, "autoPlay") && !editable && !prefersReducedMotion;
  const intervalMs = Math.max(1_000, Math.min(60_000, Math.floor(getNumber(props, "intervalMs", 5_000))));

  useEffect(() => {
    if (!autoPlay || slideCount < 2) return;
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % slideCount);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [autoPlay, intervalMs, slideCount]);

  const moveTo = (index: number): void => {
    if (slideCount < 1) return;
    setActiveIndex((index + slideCount) % slideCount);
  };

  return (
    <div
      id={id}
      className={`ast-carousel${editable ? " is-editable" : ""}`}
      role="region"
      aria-roledescription="carousel"
      aria-label={label || "Image carousel"}
      aria-live={autoPlay ? "off" : "polite"}
      data-ast-node={nodeId}
      style={style}
    >
      <div className="ast-carousel-viewport">
        {slideCount === 0 ? (
          editable
            ? <div className="ast-empty-drop-placeholder">Add slides from the component drawer</div>
            : null
        ) : slides.map((slide, index) => (
          <div
            key={index}
            className="ast-carousel-slide"
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} of ${slideCount}`}
            hidden={index !== activeSlide}
          >
            {slide}
          </div>
        ))}
      </div>
      {slideCount > 1 && showArrows && (
        <div className="ast-carousel-arrows">
          <button type="button" className="ast-carousel-arrow" aria-label="Previous slide" onClick={() => moveTo(activeSlide - 1)}>‹</button>
          <span className="ast-carousel-count">{activeSlide + 1} / {slideCount}</span>
          <button type="button" className="ast-carousel-arrow" aria-label="Next slide" onClick={() => moveTo(activeSlide + 1)}>›</button>
        </div>
      )}
      {slideCount > 1 && showDots && (
        <div className="ast-carousel-dots" role="group" aria-label="Choose a slide">
          {slides.map((_slide, index) => (
            <button
              key={index}
              type="button"
              className={`ast-carousel-dot${index === activeSlide ? " is-active" : ""}`}
              aria-label={`Go to slide ${index + 1}`}
              aria-current={index === activeSlide ? "true" : undefined}
              onClick={() => moveTo(index)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RuntimeMessage({ children, busy = false }: { children: string; busy?: boolean }) {
  return (
    <div className="runtime-binding-message" role="status" aria-live="polite" aria-busy={busy}>
      <span className={busy ? "runtime-spinner" : "runtime-message-icon"} aria-hidden="true">{busy ? "" : "!"}</span>
      <span>{children}</span>
    </div>
  );
}

function BoundForm({
  node,
  appSlug,
  children,
  style,
  props,
  interactive,
  dataContext,
}: {
  node: ComponentNode;
  appSlug?: string | undefined;
  children: ReactNode;
  style: CSSProperties;
  props: JsonObject;
  interactive: boolean;
  dataContext?: JsonObject | undefined;
}) {
  const [status, setStatus] = useState<{ kind: "idle" | "loading" | "success" | "error"; message: string }>({ kind: "idle", message: "" });
  const [fieldMap, setFieldMap] = useState<ReadonlyMap<string, RuntimeEntityFieldInfo> | null>(null);
  const runtimeToken = useRuntimeDataToken();
  const { revision, refresh } = useRuntimeDataRefresh();
  const { ingestActionNotifications } = useRuntimeNotifications();

  useEffect(() => {
    const entityName = node.dataAction?.entityName;
    if (!interactive || !appSlug || !entityName) {
      setFieldMap(null);
      return;
    }
    const controller = new AbortController();
    const headers = new Headers();
    if (runtimeToken) headers.set("Authorization", `Bearer ${runtimeToken}`);
    void fetch(`/api/runtime/${encodeURIComponent(appSlug)}/entities/${encodeURIComponent(entityName)}/fields`, {
      headers,
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return;
        const payload: unknown = await response.json().catch(() => undefined);
        if (!isObject(payload) || !isObject(payload.data) || !Array.isArray(payload.data.fields)) return;
        const parsed = payload.data.fields
          .map(parseRuntimeEntityFieldInfo)
          .filter((field): field is RuntimeEntityFieldInfo => field !== null);
        if (!controller.signal.aborted) {
          setFieldMap(new Map(parsed.map((field) => [field.name, field])));
        }
      })
      .catch(() => {
        // Forms fall back gracefully to standard inputs when metadata isn't available.
      });
    return () => controller.abort();
  }, [appSlug, interactive, node.dataAction?.entityName, revision, runtimeToken]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!interactive || status.kind === "loading") return;
    const form = event.currentTarget;
    const binding = node.dataBinding;
    const action = node.dataAction;
    if (!appSlug || (!action && (!binding?.collectionName || binding.mode !== "collection"))) {
      setStatus({ kind: "error", message: "Connect this form to an entity action or collection." });
      return;
    }
    for (const entry of new FormData(form).values()) {
      if (entry instanceof File && entry.size > 0) {
        setStatus({ kind: "error", message: "File uploads are not supported by this runtime form." });
        return;
      }
    }
    const values = collectFormValues(form);

    setStatus({ kind: "loading", message: "Sending your response…" });
    try {
      const successText = getString(props, "successMessage", "Your response was saved.");
      if (action) {
        const result = await submitRuntimeAction(appSlug, action, values, runtimeToken, dataContext);
        ingestActionNotifications(result.notifications, {
          title: `${action.entityName} ${action.action === "delete" ? "deleted" : action.action === "update" ? "updated" : "created"}`,
          message: successText,
          kind: action.action === "delete" ? "warning" : "success",
        });
      } else {
        const headers = new Headers({ "Content-Type": "application/json" });
        if (runtimeToken) headers.set("Authorization", `Bearer ${runtimeToken}`);
        const response = await fetch(
          `/api/runtime/${encodeURIComponent(appSlug)}/${encodeURIComponent(binding!.collectionName!)}`,
          { method: "POST", headers, body: JSON.stringify({ data: values }) },
        );
        const payload: unknown = await response.json().catch(() => undefined);
        if (!response.ok) {
          const envelope = isObject(payload) ? payload : undefined;
          const errorObject = envelope && isObject(envelope.error) ? envelope.error : undefined;
          const message = errorObject && typeof errorObject.message === "string"
            ? errorObject.message
            : `The data service returned HTTP ${response.status}.`;
          throw new Error(message);
        }
        ingestActionNotifications(undefined, { title: "Saved", message: successText, kind: "success" });
      }
      form.reset();
      refresh();
      setStatus({ kind: "success", message: successText });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "The response could not be saved." });
    }
  };

  return (
    <RuntimeFormFieldsContext.Provider value={fieldMap}>
      <form id={safeId(getString(props, "id"))} className="ast-form" style={style} onSubmit={handleSubmit} aria-busy={status.kind === "loading"}>
        {children}
        {status.kind !== "idle" && <p className={`ast-form-status is-${status.kind}`} role="status" aria-live="polite">{status.message}</p>}
      </form>
    </RuntimeFormFieldsContext.Provider>
  );
}

const childStaggerVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: { opacity: 1, y: 0 },
};

function MotionContent({ node, children, staggered }: { node: ComponentNode; children: ReactNode; staggered: boolean }) {
  const prefersReducedMotion = useReducedMotion();
  const animation = node.animation;
  const entrance = animation?.entrance ?? "none";
  const hover = animation?.hover ?? "none";
  const needsContainer = entrance === "staggerContainer";
  const shouldWrap = !prefersReducedMotion && (entrance !== "none" || hover !== "none" || staggered);
  if (!shouldWrap) return <>{children}</>;

  const duration = (animation?.durationMs ?? 420) / 1_000;
  const delay = (animation?.delayMs ?? 0) / 1_000;
  const motionProps: MotionProps = {};

  if (needsContainer) {
    const variants: Variants = {
      hidden: { opacity: 1 },
      visible: {
        opacity: 1,
        transition: {
          delayChildren: delay,
          staggerChildren: (animation?.staggerMs ?? 80) / 1_000,
        },
      },
    };
    motionProps.variants = variants;
    motionProps.initial = "hidden";
    motionProps.animate = "visible";
  } else if (staggered && entrance === "none") {
    motionProps.variants = childStaggerVariants;
  } else if (entrance === "fadeUp") {
    motionProps.initial = { opacity: 0, y: 18 };
    motionProps.animate = { opacity: 1, y: 0 };
    motionProps.transition = { duration, delay, ease: "easeOut" };
  } else if (entrance === "springScale") {
    motionProps.initial = { opacity: 0, scale: 0.94 };
    motionProps.animate = { opacity: 1, scale: 1 };
    motionProps.transition = { type: "spring", stiffness: 250, damping: 22, delay };
  } else if (entrance === "slideLeft") {
    motionProps.initial = { opacity: 0, x: 22 };
    motionProps.animate = { opacity: 1, x: 0 };
    motionProps.transition = { duration, delay, ease: "easeOut" };
  }

  if (hover === "lift") motionProps.whileHover = { y: -4 };
  if (hover === "scale") motionProps.whileHover = { scale: 1.025 };
  if (hover === "glow") motionProps.whileHover = { boxShadow: "0 12px 36px color-mix(in srgb, var(--theme-primary) 26%, transparent)" };
  if (hover !== "none" && !motionProps.transition) motionProps.transition = { duration: 0.22, ease: "easeOut" };

  const inline = ["Button", "Link", "Badge", "Image", "Input"].includes(node.type);
  return (
    <motion.div className={`ast-motion-node ${inline ? "ast-motion-inline" : "ast-motion-block"}`} {...motionProps}>
      {children}
    </motion.div>
  );
}

function InlineTextEditor({ nodeId, value, onCommit, onCancel }: { nodeId: string; value: string; onCommit: (nodeId: string, value: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(value);
  const committed = useRef(false);

  useEffect(() => {
    setDraft(value);
    committed.current = false;
  }, [value]);

  const commit = (): void => {
    if (committed.current) return;
    committed.current = true;
    onCommit(nodeId, draft);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      committed.current = true;
      onCancel();
    }
  };

  return (
    <input
      className="ast-inline-editor"
      aria-label="Edit component text"
      autoFocus
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={handleKeyDown}
      onClick={(event) => event.stopPropagation()}
    />
  );
}

function EditableNodeWrapper({
  node,
  selected,
  children,
  onSelectNode,
  onStartEditing,
}: {
  node: ComponentNode;
  selected: boolean;
  children: ReactNode;
  onSelectNode?: ((nodeId: string) => void) | undefined;
  onStartEditing?: ((nodeId: string) => void) | undefined;
}) {
  const acceptsChildren = canContainChildren(node.type);
  const { setNodeRef, isOver } = useDroppable({
    id: `component-container:${node.id}`,
    data: { containerNodeId: node.id },
    disabled: !acceptsChildren,
  });

  return (
    <div
      ref={setNodeRef}
      className={`ast-editor-node${selected ? " is-selected" : ""}${isOver ? " is-drop-target" : ""}`}
      data-node-label={node.type}
      data-container-node-id={acceptsChildren ? node.id : undefined}
      role="group"
      tabIndex={0}
      aria-label={`${node.type} component${acceptsChildren ? ", drop components inside" : ""}`}
      onClick={(event) => {
        event.stopPropagation();
        onSelectNode?.(node.id);
      }}
      onKeyDown={(event) => {
        // Keep the container's select shortcut from swallowing spaces typed into
        // inline editors and other focusable controls rendered inside the node.
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelectNode?.(node.id);
        }
        if (event.key === "Enter" && event.shiftKey && ["Heading", "Text", "Badge", "Button", "Link"].includes(node.type)) onStartEditing?.(node.id);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (["Heading", "Text", "Badge", "Button", "Link"].includes(node.type)) onStartEditing?.(node.id);
      }}
    >
      {children}
    </div>
  );
}

function hasTemplateToken(value: JsonValue | undefined): boolean {
  return typeof value === "string" && /\{\{[^}]+\}\}/.test(value);
}

function ImageInitialsFallback({
  id,
  nodeId,
  initials,
  label,
  className = "ast-image-fallback",
  style,
}: {
  id?: string | undefined;
  nodeId?: string | undefined;
  initials: string;
  label?: string | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
}) {
  return (
    <div
      id={id}
      className={className}
      role="img"
      aria-label={label ? `${label} (no image uploaded)` : "Image placeholder"}
      title={label || undefined}
      data-ast-node={nodeId}
      style={style}
    >
      <span>{initials}</span>
    </div>
  );
}

function ImageView({ id, nodeId, src, alt, fallbackInitials, style, editable, imageClassName = "ast-image", isolateInteractions = false }: {
  id?: string | undefined;
  nodeId?: string | undefined;
  src: string;
  alt: string;
  fallbackInitials?: string | undefined;
  style: CSSProperties;
  editable: boolean;
  imageClassName?: string | undefined;
  isolateInteractions?: boolean | undefined;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
  }, [src]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  if (loadFailed) {
    return (
      <ImageInitialsFallback
        id={id}
        nodeId={nodeId}
        initials={fallbackInitials || extractImageInitials(alt)}
        label={alt}
        className={imageClassName === "ast-table-image"
          ? "ast-table-image-fallback"
          : imageClassName === "ast-product-image"
            ? "ast-product-image-fallback"
            : "ast-image-fallback"}
        style={style}
      />
    );
  }

  const close = (): void => setIsOpen(false);
  const openWithKeyboard = (event: KeyboardEvent<HTMLImageElement>): void => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (isolateInteractions) event.stopPropagation();
    event.preventDefault();
    setIsOpen(true);
  };

  return (
    <>
      <img
        id={id}
        className={`${imageClassName}${editable ? "" : " is-zoomable"}`}
        src={src}
        alt={alt}
        loading="lazy"
        data-ast-node={nodeId}
        style={style}
        onError={() => setLoadFailed(true)}
        onClick={editable ? undefined : (event) => openImageLightboxFromClick(event, () => setIsOpen(true), isolateInteractions)}
        onKeyDown={editable ? undefined : openWithKeyboard}
        role={editable ? undefined : "button"}
        tabIndex={editable ? undefined : 0}
        aria-label={editable ? undefined : `Open image preview${alt ? `: ${alt}` : ""}`}
      />
      {isOpen && !editable && createPortal(
        <div
          className="ast-image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={alt ? `${alt} preview` : "Image preview"}
          onClick={(event) => closeImageLightboxOnBackdropClick(event, close, isolateInteractions)}
        >
          <button className="ast-image-lightbox-close" type="button" aria-label="Close image preview" onClick={(event) => { if (isolateInteractions) event.stopPropagation(); close(); }}>×</button>
          <img className="ast-image-lightbox-content" src={src} alt={alt} />
        </div>,
        document.body,
      )}
    </>
  );
}

function ASTNode({
  node,
  appSlug,
  dataContext,
  staggered = false,
  editable = false,
  selectedNodeId,
  editingNodeId,
  onSelectNode,
  onStartEditing,
  onCancelEditing,
  onCommitText,
}: NodeRenderProps) {
  const binding = editable ? undefined : node.dataBinding;
  const runtime = useRuntimeBinding(binding, appSlug);
  const sourceData = runtime.record?.data ?? runtime.records[0]?.data ?? dataContext;
  const resolvedProps = useMemo(() => resolveProps(node.props, sourceData), [node.props, sourceData]);
  let props = { ...resolvedProps };
  const bindingField = node.dataBinding?.field;
  if (binding && node.type !== "Form") {
    if (node.type === "Chart" && binding.mode === "collection" && binding.entityName) {
      props.data = binding.groupBy ? runtime.records.map((record) => record.data) : [];
    } else if (node.type === "Chart" && binding.mode === "collection" && !binding.targetProp) {
      const labelField = getString(props, "labelField", "label");
      props.data = runtime.records.map((record, index) => ({
        label: textValue(lookupPath(record.data, labelField)) || `Record ${index + 1}`,
        value: bindingField ? lookupPath(record.data, bindingField) ?? 0 : lookupPath(record.data, "value") ?? 0,
      }));
    } else {
      const canBindWholeRecords = binding.targetProp !== undefined || ["Grid", "List", "Table", "Timeline", "FeatureList", "MetricGrid"].includes(node.type);
      const boundValue = binding.mode === "collection"
        ? bindingField
          ? runtime.records.map((record) => lookupPath(record.data, bindingField) ?? null)
          : node.type === "Stat"
            ? (runtime.total ?? runtime.records.length)
            : canBindWholeRecords ? runtime.records.map((record) => record.data) : undefined
        : bindingField ? lookupPath(sourceData, bindingField) : binding.targetProp ? sourceData : undefined;
      if (boundValue !== undefined && boundValue !== null) props = bindComponentValue(node.type, node, props, boundValue);
    }
  }

  const formFields = useContext(RuntimeFormFieldsContext);
  const runtimeToken = useRuntimeDataToken();
  const { refresh } = useRuntimeDataRefresh();
  const { ingestActionNotifications } = useRuntimeNotifications();
  const [actionStatus, setActionStatus] = useState<{ busy: boolean; message: string; kind: "success" | "error" | "" }>({ busy: false, message: "", kind: "" });
  const text = textValue(props.text ?? props.label ?? props.content);
  const runButtonAction = async (event: MouseEvent<HTMLButtonElement>): Promise<void> => {
    if (!node.dataAction || !appSlug || editable || actionStatus.busy) return;
    setActionStatus({ busy: true, message: "", kind: "" });
    try {
      const successText = getString(props, "successMessage", "Action completed.");
      const result = await submitRuntimeAction(appSlug, node.dataAction, collectFormValues(event.currentTarget.closest("form")), runtimeToken, sourceData);
      ingestActionNotifications(result.notifications, {
        title: `${node.dataAction.entityName} ${node.dataAction.action === "delete" ? "deleted" : node.dataAction.action === "update" ? "updated" : "created"}`,
        message: successText,
        kind: node.dataAction.action === "delete" ? "warning" : "success",
      });
      refresh();
      setActionStatus({ busy: false, message: successText, kind: "success" });
    } catch (error) {
      setActionStatus({ busy: false, message: error instanceof Error ? error.message : "The action could not be completed.", kind: "error" });
    }
  };

  if (binding && runtime.status === "loading") return <RuntimeMessage busy>Loading live data…</RuntimeMessage>;
  if (binding && runtime.status === "error") return <RuntimeMessage>{runtime.error ?? "Live data is unavailable."}</RuntimeMessage>;

  const style = componentStyle(node, props);
  const children = (
    <Children
      nodes={node.children ?? []}
      appSlug={appSlug}
      dataContext={sourceData}
      staggered={node.animation?.entrance === "staggerContainer"}
      editable={editable}
      selectedNodeId={selectedNodeId}
      editingNodeId={editingNodeId}
      onSelectNode={onSelectNode}
      onStartEditing={onStartEditing}
      onCancelEditing={onCancelEditing}
      onCommitText={onCommitText}
    />
  );
  const ariaLabel = getString(props, "ariaLabel") || undefined;
  const id = safeId(getString(props, "id"));
  let element: ReactNode;

  switch (node.type) {
    case "Navbar": {
      const brand = getString(props, "brand", "Kritix");
      const links = parseTextRows(getString(props, "linksText")).map(([label, href]) => ({ label, href: safeHref(href ?? "") })).filter((link): link is { label: string; href: string } => typeof link.label === "string" && Boolean(link.label) && typeof link.href === "string");
      element = <NavbarView nodeId={node.id} id={id} ariaLabel={ariaLabel} brand={brand} brandHref={getString(props, "brandHref", "#")} links={links} sticky={getBoolean(props, "sticky", true)} style={style} editable={editable}>
        {children}
      </NavbarView>;
      break;
    }
    case "Footer": {
      const links = parseTextRows(getString(props, "linksText")).map(([label, href]) => ({ label, href: safeHref(href ?? "") })).filter((link) => link.label && link.href);
      element = <footer id={id} className="ast-footer" aria-label={ariaLabel || "Page footer"} data-ast-node={node.id} style={style}><div className="ast-footer-content"><strong>{getString(props, "brand", "Kritix")}</strong><small>{getString(props, "copyright")}</small><nav aria-label="Footer navigation">{links.map((link, index) => <a key={`${node.id}-link-${index}`} href={link.href} onClick={editable ? (event) => event.preventDefault() : undefined}>{link.label}</a>)}</nav></div>{children}</footer>;
      break;
    }
    case "Logo": {
      const href = safeHref(getString(props, "href", "#")) ?? "#";
      element = <a id={id} className="ast-logo" href={href} onClick={editable ? (event) => event.preventDefault() : undefined} aria-label={ariaLabel || getString(props, "text", "Logo")} data-ast-node={node.id} style={style}><span aria-hidden="true">✦</span>{getString(props, "text", "Kritix")}</a>;
      break;
    }
    case "Avatar": {
      const name = getString(props, "name", "User");
      const src = resolveImageHref(getString(props, "src"));
      const size = Math.max(24, Math.min(160, Math.floor(getNumber(props, "size", 48))));
      const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
      element = <span id={id} className="ast-avatar" role="img" aria-label={name} data-ast-node={node.id} style={{ width: size, height: size, ...style }}>{src ? <img src={src} alt="" loading="lazy" /> : initials}</span>;
      break;
    }
    case "Icon": {
      const icon = getString(props, "name");
      const glyph = materialSymbolGlyph(icon);
      element = <span id={id} className="ast-icon material-symbols-outlined" role={glyph ? "img" : undefined} aria-label={glyph ? ariaLabel || icon : undefined} aria-hidden={glyph ? undefined : true} data-ast-node={node.id} style={style}>{glyph}</span>;
      break;
    }
    case "Video": {
      const src = safeHref(getString(props, "src"));
      const poster = safeHref(getString(props, "poster"));
      element = src ? <video id={id} className="ast-video" src={src} poster={poster} controls preload="metadata" aria-label={ariaLabel || getString(props, "title", "Video")} data-ast-node={node.id} style={style} /> : editable ? <div id={id} className="ast-video-placeholder" data-ast-node={node.id} style={style}>Add a video URL in component settings</div> : null;
      break;
    }
    case "SocialLinks": {
      const links = parseTextRows(getString(props, "linksText")).map(([label, href]) => ({ label, href: safeHref(href ?? "") })).filter((link) => link.label && link.href);
      element = <nav id={id} className="ast-social-links" aria-label={ariaLabel || "Social media links"} data-ast-node={node.id} style={style}>{links.map((link, index) => <a key={`${node.id}-social-${index}`} href={link.href} target="_blank" rel="noopener noreferrer" onClick={editable ? (event) => event.preventDefault() : undefined}>{link.label}</a>)}</nav>;
      break;
    }
    case "Breadcrumbs": {
      const crumbs = parseTextRows(getString(props, "itemsText")).map(([label, href]) => ({ label, href: safeHref(href ?? "") })).filter((crumb) => crumb.label);
      element = <nav id={id} className="ast-breadcrumbs" aria-label={ariaLabel || "Breadcrumb"} data-ast-node={node.id} style={style}><ol>{crumbs.map((crumb, index) => <li key={`${node.id}-crumb-${index}`}>{index < crumbs.length - 1 && crumb.href ? <a href={crumb.href} onClick={editable ? (event) => event.preventDefault() : undefined}>{crumb.label}</a> : <span aria-current="page">{crumb.label}</span>}</li>)}</ol></nav>;
      break;
    }
    case "SearchField":
      element = <form id={id} className="ast-search-field" role="search" method="get" onSubmit={editable ? (event) => event.preventDefault() : undefined} data-ast-node={node.id} style={style}><input type="search" name={getString(props, "name", "search")} placeholder={getString(props, "placeholder", "Search…")} aria-label={ariaLabel || "Search"} disabled={editable} /><button type="submit" disabled={editable}>{getString(props, "buttonText", "Search")}</button></form>;
      break;
    case "Select": {
      const selectName = getString(props, "name");
      const vhField = selectName ? formFields?.get(selectName)?.valueHelp : undefined;
      const isMany = Boolean(selectName && formFields?.get(selectName)?.relationMany);
      const options = vhField
        ? vhField.options
        : parseTextRows(getString(props, "optionsText")).map(([value, label]) => ({ value, label: label || value })).filter((option) => option.value);
      const label = getString(props, "label");
      const control = <select id={id} name={selectName || undefined} multiple={isMany} required={getBoolean(props, "required")} disabled={editable} aria-label={ariaLabel || label || undefined} data-ast-node={node.id} style={style}>{!isMany && <option value="">{getString(props, "placeholder", "Choose an option")}</option>}{options.map((option, index) => <option key={`${node.id}-option-${index}`} value={option.value}>{option.label}</option>)}</select>;
      element = label ? <label className="ast-field">{label}{control}</label> : control;
      break;
    }
    case "Checkbox":
    case "Toggle": {
      const label = getString(props, "label");
      element = <label id={id} className={`ast-field ast-field-choice${node.type === "Toggle" ? " ast-toggle" : ""}`} data-ast-node={node.id} style={style}><input type="checkbox" name={getString(props, "name") || undefined} value={getString(props, "optionValue", "yes")} defaultChecked={getBoolean(props, "checked")} required={getBoolean(props, "required")} disabled={editable} /><span>{label}</span></label>;
      break;
    }
    case "RadioGroup": {
      const options = parseTextRows(getString(props, "optionsText")).map(([value, label]) => ({ value, label: label || value })).filter((option) => option.value);
      element = <fieldset id={id} className="ast-radio-group" data-ast-node={node.id} style={style}><legend>{getString(props, "label", "Choose an option")}</legend>{options.map((option, index) => <label key={`${node.id}-radio-${index}`}><input type="radio" name={getString(props, "name") || node.id} value={option.value} required={getBoolean(props, "required")} disabled={editable} /><span>{option.label}</span></label>)}</fieldset>;
      break;
    }
    case "Progress": {
      const maximum = Math.max(1, getNumber(props, "max", 100));
      const value = Math.max(0, Math.min(maximum, getNumber(props, "value", 0)));
      const percent = Math.round((value / maximum) * 100);
      element = <div id={id} className="ast-progress" data-ast-node={node.id} style={style}><div className="ast-progress-label"><span>{getString(props, "label", "Progress")}</span><strong>{percent}%</strong></div><div className="ast-progress-track" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={maximum} aria-label={getString(props, "label", "Progress")}><span style={{ width: `${percent}%` }} /></div></div>;
      break;
    }
    case "Rating": {
      const maximum = Math.max(1, Math.min(10, Math.floor(getNumber(props, "max", 5))));
      const value = Math.max(0, Math.min(maximum, getNumber(props, "value", maximum)));
      element = <div id={id} className="ast-rating" role="img" aria-label={`${getString(props, "label", "Rating")}: ${value} out of ${maximum}`} data-ast-node={node.id} style={style}>{Array.from({ length: maximum }, (_, index) => <span key={`${node.id}-star-${index}`} className={index < value ? "is-filled" : ""}>★</span>)}<small>{value}/{maximum}</small></div>;
      break;
    }
    case "Table": {
      if (binding?.entityName && binding.mode === "collection" && appSlug) {
        const visibleFields = Array.isArray(node.props.visibleFields)
          ? node.props.visibleFields.filter((field): field is string => typeof field === "string")
          : undefined;
        element = <RuntimeBoundTable
          id={id}
          nodeId={node.id}
          title={getString(props, "title")}
          style={style}
          records={runtime.records}
          fields={runtime.fields}
          primaryKeyField={runtime.primaryKeyField}
          visibleFields={visibleFields}
          canCreate={runtime.canCreate}
          canUpdate={runtime.canUpdate}
          canDelete={runtime.canDelete}
          ownRecordsOnly={runtime.ownRecordsOnly}
          appSlug={appSlug}
          entityName={binding.entityName}
        />;
        break;
      }
      const textRows = parseTextRows(getString(props, "rowsText"), ",");
      const boundValues = Array.isArray(props.rows) ? props.rows : undefined;
      const boundRows = boundValues?.filter(isJsonObject) ?? [];
      const headers = boundRows.length
        ? Object.keys(boundRows[0]!).filter((key) => key !== "recordId")
        : boundValues
          ? [bindingField || getString(props, "columnLabel", "Value")]
          : textRows[0] ?? [];
      const bodyRows = boundRows.length ? boundRows : [];
      const scalarRows = boundValues && !boundRows.length ? boundValues : [];
      const tableRows = boundValues ? null : textRows.slice(1);
      element = <div id={id} className="ast-table-wrap" data-ast-node={node.id} style={style}><table className="ast-table"><caption>{getString(props, "title")}</caption><thead><tr>{headers.map((header, index) => <th key={`${node.id}-head-${index}`} scope="col">{tableHeaderLabel(header)}</th>)}</tr></thead><tbody>{bodyRows.map((row, rowIndex) => <tr key={`${node.id}-row-${rowIndex}`}>{headers.map((header, columnIndex) => <td key={`${node.id}-cell-${rowIndex}-${columnIndex}`}>{tableCellContent(row[header])}</td>)}</tr>)}{scalarRows.map((row, rowIndex) => <tr key={`${node.id}-value-row-${rowIndex}`}><td>{tableCellContent(row)}</td></tr>)}{tableRows?.map((row, rowIndex) => <tr key={`${node.id}-row-${rowIndex}`}>{headers.map((_, columnIndex) => <td key={`${node.id}-cell-${rowIndex}-${columnIndex}`}>{row[columnIndex] ?? ""}</td>)}</tr>)}</tbody></table></div>;
      break;
    }
    case "Timeline": {
      const items = Array.isArray(props.items)
        ? props.items.map((item) => isJsonObject(item)
          ? { date: textValue(item.date), title: displayValue(item, ["title", "label", "name", "text"]), description: textValue(item.description) }
          : { date: "", title: textValue(item), description: "" })
        : parseTextRows(getString(props, "itemsText")).map(([date, title, description]) => ({ date, title, description }));
      element = <section id={id} className="ast-timeline" aria-label={getString(props, "title", "Timeline")} data-ast-node={node.id} style={style}>{getString(props, "title") && <h3>{getString(props, "title")}</h3>}<ol>{items.map((item, index) => <li key={`${node.id}-event-${index}`}><time>{item.date}</time><div><strong>{item.title}</strong>{item.description && <p>{item.description}</p>}</div></li>)}</ol></section>;
      break;
    }
    case "FeatureList": {
      const items = Array.isArray(props.items)
        ? props.items.map((item) => displayValue(item, ["label", "title", "name", "text", "value"])).filter(Boolean)
        : getString(props, "itemsText").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
      element = <section id={id} className="ast-feature-list" aria-label={getString(props, "title", "Features")} data-ast-node={node.id} style={style}>{getString(props, "title") && <h3>{getString(props, "title")}</h3>}<ul>{items.map((item, index) => <li key={`${node.id}-feature-${index}`}><span aria-hidden="true">✓</span>{item}</li>)}</ul>{children}</section>;
      break;
    }
    case "PricingCard": {
      const features = getString(props, "featuresText").split(/\r?\n/).map((feature) => feature.trim()).filter(Boolean);
      const href = safeHref(getString(props, "href", "#"));
      element = <article id={id} className="ast-pricing-card" data-ast-node={node.id} style={style}><h3>{getString(props, "title", "Plan")}</h3><p className="ast-pricing-price"><strong>{getString(props, "price", "$0")}</strong><span>{getString(props, "period")}</span></p><ul>{features.map((feature, index) => <li key={`${node.id}-feature-${index}`}>✓ {feature}</li>)}</ul>{href && <a href={href} onClick={editable ? (event) => event.preventDefault() : undefined}>{getString(props, "buttonText", "Choose plan")}</a>}{children}</article>;
      break;
    }
    case "ProductCard": {
      const imageUrl = resolveImageHref(getString(props, "imageUrl"));
      const title = getString(props, "title", "Product");
      const initials = extractImageInitials(title, sourceData);
      const href = safeHref(getString(props, "href", "#"));
      element = <article id={id} className="ast-product-card" data-ast-node={node.id} style={style}>{imageUrl ? <ImageView src={imageUrl} alt={title} fallbackInitials={initials} style={{}} editable={editable} imageClassName="ast-product-image" /> : editable && props.title === undefined && !node.dataBinding && !hasTemplateToken(node.props.imageUrl) ? <div className="ast-product-image-placeholder">Add product image URL in settings</div> : <ImageInitialsFallback initials={initials} label={title} className="ast-product-image-fallback" />}<div><h3>{title}</h3><strong>{getString(props, "price")}</strong><p>{getString(props, "description")}</p>{href && <a href={href} onClick={editable ? (event) => event.preventDefault() : undefined}>{getString(props, "buttonText", "View product")}</a>}</div>{children}</article>;
      break;
    }
    case "Announcement": {
      const href = safeHref(getString(props, "href"));
      element = <aside id={id} className="ast-announcement" data-ast-node={node.id} style={style}><span>{getString(props, "label", "Update")}</span><p>{getString(props, "text")}</p>{href && <a href={href} onClick={editable ? (event) => event.preventDefault() : undefined} aria-label="Read announcement">→</a>}{children}</aside>;
      break;
    }
    case "MetricGrid": {
      const metrics = Array.isArray(props.metrics)
        ? props.metrics.map((item) => isJsonObject(item)
          ? { label: displayValue(item, ["label", "name", "title"]), value: textValue(item.value), caption: textValue(item.caption) }
          : { label: "Metric", value: textValue(item), caption: "" })
        : parseTextRows(getString(props, "metricsText")).map(([label, value, caption]) => ({ label, value, caption }));
      element = <section id={id} className="ast-metric-grid" aria-label={getString(props, "title", "Metrics")} data-ast-node={node.id} style={style}>{getString(props, "title") && <h3>{getString(props, "title")}</h3>}<div>{metrics.map((metric, index) => <article key={`${node.id}-metric-${index}`}><strong>{metric.value}</strong><span>{metric.label}</span>{metric.caption && <small>{metric.caption}</small>}</article>)}</div>{children}</section>;
      break;
    }
    case "CodeBlock":
      element = <figure id={id} className="ast-code-block" data-ast-node={node.id} style={style}><figcaption>{getString(props, "language", "code")}</figcaption><pre><code>{getString(props, "code")}</code></pre></figure>;
      break;
    case "MapCard": {
      const locationValue = Array.isArray(props.location) ? props.location.find(isJsonObject) : props.location;
      const location = isJsonObject(locationValue) ? locationValue : undefined;
      const latitude = location?.latitude;
      const longitude = location?.longitude;
      const hasCoordinates = typeof latitude === "number" && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
        && typeof longitude === "number" && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
      const address = typeof location?.address === "string" && location.address.trim()
        ? location.address.trim()
        : getString(props, "address", hasCoordinates ? `${latitude}, ${longitude}` : "San Francisco, CA");
      const query = hasCoordinates ? `${latitude},${longitude}` : address;
      const href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
      const preventEditorNavigation = editable ? (event: MouseEvent<HTMLAnchorElement>): void => event.preventDefault() : undefined;
      element = <article id={id} className="ast-map-card" data-ast-node={node.id} style={style}><a className="ast-map-card-location-link" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${address} in Google Maps`} title="Open in Google Maps" onClick={preventEditorNavigation}><span className="material-symbols-outlined" aria-hidden="true">location_on</span></a><h3>{getString(props, "title", "Visit us")}</h3><p>{address}</p><a href={href} target="_blank" rel="noopener noreferrer" onClick={preventEditorNavigation}>{getString(props, "buttonText", "Get directions")}</a></article>;
      break;
    }
    case "Section":
      element = <section id={id} className="ast-section" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{children}</section>;
      break;
    case "Container":
      element = <div id={id} className="ast-container" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{children}</div>;
      break;
    case "Stack":
      element = <div id={id} className="ast-stack" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{children}</div>;
      break;
    case "Grid": {
      const items = Array.isArray(props.items) ? props.items : [];
      element = <div id={id} className="ast-grid" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{items.map((item, index) => <div className="ast-grid-text-item" key={`${node.id}-grid-item-${index}`}>{textValue(item)}</div>)}{children}</div>;
      break;
    }
    case "Hero": {
      const design = ["centered", "split", "banner", "minimal"].includes(getString(props, "design")) ? getString(props, "design") : "aurora";
      const actionHref = safeHref(getString(props, "actionHref", "#features"));
      const actionText = getString(props, "actionText", "Explore features");
      const eyebrow = getString(props, "eyebrow", "A better way to build");
      const description = getString(props, "description", "Bring your best ideas to life with a page that is clear, confident, and unmistakably yours.");
      const heroTitle = props.title === undefined ? "Make your next idea real." : textValue(props.title);
      element = (
        <section id={id} className={`ast-hero ast-hero-${design}`} aria-label={ariaLabel} data-ast-node={node.id} style={style}>
          <div className="ast-hero-copy">
            {eyebrow && <p className="ast-hero-eyebrow">{eyebrow}</p>}
            {heroTitle && <h1 className="ast-hero-heading">{heroTitle}</h1>}
            {description && <p className="ast-hero-description">{description}</p>}
            {actionHref && actionText && <a className="ast-hero-action" href={actionHref} onClick={editable ? (event) => event.preventDefault() : undefined}>{actionText}<span aria-hidden="true">→</span></a>}
          </div>
          <div className="ast-hero-slots">{children}</div>
        </section>
      );
      break;
    }
    case "Heading": {
      const level = Math.max(1, Math.min(6, Math.floor(getNumber(props, "level", 2))));
      const tag = headingTags[level - 1] ?? "h2";
      element = createElement(tag, { id, className: "ast-heading", "aria-label": ariaLabel, "data-ast-node": node.id, style }, text);
      break;
    }
    case "Text":
      element = <p id={id} className="ast-text" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{text}</p>;
      break;
    case "Button": {
      const buttonType = getString(props, "buttonType", "button");
      const variant = ["primary", "secondary", "quiet"].includes(getString(props, "variant")) ? getString(props, "variant") : "primary";
      element = <>
        <button
          id={id}
          className={`ast-button ast-button-${variant}`}
          type={node.dataAction ? "button" : safeButtonTypes.has(buttonType) ? buttonType as "button" | "submit" | "reset" : "button"}
          disabled={editable || getBoolean(props, "disabled") || actionStatus.busy}
          aria-label={ariaLabel}
          aria-busy={actionStatus.busy}
          data-ast-node={node.id}
          style={style}
          onClick={node.dataAction ? (event) => void runButtonAction(event) : undefined}
        >
          {actionStatus.busy ? getString(props, "loadingText", "Working…") : text || "Continue"}
        </button>
        {actionStatus.message && <span className={`ast-action-status${actionStatus.kind ? ` is-${actionStatus.kind}` : ""}`} role={actionStatus.kind === "error" ? "alert" : "status"}>{actionStatus.message}</span>}
      </>;
      break;
    }
    case "Link": {
      const href = safeHref(getString(props, "href"));
      const target = safeTarget(getString(props, "target"));
      element = href
        ? <a id={id} className="ast-link" href={href} target={target} rel={target === "_blank" ? "noopener noreferrer" : undefined} onClick={editable ? (event) => event.preventDefault() : undefined} aria-label={ariaLabel} data-ast-node={node.id} style={style}>{text || children}</a>
        : <span id={id} className="ast-link ast-link-disabled" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{text || children}</span>;
      break;
    }
    case "Image": {
      const src = resolveImageHref(getString(props, "src"));
      const alt = getString(props, "alt");
      const label = recordDisplayLabel(alt, sourceData);
      const initials = extractImageInitials(alt, sourceData);
      const isUnboundPlaceholder = editable && !node.dataBinding && !hasTemplateToken(node.props.src) && !alt.trim();
      element = src
        ? <ImageView id={id} nodeId={node.id} src={src} alt={alt} fallbackInitials={initials} style={style} editable={editable} />
        : isUnboundPlaceholder
          ? <div id={id} className="ast-image-placeholder" data-ast-node={node.id} style={style}>Choose or upload an image in the Inspector</div>
          : <ImageInitialsFallback id={id} nodeId={node.id} initials={initials} label={label} style={style} />;
      break;
    }
    case "Carousel": {
      const slides = (node.children ?? []).map((child) => (
        <ASTNode
          key={child.id}
          node={child}
          appSlug={appSlug}
          dataContext={sourceData}
          staggered={node.animation?.entrance === "staggerContainer"}
          editable={editable}
          selectedNodeId={selectedNodeId}
          editingNodeId={editingNodeId}
          onSelectNode={onSelectNode}
          onStartEditing={onStartEditing}
          onCancelEditing={onCancelEditing}
          onCommitText={onCommitText}
        />
      ));
      element = <CarouselView id={id} nodeId={node.id} label={getString(props, "label", "Image carousel")} props={props} style={style} slides={slides} editable={editable} />;
      break;
    }
    case "Accordion":
      element = <AccordionView id={id} nodeId={node.id} title={getString(props, "title", "More details")} defaultOpen={getBoolean(props, "defaultOpen")} editable={editable} style={style}>{children}</AccordionView>;
      break;
    case "Card":
      element = <article id={id} className="ast-card" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{children}</article>;
      break;
    case "Badge":
      element = <span id={id} className="ast-badge" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{text}</span>;
      break;
    case "Quote":
      element = <blockquote id={id} className="ast-quote" aria-label={ariaLabel} data-ast-node={node.id} style={style}><p>{text}</p><footer><strong>{getString(props, "attribution", "Customer name")}</strong>{getString(props, "role") && <span>{getString(props, "role")}</span>}</footer></blockquote>;
      break;
    case "Stat":
      element = <div id={id} className="ast-stat" aria-label={ariaLabel} data-ast-node={node.id} style={style}><strong>{textValue(props.value) || "0"}</strong><span>{getString(props, "label", "Metric")}</span>{getString(props, "caption") && <small>{getString(props, "caption")}</small>}</div>;
      break;
    case "Callout": {
      const variant = ["info", "success", "warning"].includes(getString(props, "variant")) ? getString(props, "variant") : "info";
      element = <aside id={id} className={`ast-callout ast-callout-${variant}`} role={variant === "warning" ? "alert" : "note"} aria-label={ariaLabel} data-ast-node={node.id} style={style}><span className="ast-callout-mark" aria-hidden="true">{variant === "success" ? "✓" : variant === "warning" ? "!" : "i"}</span><div>{getString(props, "title") && <strong>{getString(props, "title")}</strong>}<p>{textValue(props.message) || text}</p></div></aside>;
      break;
    }
    case "Chart":
      element = <ChartView nodeId={node.id} id={id} title={getString(props, "title")} chartType={getString(props, "chartType", "bar")} source={props.data} style={style} />;
      break;
    case "Divider":
      element = <hr id={id} className="ast-divider" aria-label={ariaLabel} data-ast-node={node.id} style={style} />;
      break;
    case "Spacer":
      element = <div className="ast-spacer" aria-hidden="true" data-ast-node={node.id} style={style} />;
      break;
    case "List": {
      const items = Array.isArray(props.items) ? props.items : [];
      const ListTag = getString(props, "listType") === "ordered" ? "ol" : "ul";
      element = (
        <ListTag id={id} className="ast-list" aria-label={ariaLabel} data-ast-node={node.id} style={style}>
          {items.map((item, index) => <li key={`${node.id}-item-${index}`}>{displayValue(item)}</li>)}
          {node.children?.map((child) => <li key={child.id}><ASTNode node={child} appSlug={appSlug} dataContext={sourceData} staggered={node.animation?.entrance === "staggerContainer"} editable={editable} selectedNodeId={selectedNodeId} editingNodeId={editingNodeId} onSelectNode={onSelectNode} onStartEditing={onStartEditing} onCancelEditing={onCancelEditing} onCommitText={onCommitText} /></li>)}
        </ListTag>
      );
      break;
    }
    case "Input": {
      const label = getString(props, "label");
      const inputName = getString(props, "name");
      const vhField = inputName ? formFields?.get(inputName)?.valueHelp : undefined;
      const isMany = Boolean(inputName && formFields?.get(inputName)?.relationMany);
      const type = getString(props, "inputType", "text");
      const value = textValue(props.value);
      const isChoice = type === "checkbox" || type === "radio";
      const optionRows = vhField
        ? vhField.options
        : getString(props, "options", "Option 1\nOption 2")
          .split(/\r?\n/)
          .map((row) => row.trim())
          .filter(Boolean)
          .map((row) => {
            const divider = row.indexOf("|");
            const optionValue = divider < 0 ? row : row.slice(0, divider).trim();
            const optionLabel = divider < 0 ? row : row.slice(divider + 1).trim() || optionValue;
            return { value: optionValue, label: optionLabel };
          });
      const control = (type === "select" || Boolean(vhField)) ? (
        <select
          id={id}
          name={inputName || undefined}
          multiple={isMany}
          defaultValue={isMany ? (value ? value.split(",").map((s) => s.trim()).filter(Boolean) : []) : (value || undefined)}
          required={getBoolean(props, "required")}
          disabled={editable}
          aria-label={ariaLabel || label || undefined}
          data-ast-node={node.id}
          style={style}
        >
          {!isMany && <option value="">{getString(props, "placeholder", "Choose an option")}</option>}
          {optionRows.map((option, index) => <option key={`${node.id}-option-${index}`} value={option.value}>{option.label}</option>)}
        </select>
      ) : (
        <input
          id={id}
          name={inputName || undefined}
          type={safeInputTypes.has(type) ? type : "text"}
          placeholder={getString(props, "placeholder") || undefined}
          value={isChoice ? getString(props, "optionValue", "yes") : undefined}
          defaultValue={!isChoice ? value || undefined : undefined}
          defaultChecked={isChoice ? getBoolean(props, "checked") : undefined}
          required={getBoolean(props, "required")}
          disabled={editable}
          aria-label={ariaLabel || label || undefined}
          data-ast-node={node.id}
          style={style}
        />
      );
      element = label
        ? <label className={`ast-field${isChoice ? " ast-field-choice" : ""}`}><span>{label}</span>{control}</label>
        : control;
      break;
    }
    case "Textarea": {
      const label = getString(props, "label");
      const textarea = (
        <textarea
          id={id}
          name={getString(props, "name") || undefined}
          placeholder={getString(props, "placeholder") || undefined}
          defaultValue={textValue(props.value)}
          rows={Math.max(2, Math.min(20, Math.floor(getNumber(props, "rows", 4))))}
          required={getBoolean(props, "required")}
          disabled={editable}
          aria-label={ariaLabel || label || undefined}
          data-ast-node={node.id}
          style={style}
        />
      );
      element = label ? <label className="ast-field">{label}{textarea}</label> : textarea;
      break;
    }
    case "Form":
      element = <BoundForm node={node} appSlug={appSlug} props={props} style={style} interactive={!editable} dataContext={sourceData}>{children}</BoundForm>;
      break;
    case "Repeater": {
      if (node.dataBinding?.mode === "collection") {
        element = runtime.records.length > 0
          ? <div id={id} className="ast-repeater" data-ast-node={node.id} style={style}>{runtime.records.map((record) => <Fragment key={record.id}><Children nodes={node.children ?? []} appSlug={appSlug} dataContext={record.data} staggered={node.animation?.entrance === "staggerContainer"} editable={editable} selectedNodeId={selectedNodeId} editingNodeId={editingNodeId} onSelectNode={onSelectNode} onStartEditing={onStartEditing} onCancelEditing={onCancelEditing} onCommitText={onCommitText} /></Fragment>)}</div>
          : <div id={id} className="ast-repeater-empty" data-ast-node={node.id} style={style}>{getString(props, "emptyText")}</div>;
      } else {
        element = <div id={id} className="ast-repeater" data-ast-node={node.id} style={style}>{children}</div>;
      }
      break;
    }
    case "Box":
    default:
      element = <div id={id} className="ast-box" aria-label={ariaLabel} data-ast-node={node.id} style={style}>{children}</div>;
      break;
  }

  const supportsInlineEdit = ["Heading", "Text", "Badge", "Button", "Link"].includes(node.type);
  if (editable && editingNodeId === node.id && supportsInlineEdit && onCommitText) {
    return (
      <div className="ast-editor-node is-selected is-editing" data-node-label={node.type} onClick={(event: MouseEvent<HTMLDivElement>) => event.stopPropagation()}>
        <InlineTextEditor nodeId={node.id} value={text} onCommit={onCommitText} onCancel={() => onCancelEditing?.()} />
      </div>
    );
  }

  const animated = componentRegistry[node.type].supportsMotion ? <MotionContent node={node} staggered={staggered}>{element}</MotionContent> : element;
  if (!editable) return animated;
  return (
    <EditableNodeWrapper node={node} selected={selectedNodeId === node.id} onSelectNode={onSelectNode} onStartEditing={onStartEditing}>
      {animated}
    </EditableNodeWrapper>
  );
}

export function ASTRenderer({
  ast,
  appSlug,
  runtimeToken,
  className,
  editable = false,
  selectedNodeId,
  editingNodeId,
  onSelectNode,
  onClearSelection,
  onStartEditing,
  onCancelEditing,
  onCommitText,
}: ASTRendererProps) {
  return (
    <RuntimeDataProvider token={runtimeToken}>
      <div className={`ast-renderer${className ? ` ${className}` : ""}`} onClick={onClearSelection}>
        <Children
          nodes={ast.root}
          appSlug={appSlug}
          editable={editable}
          selectedNodeId={selectedNodeId}
          editingNodeId={editingNodeId}
          onSelectNode={onSelectNode}
          onStartEditing={onStartEditing}
          onCancelEditing={onCancelEditing}
          onCommitText={onCommitText}
        />
      </div>
    </RuntimeDataProvider>
  );
}
