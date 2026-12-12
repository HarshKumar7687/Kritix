import { Router, type NextFunction, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { asyncHandler } from "../http/asyncHandler.js";
import { notFound } from "../http/errors.js";
import { parseInput } from "../http/validation.js";
import { getAppAssetsBucket, supportedFileTypes, supportedImageTypes } from "../assets/gridFs.js";

const router = Router();
const assetParamsSchema = z.object({ assetId: z.string().regex(/^[a-f\d]{24}$/i) }).strict();
const supportedImageTypeSchema = z.enum(supportedImageTypes);
const supportedFileTypeSchema = z.enum(supportedFileTypes);

router.get(
  "/:assetId/download",
  asyncHandler(async (request, response, next: NextFunction) => {
    const { assetId } = parseInput(assetParamsSchema, request.params);
    const objectId = new mongoose.mongo.ObjectId(assetId);
    const bucket = getAppAssetsBucket();
    const [file] = await bucket.find({ _id: objectId, "metadata.kind": "file" }).limit(1).toArray();
    if (!file) throw notFound("File not found.");
    const contentType = file.metadata && typeof file.metadata.contentType === "string"
      ? supportedFileTypeSchema.safeParse(file.metadata.contentType)
      : undefined;
    if (!contentType?.success) throw notFound("File not found.");
    const rawName = typeof file.metadata?.filename === "string" ? file.metadata.filename : "download";
    const filename = rawName.replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(0, 180) || "download";
    response.status(200).set({
      "Content-Type": contentType.data,
      "Content-Length": String(file.length),
      "Cache-Control": "private, max-age=300",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    const download = bucket.openDownloadStream(objectId);
    download.once("error", (error: Error) => {
      if (response.headersSent || response.destroyed) response.destroy(error);
      else next(error);
    });
    download.pipe(response);
  }),
);

router.get(
  "/:assetId",
  asyncHandler(async (request, response, next: NextFunction) => {
    const { assetId } = parseInput(assetParamsSchema, request.params);
    const objectId = new mongoose.mongo.ObjectId(assetId);
    const bucket = getAppAssetsBucket();
    const [file] = await bucket.find({ _id: objectId }).limit(1).toArray();
    if (!file) throw notFound("Image not found.");

    const metadata = file.metadata;
    const contentType = metadata && typeof metadata.contentType === "string"
      ? supportedImageTypeSchema.safeParse(metadata.contentType)
      : undefined;
    if (!contentType?.success) throw notFound("Image not found.");

    response.status(200).set({
      "Content-Type": contentType.data,
      "Content-Length": String(file.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });

    const download = bucket.openDownloadStream(objectId);
    download.once("error", (error: Error) => {
      if (response.headersSent || response.destroyed) response.destroy(error);
      else next(error);
    });
    download.pipe(response);
  }),
);

export const assetRouter = router;
