import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { ComponentNode } from "@kritix/shared";

export interface AppReusableComponentShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  node: ComponentNode;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const reusableComponentSchema = new Schema<AppReusableComponentShape>({
  appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  node: { type: Schema.Types.Mixed, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true, versionKey: false });

reusableComponentSchema.index({ appId: 1, name: 1 }, { unique: true, name: "reusable_component_name_by_app" });
reusableComponentSchema.index({ workspaceId: 1, appId: 1, updatedAt: -1 }, { name: "reusable_components_by_app" });

export type AppReusableComponentDocument = HydratedDocument<AppReusableComponentShape>;
export const AppReusableComponentModel = model<AppReusableComponentShape>("AppReusableComponent", reusableComponentSchema);
