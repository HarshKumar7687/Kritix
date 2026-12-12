import { model, Schema, Types, type HydratedDocument } from "mongoose";

export interface AppRoleShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  slug: string;
  description?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const appRoleSchema = new Schema<AppRoleShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, match: /^[a-z][a-z0-9_-]{0,63}$/ },
    description: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

appRoleSchema.index({ appId: 1, slug: 1 }, { unique: true, name: "app_roles_slug_unique" });
appRoleSchema.index({ workspaceId: 1, appId: 1, createdAt: -1 }, { name: "app_roles_by_app" });

export type AppRoleDocument = HydratedDocument<AppRoleShape>;
export const AppRoleModel = model<AppRoleShape>("AppRole", appRoleSchema);
