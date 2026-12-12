import { Types } from "mongoose";
import type { AppNotificationDefinition, EntityFieldDefinition, NotificationKind } from "@kritix/shared";
import { AppNotificationModel, type AppNotificationShape } from "../models/AppNotification.js";
import { resolveRecordOwnerEndUserIds } from "./runtimeDataOwnership.js";

export function notificationView(notification: AppNotificationShape & { _id: Types.ObjectId }): AppNotificationDefinition {
  return {
    id: notification._id.toString(),
    appId: notification.appId.toString(),
    recipientEndUserId: notification.recipientEndUserId.toString(),
    title: notification.title,
    message: notification.message,
    kind: notification.kind,
    ...(notification.entityName ? { entityName: notification.entityName } : {}),
    ...(notification.action ? { action: notification.action } : {}),
    ...(notification.recordId ? { recordId: notification.recordId.toString() } : {}),
    isRead: notification.isRead,
    ...(notification.readAt ? { readAt: notification.readAt.toISOString() } : {}),
    createdAt: notification.createdAt.toISOString(),
  };
}

export function recordDisplayLabel(fields: EntityFieldDefinition[], data: Record<string, unknown>): string {
  const preferredKeys = ["name", "full_name", "title", "label", "email"];
  for (const key of preferredKeys) {
    const match = Object.entries(data).find(([fieldKey, value]) => fieldKey.toLowerCase() === key && typeof value === "string" && value.trim());
    if (match && typeof match[1] === "string") return match[1].trim();
  }
  const primaryKey = fields.find((field) => field.primaryKey);
  if (primaryKey) {
    const value = data[primaryKey.name];
    if (typeof value === "string" || typeof value === "number") return String(value);
  }
  return "record";
}

export async function createInAppNotifications(input: {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  recipientIds: Types.ObjectId[];
  title: string;
  message: string;
  kind?: NotificationKind;
  entityName?: string;
  action?: "created" | "updated" | "deleted";
  recordId?: Types.ObjectId | null;
}): Promise<AppNotificationDefinition[]> {
  const uniqueRecipients = [...new Map(input.recipientIds.map((id) => [id.toString(), id])).values()];
  if (uniqueRecipients.length === 0) return [];

  const docs = await AppNotificationModel.insertMany(
    uniqueRecipients.map((recipientEndUserId) => ({
      appId: input.appId,
      workspaceId: input.workspaceId,
      recipientEndUserId,
      title: input.title.slice(0, 120),
      message: input.message.slice(0, 500),
      kind: input.kind ?? "info",
      ...(input.entityName ? { entityName: input.entityName.slice(0, 80) } : {}),
      ...(input.action ? { action: input.action } : {}),
      ...(input.recordId ? { recordId: input.recordId } : {}),
      isRead: false,
      readAt: null,
    })),
    { ordered: false },
  );

  return docs.map((doc) => notificationView(doc as unknown as AppNotificationShape & { _id: Types.ObjectId }));
}

export async function emitRecordChangeNotifications(input: {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  entityName: string;
  fields: EntityFieldDefinition[];
  action: "created" | "updated" | "deleted";
  recordId: Types.ObjectId;
  recordData: Record<string, unknown>;
  actorAccount?: { _id: Types.ObjectId; name: string } | null;
  ownerEndUserId?: Types.ObjectId | null;
  createdByEndUserId?: Types.ObjectId | null;
}): Promise<AppNotificationDefinition[]> {
  const label = recordDisplayLabel(input.fields, input.recordData);
  const createdNotifications: AppNotificationDefinition[] = [];
  const actorIdStr = input.actorAccount?._id.toString();

  if (input.actorAccount) {
    const verb = input.action === "created" ? "created" : input.action === "updated" ? "updated" : "deleted";
    const actorTitle = `${input.entityName} ${verb}`;
    const actorMessage = input.action === "deleted"
      ? `You deleted “${label}” from ${input.entityName}.`
      : `You ${verb} “${label}” in ${input.entityName}.`;
    const [actorNotif] = await createInAppNotifications({
      appId: input.appId,
      workspaceId: input.workspaceId,
      recipientIds: [input.actorAccount._id],
      title: actorTitle,
      message: actorMessage,
      kind: input.action === "deleted" ? "warning" : "success",
      entityName: input.entityName,
      action: input.action,
      recordId: input.recordId,
    });
    if (actorNotif) createdNotifications.push(actorNotif);
  }

  const ownerIds = await resolveRecordOwnerEndUserIds({
    appId: input.appId,
    workspaceId: input.workspaceId,
    fields: input.fields,
    recordData: input.recordData,
    ...(input.ownerEndUserId !== undefined ? { ownerEndUserId: input.ownerEndUserId } : {}),
    ...(input.createdByEndUserId !== undefined ? { createdByEndUserId: input.createdByEndUserId } : {}),
  });

  const otherOwners = ownerIds.filter((id) => id.toString() !== actorIdStr);
  if (otherOwners.length > 0) {
    const verb = input.action === "created" ? "created" : input.action === "updated" ? "updated" : "deleted";
    const actorLabel = input.actorAccount ? input.actorAccount.name : "an administrator";
    await createInAppNotifications({
      appId: input.appId,
      workspaceId: input.workspaceId,
      recipientIds: otherOwners,
      title: `Your ${input.entityName} record was ${verb}`,
      message: `“${label}” in ${input.entityName} was ${verb} by ${actorLabel}.`,
      kind: input.action === "deleted" ? "warning" : "info",
      entityName: input.entityName,
      action: input.action,
      recordId: input.recordId,
    });
  }

  return createdNotifications;
}
