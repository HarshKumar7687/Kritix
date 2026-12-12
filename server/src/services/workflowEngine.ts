import { Types } from "mongoose";
import type { AppNotificationDefinition, AppWorkflowActionDefinition, EntityFieldDefinition, JsonObject } from "@kritix/shared";
import { AppWorkflowModel } from "../models/AppWorkflow.js";
import { EndUserAccountModel } from "../models/EndUserAccount.js";
import { createInAppNotifications } from "./appNotifications.js";
import { resolveRecordOwnerEndUserIds } from "./runtimeDataOwnership.js";
import { performIntegrationRequest } from "./restIntegrations.js";

type WorkflowEvent = "created" | "updated" | "deleted";

function templateValue(
  value: unknown,
  record: Record<string, unknown>,
  recordId: string,
  event: WorkflowEvent,
  actor?: { name: string; email: string } | null,
): unknown {
  if (value instanceof Types.ObjectId) return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const exact = value.match(/^\{\{\s*(recordId|event|actor\.name|actor\.email|record\.[A-Za-z][A-Za-z0-9_]*)\s*\}\}$/);
    if (exact) {
      if (exact[1] === "recordId") return recordId;
      if (exact[1] === "event") return event;
      if (exact[1] === "actor.name") return actor?.name ?? "";
      if (exact[1] === "actor.email") return actor?.email ?? "";
      return record[exact[1]!.slice("record.".length)] ?? null;
    }
    return value.replace(/\{\{\s*(recordId|event|actor\.name|actor\.email|record\.[A-Za-z][A-Za-z0-9_]*)\s*\}\}/g, (_token, key: string) => {
      const resolved = key === "recordId"
        ? recordId
        : key === "event"
          ? event
          : key === "actor.name"
            ? actor?.name
            : key === "actor.email"
              ? actor?.email
              : record[key.slice("record.".length)];
      return typeof resolved === "string" || typeof resolved === "number" || typeof resolved === "boolean" ? String(resolved) : resolved === undefined || resolved === null ? "" : JSON.stringify(resolved);
    });
  }
  if (Array.isArray(value)) return value.map((item) => templateValue(item, record, recordId, event, actor));
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, templateValue(item, record, recordId, event, actor)]));
  return value;
}

export function formatNotificationText(
  template: string,
  record: Record<string, unknown>,
  recordId: string,
  event: WorkflowEvent,
  actor?: { name: string; email: string } | null,
): string {
  const rendered = templateValue(template, record, recordId, event, actor ?? { name: "Administrator", email: "" });
  if (rendered === null || rendered === undefined) return "";
  if (typeof rendered === "string") return rendered.trim();
  if (typeof rendered === "number" || typeof rendered === "boolean") return String(rendered);
  return JSON.stringify(rendered);
}

export async function runEntityWorkflows(input: {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  entityId: Types.ObjectId;
  entityName?: string;
  fields?: EntityFieldDefinition[];
  event: WorkflowEvent;
  recordId: Types.ObjectId;
  record: Record<string, unknown>;
  actorAccount?: { _id: Types.ObjectId; name: string; email: string } | null;
  ownerEndUserId?: Types.ObjectId | null;
  createdByEndUserId?: Types.ObjectId | null;
}): Promise<{ errors: string[]; actorNotifications: AppNotificationDefinition[] }> {
  const workflowResult: unknown = await AppWorkflowModel.find({
    appId: input.appId,
    workspaceId: input.workspaceId,
    "trigger.entityId": { $in: [input.entityId, input.entityId.toString()] },
    "trigger.event": input.event,
    enabled: true,
  }).sort({ createdAt: 1 }).limit(20).lean();
  const workflows = workflowResult as Array<{ name: string; actions: unknown }>;
  const actorNotifications: AppNotificationDefinition[] = [];
  const results = await Promise.all(workflows.map(async (workflow): Promise<string | null> => {
    try {
      const actions = Array.isArray(workflow.actions) ? (workflow.actions as AppWorkflowActionDefinition[]) : [];
      for (const action of actions) {
        if (action.type === "inAppNotification") {
          const title = formatNotificationText(action.title, input.record, input.recordId.toString(), input.event, input.actorAccount) || "Notification";
          const message = formatNotificationText(action.message, input.record, input.recordId.toString(), input.event, input.actorAccount) || `${input.entityName ?? "Record"} ${input.event}.`;
          const recipientIds: Types.ObjectId[] = [];
          if (action.recipientMode === "actor" || action.recipientMode === "actorAndOwner") {
            if (input.actorAccount) recipientIds.push(input.actorAccount._id);
          }
          if (action.recipientMode === "recordOwner" || action.recipientMode === "actorAndOwner") {
            const ownerIds = await resolveRecordOwnerEndUserIds({
              appId: input.appId,
              workspaceId: input.workspaceId,
              fields: input.fields ?? [],
              recordData: input.record,
              ...(input.ownerEndUserId !== undefined ? { ownerEndUserId: input.ownerEndUserId } : {}),
              ...(input.createdByEndUserId !== undefined ? { createdByEndUserId: input.createdByEndUserId } : {}),
            });
            recipientIds.push(...ownerIds);
          }
          if (action.recipientMode === "role" && action.roleId) {
            const accounts = await EndUserAccountModel.find({
              appId: input.appId,
              workspaceId: input.workspaceId,
              isActive: true,
              roleIds: new Types.ObjectId(action.roleId),
            }).select("_id").limit(500).lean();
            recipientIds.push(...accounts.map((account) => account._id));
          }
          if (action.recipientMode === "allUsers") {
            const accounts = await EndUserAccountModel.find({
              appId: input.appId,
              workspaceId: input.workspaceId,
              isActive: true,
            }).select("_id").limit(500).lean();
            recipientIds.push(...accounts.map((account) => account._id));
          }
          const created = await createInAppNotifications({
            appId: input.appId,
            workspaceId: input.workspaceId,
            recipientIds,
            title,
            message,
            kind: action.kind ?? "info",
            ...(input.entityName ? { entityName: input.entityName } : {}),
            action: input.event,
            recordId: input.recordId,
          });
          if (input.actorAccount) {
            const actorId = input.actorAccount._id.toString();
            actorNotifications.push(...created.filter((item) => item.recipientEndUserId === actorId));
          }
          continue;
        }
        const path = templateValue(action.path, input.record, input.recordId.toString(), input.event, input.actorAccount);
        const body = action.body ? templateValue(action.body, input.record, input.recordId.toString(), input.event, input.actorAccount) as JsonObject : undefined;
        if (typeof path !== "string") throw new Error("Invalid workflow URL path.");
        const result = await performIntegrationRequest({
          appId: input.appId,
          workspaceId: input.workspaceId,
          integrationId: new Types.ObjectId(action.integrationId),
          method: action.method,
          path,
          ...(body ? { body } : {}),
        });
        if (result.status < 200 || result.status >= 300) throw new Error(`HTTP ${result.status}`);
      }
      return null;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Request failed";
      return `${workflow.name}: ${detail}`;
    }
  }));
  return { errors: results.filter((result): result is string => result !== null), actorNotifications };
}
