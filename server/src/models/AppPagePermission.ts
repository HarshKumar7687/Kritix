import { model, Schema, Types, type HydratedDocument } from "mongoose";

export interface AppPagePermissionShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  roleId: Types.ObjectId;
  pageId: string;
  canView: boolean;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const appPagePermissionSchema = new Schema<AppPagePermissionShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    roleId: { type: Schema.Types.ObjectId, ref: "AppRole", required: true },
    pageId: { type: String, required: true, match: /^[A-Za-z0-9_-]{1,64}$/ },
    canView: { type: Boolean, required: true, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

appPagePermissionSchema.index({ appId: 1, roleId: 1, pageId: 1 }, { unique: true, name: "app_page_permission_unique" });
appPagePermissionSchema.index({ workspaceId: 1, appId: 1, roleId: 1, canView: 1 }, { name: "app_page_permissions_by_role" });
appPagePermissionSchema.index({ appId: 1, pageId: 1 }, { name: "app_page_permissions_by_page" });

export type AppPagePermissionDocument = HydratedDocument<AppPagePermissionShape>;
export const AppPagePermissionModel = model<AppPagePermissionShape>("AppPagePermission", appPagePermissionSchema);
