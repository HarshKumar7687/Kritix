import type { AppNotificationDefinition, DataActionConfiguration, JsonObject, JsonValue } from "@kritix/shared";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function collectFormValues(form: HTMLFormElement | null): JsonObject {
  if (!form) return {};
  const values: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
  for (const [name, value] of new FormData(form).entries()) {
    if (typeof value !== "string") continue;
    const existing = values[name];
    if (existing === undefined) values[name] = value;
    else if (Array.isArray(existing)) values[name] = [...existing, value];
    else values[name] = [existing, value];
  }
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name]')) {
    if (!input.checked && !Object.hasOwn(values, input.name)) values[input.name] = false;
  }
  return values;
}

function resolveRecordId(action: DataActionConfiguration, dataContext: JsonObject | undefined): string | undefined {
  const configured = action.recordId;
  const source = configured?.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, path: string) => {
    let current: JsonValue | undefined = dataContext;
    for (const segment of path.split(".")) {
      if (typeof current !== "object" || current === null || Array.isArray(current)) return "";
      current = Object.hasOwn(current, segment) ? current[segment] : undefined;
    }
    return current === undefined || current === null ? "" : String(current);
  }).trim();
  const value = source || (typeof dataContext?.recordId === "string" ? dataContext.recordId : undefined);
  return value && /^[a-f\d]{24}$/i.test(value) ? value : undefined;
}

export interface RuntimeActionResult {
  notifications: AppNotificationDefinition[];
  workflowWarnings: string[];
}

export async function submitRuntimeAction(
  appSlug: string,
  action: DataActionConfiguration,
  data: JsonObject,
  token: string | null,
  dataContext?: JsonObject | undefined,
): Promise<RuntimeActionResult> {
  const recordId = action.action === "create" ? undefined : resolveRecordId(action, dataContext);
  if (action.action !== "create" && !recordId) throw new Error("This action needs a valid record id. Bind it to a record or set a record id in the inspector.");
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`/api/runtime/${encodeURIComponent(appSlug)}/entities/${encodeURIComponent(action.entityName)}/actions`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: action.action, ...(recordId ? { recordId } : {}), data }),
    });
  } catch {
    throw new Error("The data service could not be reached.");
  }
  const payload: unknown = await response.json().catch(() => undefined);
  if (response.ok) {
    const dataObj = isObject(payload) && isObject(payload.data) ? payload.data : undefined;
    const notifications = dataObj && Array.isArray(dataObj.notifications)
      ? dataObj.notifications as AppNotificationDefinition[]
      : [];
    const workflowWarnings = dataObj && Array.isArray(dataObj.workflowWarnings)
      ? dataObj.workflowWarnings.filter((item): item is string => typeof item === "string")
      : [];
    return { notifications, workflowWarnings };
  }
  const error = isObject(payload) && isObject(payload.error) && typeof payload.error.message === "string"
    ? payload.error.message
    : `The data service returned HTTP ${response.status}.`;
  throw new Error(error);
}
