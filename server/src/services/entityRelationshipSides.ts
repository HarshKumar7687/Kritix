import { Types } from "mongoose";
import type { EntityRelationLinkShape } from "../models/EntityRelationLink.js";

type RelationshipEndpoints = {
  sourceEntityId: Types.ObjectId;
  targetEntityId: Types.ObjectId;
  fieldName: string;
  inverseFieldName?: string;
};

export type EntityRelationshipSide = {
  sourceSide: boolean;
  fieldName: string;
  relatedEntityId: Types.ObjectId;
};

export function relationshipSidesForEntity(relationship: RelationshipEndpoints, entityId: Types.ObjectId): EntityRelationshipSide[] {
  const isSource = relationship.sourceEntityId.equals(entityId);
  const isTarget = relationship.targetEntityId.equals(entityId);
  const sides: EntityRelationshipSide[] = [];
  if (isSource) sides.push({ sourceSide: true, fieldName: relationship.fieldName, relatedEntityId: relationship.targetEntityId });
  if (isTarget && relationship.inverseFieldName) {
    sides.push({ sourceSide: false, fieldName: relationship.inverseFieldName, relatedEntityId: relationship.sourceEntityId });
  }
  return sides;
}

export function relationLinkDocuments(
  appId: Types.ObjectId,
  workspaceId: Types.ObjectId,
  relationshipId: Types.ObjectId,
  sourceRecordId: Types.ObjectId,
  targetRecordIds: Types.ObjectId[],
): Array<Pick<EntityRelationLinkShape, "appId" | "workspaceId" | "relationshipId" | "sourceRecordId" | "targetRecordId">> {
  return targetRecordIds.map((targetRecordId) => ({ appId, workspaceId, relationshipId, sourceRecordId, targetRecordId }));
}
