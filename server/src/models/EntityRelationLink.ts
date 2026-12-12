import { model, Schema, Types, type HydratedDocument } from "mongoose";

export interface EntityRelationLinkShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  relationshipId: Types.ObjectId;
  sourceRecordId: Types.ObjectId;
  targetRecordId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const entityRelationLinkSchema = new Schema<EntityRelationLinkShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    relationshipId: { type: Schema.Types.ObjectId, ref: "EntityRelationship", required: true },
    sourceRecordId: { type: Schema.Types.ObjectId, ref: "AppRecord", required: true },
    targetRecordId: { type: Schema.Types.ObjectId, ref: "AppRecord", required: true },
  },
  { timestamps: true, versionKey: false },
);

entityRelationLinkSchema.index({ appId: 1, relationshipId: 1, sourceRecordId: 1, targetRecordId: 1 }, { unique: true, name: "relation_links_unique" });
entityRelationLinkSchema.index({ appId: 1, relationshipId: 1, sourceRecordId: 1 }, { name: "relation_links_source" });
entityRelationLinkSchema.index({ appId: 1, relationshipId: 1, targetRecordId: 1 }, { name: "relation_links_target" });

export type EntityRelationLinkDocument = HydratedDocument<EntityRelationLinkShape>;
export const EntityRelationLinkModel = model<EntityRelationLinkShape>("EntityRelationLink", entityRelationLinkSchema);
