import { model, Schema, Types, type HydratedDocument } from "mongoose";

export interface EntityAutoNumberCounterShape {
  appId: Types.ObjectId;
  entityId: Types.ObjectId;
  fieldId: string;
  value: number;
  createdAt: Date;
  updatedAt: Date;
}

const entityAutoNumberCounterSchema = new Schema<EntityAutoNumberCounterShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    entityId: { type: Schema.Types.ObjectId, ref: "Entity", required: true },
    fieldId: { type: String, required: true },
    value: { type: Number, required: true },
  },
  { timestamps: true, versionKey: false },
);

entityAutoNumberCounterSchema.index({ appId: 1, entityId: 1, fieldId: 1 }, { unique: true, name: "entity_auto_number_counter_unique" });

export type EntityAutoNumberCounterDocument = HydratedDocument<EntityAutoNumberCounterShape>;
export const EntityAutoNumberCounterModel = model<EntityAutoNumberCounterShape>("EntityAutoNumberCounter", entityAutoNumberCounterSchema);
