import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { ValueHelpConfigOption, ValueHelpType } from "@kritix/shared";

export interface AppValueHelpShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  slug: string;
  type: ValueHelpType;
  description?: string | undefined;
  options: ValueHelpConfigOption[];
  sourceEntityId?: Types.ObjectId | null | undefined;
  displayField?: string | null | undefined;
  secondaryField?: string | null | undefined;
  createdAt: Date;
  updatedAt: Date;
}

const valueHelpOptionSchema = new Schema<ValueHelpConfigOption>(
  {
    value: { type: String, required: true, trim: true, maxlength: 200 },
    label: { type: String, trim: true, maxlength: 200 },
  },
  { _id: false },
);

const appValueHelpSchema = new Schema<AppValueHelpShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, match: /^[a-z][a-z0-9_]{0,63}$/ },
    type: { type: String, enum: ["vhConfig", "vhQuery"], required: true },
    description: { type: String, trim: true, maxlength: 300 },
    options: { type: [valueHelpOptionSchema], default: [] },
    sourceEntityId: { type: Schema.Types.ObjectId, ref: "Entity", default: null },
    displayField: { type: String, default: null },
    secondaryField: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

appValueHelpSchema.index({ appId: 1, slug: 1 }, { unique: true, name: "value_helps_by_app_slug_unique" });
appValueHelpSchema.index({ appId: 1, sourceEntityId: 1 }, { name: "value_helps_by_app_source_entity" });

export type AppValueHelpDocument = HydratedDocument<AppValueHelpShape>;
export const AppValueHelpModel = model<AppValueHelpShape>("AppValueHelp", appValueHelpSchema);
