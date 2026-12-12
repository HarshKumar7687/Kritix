import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { EntityFieldDefinition } from "@kritix/shared";

export interface EntityShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  slug: string;
  fields: EntityFieldDefinition[];
  createdAt: Date;
  updatedAt: Date;
}

const entitySchema = new Schema<EntityShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, match: /^[a-z][a-z0-9_]{0,63}$/ },
    fields: { type: Schema.Types.Mixed, required: true, default: [] },
  },
  { timestamps: true, versionKey: false },
);

entitySchema.index({ appId: 1, slug: 1 }, { unique: true, name: "entities_by_app_slug_unique" });
entitySchema.index({ appId: 1, updatedAt: -1 }, { name: "entities_by_app_updated" });

export type EntityDocument = HydratedDocument<EntityShape>;
export const EntityModel = model<EntityShape>("Entity", entitySchema);
