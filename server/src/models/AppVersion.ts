import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { AppAst, AppPage, ThemePreset } from "@kritix/shared";

export type AppVersionAction = "initial" | "edit" | "publish" | "unpublish" | "restore";

export interface AppVersionShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  version: number;
  name: string;
  activeTheme: ThemePreset;
  ast: AppAst;
  pages: AppPage[];
  isPublished: boolean;
  action: AppVersionAction;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
}

const appVersionSchema = new Schema<AppVersionShape>({
  appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  version: { type: Number, required: true, min: 1 },
  name: { type: String, required: true, maxlength: 120 },
  activeTheme: { type: String, required: true },
  ast: { type: Schema.Types.Mixed, required: true },
  pages: { type: Schema.Types.Mixed, required: true },
  isPublished: { type: Boolean, required: true },
  action: { type: String, enum: ["initial", "edit", "publish", "unpublish", "restore"], required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, minimize: false });

appVersionSchema.index({ appId: 1, version: 1 }, { unique: true, name: "app_version_unique" });
appVersionSchema.index({ workspaceId: 1, appId: 1, createdAt: -1 }, { name: "app_versions_recent" });

export type AppVersionDocument = HydratedDocument<AppVersionShape>;
export const AppVersionModel = model<AppVersionShape>("AppVersion", appVersionSchema);
