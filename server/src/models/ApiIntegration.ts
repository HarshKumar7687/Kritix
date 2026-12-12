import { model, Schema, Types, type HydratedDocument } from "mongoose";
import type { ApiIntegrationAuthType } from "@kritix/shared";

export interface ApiIntegrationShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  baseUrl: string;
  authType: ApiIntegrationAuthType;
  headerName: string | null;
  secretCiphertext: string | null;
  secretIv: string | null;
  secretTag: string | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const apiIntegrationSchema = new Schema<ApiIntegrationShape>({
  appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
  workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  baseUrl: { type: String, required: true, maxlength: 2048 },
  authType: { type: String, enum: ["none", "bearer", "apiKey"], required: true },
  headerName: { type: String, default: null, maxlength: 80 },
  secretCiphertext: { type: String, default: null, select: false },
  secretIv: { type: String, default: null, select: false },
  secretTag: { type: String, default: null, select: false },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true, versionKey: false });

apiIntegrationSchema.index({ appId: 1, name: 1 }, { unique: true, name: "integration_name_by_app" });
apiIntegrationSchema.index({ workspaceId: 1, appId: 1, updatedAt: -1 }, { name: "integrations_by_app" });

export type ApiIntegrationDocument = HydratedDocument<ApiIntegrationShape>;
export const ApiIntegrationModel = model<ApiIntegrationShape>("ApiIntegration", apiIntegrationSchema);
