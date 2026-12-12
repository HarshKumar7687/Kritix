import { model, Schema, Types, type HydratedDocument } from "mongoose";

export const userRoles = ["builder", "admin"] as const;
export type UserRole = (typeof userRoles)[number];

export interface UserShape {
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  workspaces: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserShape>(
  {
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    role: { type: String, enum: userRoles, required: true, default: "builder" },
    workspaces: { type: [{ type: Schema.Types.ObjectId, ref: "Workspace" }], default: [] },
  },
  { timestamps: true, versionKey: false },
);

userSchema.index({ email: 1 }, { unique: true, name: "users_email_unique" });

export type UserDocument = HydratedDocument<UserShape>;
export const UserModel = model<UserShape>("User", userSchema);
