import { model, Schema, Types, type HydratedDocument } from "mongoose";

export interface EndUserAccountShape {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  roleIds: Types.ObjectId[];
  isActive: boolean;
  passwordChangedAt: Date | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const endUserAccountSchema = new Schema<EndUserAccountShape>(
  {
    appId: { type: Schema.Types.ObjectId, ref: "App", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    roleIds: { type: [{ type: Schema.Types.ObjectId, ref: "AppRole" }], default: [] },
    isActive: { type: Boolean, required: true, default: true },
    passwordChangedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

endUserAccountSchema.index({ appId: 1, email: 1 }, { unique: true, name: "end_users_email_by_app_unique" });
endUserAccountSchema.index({ workspaceId: 1, appId: 1, createdAt: -1 }, { name: "end_users_by_app" });
endUserAccountSchema.index({ appId: 1, roleIds: 1, isActive: 1 }, { name: "end_users_by_role" });

export type EndUserAccountDocument = HydratedDocument<EndUserAccountShape>;
export const EndUserAccountModel = model<EndUserAccountShape>("EndUserAccount", endUserAccountSchema);
