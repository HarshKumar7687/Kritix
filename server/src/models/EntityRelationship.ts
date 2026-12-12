import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { RelationshipType } from "@kritix/shared";

export interface EntityRelationshipShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  sourceEntityId: Types.ObjectId;
  targetEntityId: Types.ObjectId;
  type: RelationshipType;
  fieldName: string;
  inverseFieldName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const entityRelationshipSchema = new Schema<EntityRelationshipShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    sourceEntityId: { type: Schema.Types.ObjectId, ref: "Entity", required: true },
    targetEntityId: { type: Schema.Types.ObjectId, ref: "Entity", required: true },
    type: { type: String, enum: ["one-to-one", "one-to-many", "many-to-many"], required: true },
    fieldName: { type: String, required: true, match: /^[A-Za-z][A-Za-z0-9_]{0,63}$/ },
    inverseFieldName: { type: String, match: /^[A-Za-z][A-Za-z0-9_]{0,63}$/ },
  },
  { timestamps: true, versionKey: false },
);

entityRelationshipSchema.index({ appId: 1, sourceEntityId: 1, fieldName: 1 }, { unique: true, name: "relationships_source_field_unique" });
entityRelationshipSchema.index({ appId: 1, targetEntityId: 1 }, { name: "relationships_by_target" });

export type EntityRelationshipDocument = HydratedDocument<EntityRelationshipShape>;
export const EntityRelationshipModel = model<EntityRelationshipShape>("EntityRelationship", entityRelationshipSchema);
