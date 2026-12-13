import { model, Schema, Types, type HydratedDocument } from "mongoose";
import { defaultAppPages, emptyAppAst, themePresets, type AppAst, type ThemePreset } from "@kritix/shared";

export interface AppShape {
  workspaceId: Types.ObjectId;
  creatorId?: Types.ObjectId | undefined;
  name: string;
  slug: string;
  activeTheme: ThemePreset;
  version: number;
  ast: AppAst;
  pages?: unknown;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const appSchema = new Schema<AppShape>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    creatorId: { type: Schema.Types.ObjectId, ref: "User", required: false },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, trim: true, minlength: 1, maxlength: 63 },
    activeTheme: { type: String, enum: themePresets, required: true, default: "frosted-glass" },
    version: { type: Number, required: true, min: 1, default: 1 },
    ast: { type: Schema.Types.Mixed, required: true, default: emptyAppAst },
    pages: { type: Schema.Types.Mixed, required: true, default: defaultAppPages },
    isPublished: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, versionKey: false, minimize: false },
);

appSchema.index({ slug: 1 }, { unique: true, name: "apps_slug_unique" });
appSchema.index({ workspaceId: 1, updatedAt: -1 }, { name: "apps_by_workspace" });
appSchema.index({ workspaceId: 1, creatorId: 1 }, { name: "apps_by_creator" });

export type AppDocument = HydratedDocument<AppShape>;
export const AppModel = model<AppShape>("App", appSchema);
