import type { JsonObject, JsonValue } from "@kritix/shared";

const preferredLabelKeys = [
  "title",
  "name",
  "productName",
  "product_name",
  "itemName",
  "item_name",
  "garmentName",
  "garment_name",
  "collectionName",
  "collection_name",
  "fullName",
  "full_name",
  "label",
  "brand",
  "category",
  "sku",
  "text",
  "value",
];

function isJsonRecord(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUsableLabel(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^\{\{.*\}\}$/.test(trimmed)) return false;
  if (/^(?:image attachment|product)$/i.test(trimmed)) return false;
  if (/^(?:\/api\/|https?:\/\/)/i.test(trimmed)) return false;
  return true;
}

/** Picks a human-readable item label from an image alt text or bound record object. */
export function recordDisplayLabel(alt?: string, sourceData?: JsonObject): string {
  if (typeof alt === "string" && isUsableLabel(alt)) return alt.trim();
  if (!sourceData || !isJsonRecord(sourceData)) return "";

  for (const key of preferredLabelKeys) {
    const candidate = sourceData[key];
    if (typeof candidate === "string" && isUsableLabel(candidate)) return candidate.trim();
    if (typeof candidate === "number" && Number.isFinite(candidate)) return String(candidate);
  }

  for (const [key, candidate] of Object.entries(sourceData)) {
    if (key === "recordId" || key.endsWith("_id") || key.endsWith("Id")) continue;
    if (typeof candidate === "string" && isUsableLabel(candidate)) return candidate.trim();
  }

  return "";
}

/** Derives short uppercase initials (e.g. "LB" for "Linen Blazer") when no image exists. */
export function extractImageInitials(alt?: string, sourceData?: JsonObject, fallback = "IMG"): string {
  const label = recordDisplayLabel(alt, sourceData);
  if (!label) return fallback;

  const words = label.match(/[\p{L}\p{N}]+/gu);
  if (!words || words.length === 0) return fallback;
  if (words.length >= 2) {
    return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase() || fallback;
  }
  return words[0]!.slice(0, 2).toUpperCase() || fallback;
}
