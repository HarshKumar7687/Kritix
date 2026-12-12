import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { NotificationKind } from "@kritix/shared";

export interface AppNotificationShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  recipientEndUserId: Types.ObjectId;
  title: string;
  message: string;
  kind: NotificationKind;
  entityName?: string | undefined;
  action?: "created" | "updated" | "deleted" | undefined;
  recordId?: Types.ObjectId | null;
  isRead: boolean;
  readAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const appNotificationSchema = new Schema<AppNotificationShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    recipientEndUserId: { type: Schema.Types.ObjectId, ref: "EndUserAccount", required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    kind: { type: String, enum: ["info", "success", "warning"], required: true, default: "info" },
    entityName: { type: String, required: false, maxlength: 80 },
    action: { type: String, enum: ["created", "updated", "deleted"], required: false },
    recordId: { type: Schema.Types.ObjectId, default: null },
    isRead: { type: Boolean, required: true, default: false },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

appNotificationSchema.index(
  { appId: 1, recipientEndUserId: 1, isRead: 1, createdAt: -1 },
  { name: "notifications_by_recipient_unread" },
);

export type AppNotificationDocument = HydratedDocument<AppNotificationShape>;
export const AppNotificationModel = model<AppNotificationShape>("AppNotification", appNotificationSchema);
