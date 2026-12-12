import { model, Schema, Types, type HydratedDocument } from "mongoose";

export const workspaceRoles = ["owner", "admin", "editor", "viewer"] as const;
export type WorkspaceRole = (typeof workspaceRoles)[number];
export const planTiers = ["free", "pro", "business", "enterprise"] as const;
export type PlanTier = (typeof planTiers)[number];

export interface WorkspaceMember {
  userId: Types.ObjectId;
  role: WorkspaceRole;
  joinedAt: Date;
}

export interface WorkspaceShape {
  name: string;
  ownerId: Types.ObjectId;
  members: WorkspaceMember[];
  planTier: PlanTier;
  createdAt: Date;
  updatedAt: Date;
}

const workspaceMemberSchema = new Schema<WorkspaceMember>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: workspaceRoles, required: true },
    joinedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const workspaceSchema = new Schema<WorkspaceShape>(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    members: { type: [workspaceMemberSchema], default: [] },
    planTier: { type: String, enum: planTiers, required: true, default: "free" },
  },
  { timestamps: true, versionKey: false },
);

workspaceSchema.index({ ownerId: 1, createdAt: -1 }, { name: "workspaces_by_owner" });
workspaceSchema.index({ "members.userId": 1 }, { name: "workspaces_by_member" });

export type WorkspaceDocument = HydratedDocument<WorkspaceShape>;
export const WorkspaceModel = model<WorkspaceShape>("Workspace", workspaceSchema);
