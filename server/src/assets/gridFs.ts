import mongoose from "mongoose";
import { HttpError } from "../http/errors.js";

export const supportedImageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;
export const supportedFileTypes = ["application/pdf", "text/plain", "text/csv", "application/json", "application/zip"] as const;

export function getAppAssetsBucket() {
  const database = mongoose.connection.db;
  if (!database) throw new HttpError(503, "DATABASE_UNAVAILABLE", "Image storage is not ready. Try again shortly.");
  return new mongoose.mongo.GridFSBucket(database, { bucketName: "appAssets" });
}
