import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { AppWorkflowActionDefinition } from "@kritix/shared";

export interface AppWorkflowShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  enabled: boolean;
  trigger: { entityId: Types.ObjectId; event: "created" | "updated" | "deleted" };
  actions: AppWorkflowActionDefinition[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const appWorkflowSchema = new Schema<AppWorkflowShape>({
  appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  enabled: { type: Boolean, required: true, default: true },
  trigger: { type: Schema.Types.Mixed, required: true },
  actions: { type: Schema.Types.Mixed, required: true, default: [] },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true, versionKey: false });

appWorkflowSchema.index({ appId: 1, "trigger.entityId": 1, "trigger.event": 1, enabled: 1 }, { name: "workflows_by_entity_event" });
appWorkflowSchema.index({ workspaceId: 1, appId: 1, updatedAt: -1 }, { name: "workflows_by_app" });

export type AppWorkflowDocument = HydratedDocument<AppWorkflowShape>;
export const AppWorkflowModel = model<AppWorkflowShape>("AppWorkflow", appWorkflowSchema);
