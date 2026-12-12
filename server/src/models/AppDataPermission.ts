import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { EntityQueryFilter } from "@kritix/shared";

export interface AppDataPermissionShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  roleId: Types.ObjectId;
  entityId: Types.ObjectId;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  ownRecordsOnly: boolean;
  ownerField?: string | undefined;
  readFields: string[];
  writeFields: string[];
  recordFilters: EntityQueryFilter[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const appDataPermissionSchema = new Schema<AppDataPermissionShape>({
  appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  roleId: { type: Schema.Types.ObjectId, ref: "AppRole", required: true },
  entityId: { type: Schema.Types.ObjectId, ref: "Entity", required: true },
  canRead: { type: Boolean, required: true, default: false },
  canCreate: { type: Boolean, required: true, default: false },
  canUpdate: { type: Boolean, required: true, default: false },
  canDelete: { type: Boolean, required: true, default: false },
  ownRecordsOnly: { type: Boolean, required: true, default: false },
  ownerField: { type: String, required: false },
  readFields: { type: [String], required: true, default: [] },
  writeFields: { type: [String], required: true, default: [] },
  recordFilters: { type: Schema.Types.Mixed, required: true, default: [] },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true, versionKey: false });

appDataPermissionSchema.index({ appId: 1, roleId: 1, entityId: 1 }, { unique: true, name: "data_permission_by_role_entity" });
appDataPermissionSchema.index({ workspaceId: 1, appId: 1, entityId: 1 }, { name: "data_permissions_by_entity" });

export type AppDataPermissionDocument = HydratedDocument<AppDataPermissionShape>;
export const AppDataPermissionModel = model<AppDataPermissionShape>("AppDataPermission", appDataPermissionSchema);
