import { model, Schema, Types, type HydratedDocument } from "mongoose";

export interface AppRecordShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  entityId?: Types.ObjectId | null;
  collectionName: string;
  data: Record<string, unknown>;
  createdBy: Types.ObjectId | null;
  createdByEndUserId?: Types.ObjectId | null;
  ownerEndUserId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const appRecordSchema = new Schema<AppRecordShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    entityId: { type: Schema.Types.ObjectId, ref: "Entity", default: null },
    collectionName: {
      type: String,
      required: true,
      match: /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/,
      maxlength: 64,
    },
    data: { type: Schema.Types.Mixed, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdByEndUserId: { type: Schema.Types.ObjectId, ref: "EndUserAccount", default: null },
    ownerEndUserId: { type: Schema.Types.ObjectId, ref: "EndUserAccount", default: null },
  },
  { timestamps: true, versionKey: false, minimize: false },
);

appRecordSchema.index(
  { appId: 1, collectionName: 1, createdAt: -1 },
  { name: "records_by_app_collection_created" },
);
appRecordSchema.index(
  { appId: 1, workspaceId: 1, collectionName: 1, createdAt: -1, _id: -1 },
  { name: "records_tenant_cursor" },
);
appRecordSchema.index({ appId: 1, workspaceId: 1, collectionName: 1, _id: 1 }, { name: "records_by_app_collection_id" });
appRecordSchema.index({ appId: 1, workspaceId: 1, entityId: 1, createdAt: -1, _id: -1 }, { name: "records_by_entity_created" });
appRecordSchema.index({ appId: 1, entityId: 1, createdByEndUserId: 1 }, { name: "records_by_entity_end_user_creator" });
appRecordSchema.index({ appId: 1, entityId: 1, ownerEndUserId: 1 }, { name: "records_by_entity_end_user_owner" });

export type AppRecordDocument = HydratedDocument<AppRecordShape>;
export const AppRecordModel = model<AppRecordShape>("AppRecord", appRecordSchema);
