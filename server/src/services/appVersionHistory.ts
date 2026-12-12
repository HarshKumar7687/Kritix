import { Types } from "mongoose";
import { defaultAppPages, type AppPage } from "@kritix/shared";
import { AppVersionModel, type AppVersionAction } from "../models/AppVersion.js";
import type { AppDocument } from "../models/App.js";

export async function saveAppVersionSnapshot(app: AppDocument, actorId: string | null, action: AppVersionAction): Promise<void> {
  try {
    await AppVersionModel.updateOne(
      { appId: app._id, version: app.version },
      { $setOnInsert: {
        appId: app._id,
        workspaceId: app.workspaceId,
        version: app.version,
        name: app.name,
        activeTheme: app.activeTheme,
        ast: app.ast,
        pages: Array.isArray(app.pages) ? app.pages as AppPage[] : defaultAppPages(app.ast),
        isPublished: app.isPublished,
        action,
        createdBy: actorId ? new Types.ObjectId(actorId) : null,
      } },
      { upsert: true },
    );
    const expired = await AppVersionModel.find({ appId: app._id }).sort({ version: -1 }).skip(100).select("_id").lean();
    if (expired.length) await AppVersionModel.deleteMany({ appId: app._id, _id: { $in: expired.map((item) => item._id) } });
  } catch (error) {
    if (!(typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000)) throw error;
  }
}
