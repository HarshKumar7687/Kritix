import { Types } from "mongoose";
import type { AuthContext } from "../middleware/authenticate.js";
import { forbidden } from "../http/errors.js";

export function requireAppCreator(app: { creatorId?: Types.ObjectId | undefined }, auth: AuthContext): void {
  if (!app.creatorId || app.creatorId.toString() !== auth.userId) {
    throw forbidden("Only the creator of this app can change its design and settings.");
  }
}
