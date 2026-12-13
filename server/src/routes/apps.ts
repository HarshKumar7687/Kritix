import { Router, type Request, type Response } from "express";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import mongoose, { Types } from "mongoose";
import { themePresets, emptyAppAst, defaultAppPages, appPagesSchema, type AppAst, type AppPage, type ThemePreset } from "@kritix/shared";
import { z } from "zod";
import { AppModel, type AppShape } from "../models/App.js";
import { authenticate, getAuthContext } from "../middleware/authenticate.js";
import { requireWorkspaceAccess, workspaceEditors, workspaceReaders } from "../security/workspaceAccess.js";
import { requireAppCreator } from "../security/appCreator.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { badRequest, conflict, HttpError, notFound } from "../http/errors.js";
import { objectIdSchema, parseAppAst, parseInput, slugSchema } from "../http/validation.js";
import { getAppAssetsBucket, supportedFileTypes, supportedImageTypes } from "../assets/gridFs.js";
import { imageSignatureMatches } from "../assets/imageValidation.js";
import { assetUploadRateLimit, fileUploadRateLimit } from "../middleware/rateLimits.js";
import { AppRecordModel } from "../models/AppRecord.js";
import { EntityModel } from "../models/Entity.js";
import { EntityRelationshipModel } from "../models/EntityRelationship.js";
import { EntityRelationLinkModel } from "../models/EntityRelationLink.js";
import { EntityAutoNumberCounterModel } from "../models/EntityAutoNumberCounter.js";
import { AppPagePermissionModel } from "../models/AppPagePermission.js";
import { AppRoleModel } from "../models/AppRole.js";
import { EndUserAccountModel } from "../models/EndUserAccount.js";
import { AppVersionModel } from "../models/AppVersion.js";
import { AppDataPermissionModel } from "../models/AppDataPermission.js";
import { AppNotificationModel } from "../models/AppNotification.js";
import { ApiIntegrationModel } from "../models/ApiIntegration.js";
import { AppWorkflowModel } from "../models/AppWorkflow.js";
import { AppValueHelpModel } from "../models/AppValueHelp.js";
import { AppReusableComponentModel } from "../models/AppReusableComponent.js";
import { saveAppVersionSnapshot } from "../services/appVersionHistory.js";
import { invalidatePublishedAppCache } from "../services/redisClient.js";

const router = Router();

const workspaceParamsSchema = z.object({ workspaceId: objectIdSchema }).strict();
const appParamsSchema = z.object({ appId: objectIdSchema }).strict();

const createAppSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    slug: slugSchema,
    activeTheme: z.enum(themePresets).default("frosted-glass"),
    ast: z.unknown().optional(),
    pages: z.unknown().optional(),
  })
  .strict();

const updateAppSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    name: z.string().trim().min(1).max(120).optional(),
    activeTheme: z.enum(themePresets).optional(),
    ast: z.unknown().optional(),
    pages: z.unknown().optional(),
  })
  .strict()
  .refine((input) => input.name !== undefined || input.activeTheme !== undefined || input.ast !== undefined || input.pages !== undefined, {
    message: "At least one app field must be updated.",
  });

const publishSchema = z.object({ expectedVersion: z.number().int().min(1) }).strict();
const imageTypeSchema = z.enum(supportedImageTypes);
const fileTypeSchema = z.enum(supportedFileTypes);
const maxImageBytes = 5 * 1024 * 1024;
const maxFileBytes = 25 * 1024 * 1024;
const assetFileParamsSchema = appParamsSchema.extend({ fileId: objectIdSchema }).strict();

function fileSignatureMatches(contentType: typeof supportedFileTypes[number], bytes: Buffer): boolean {
  if (contentType === "application/pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (contentType === "application/zip") return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && [0x03, 0x05, 0x07].includes(bytes[2] ?? -1) && [0x04, 0x06, 0x08].includes(bytes[3] ?? -1);
  return !bytes.subarray(0, Math.min(bytes.length, 8_192)).includes(0);
}

function safeUploadedFilename(value: string | undefined): string {
  const name = (value ?? "").trim().normalize("NFKC");
  if (!name || name.length > 180 || /[\\/\u0000-\u001f\u007f]/.test(name) || name === "." || name === "..") throw badRequest("Choose a filename up to 180 characters without path separators.");
  return name;
}

type AppView = Pick<AppShape, "workspaceId" | "name" | "slug" | "activeTheme" | "version" | "ast" | "pages" | "isPublished" | "createdAt" | "updatedAt"> & {
  _id: Types.ObjectId;
  creatorId?: Types.ObjectId | undefined;
};

type AppListRow = {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  creatorId?: Types.ObjectId | undefined;
  name: string;
  slug: string;
  activeTheme: ThemePreset;
  version: number;
  ast: AppAst;
  pages?: unknown;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function appView(app: AppView) {
  const pages = normalizePages(app.pages, app.ast ?? emptyAppAst());
  return {
    id: app._id.toString(),
    workspaceId: app.workspaceId.toString(),
    creatorId: app.creatorId?.toString() ?? null,
    name: app.name,
    slug: app.slug,
    activeTheme: app.activeTheme,
    version: app.version,
    ast: app.ast,
    pages,
    isPublished: app.isPublished,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
  };
}

function normalizePages(value: unknown, ast: AppAst): AppPage[] {
  if (Array.isArray(value) && value.length > 0) return value as AppPage[];
  return defaultAppPages(ast);
}

router.get(
  "/workspaces/:workspaceId/apps",
  authenticate,
  asyncHandler(async (request, response) => {
    const { workspaceId } = parseInput(workspaceParamsSchema, request.params);
    await requireWorkspaceAccess(workspaceId, getAuthContext(request), workspaceReaders);
    const apps = await AppModel.collection.find({ workspaceId: new Types.ObjectId(workspaceId) }).sort({ updatedAt: -1 }).toArray() as unknown as AppListRow[];
    response.status(200).json({
      data: apps.map((app) => ({
        id: app._id.toString(),
        workspaceId: app.workspaceId.toString(),
        creatorId: app.creatorId?.toString() ?? null,
        name: app.name,
        slug: app.slug,
        activeTheme: app.activeTheme,
        version: app.version,
        ast: app.ast,
        pages: normalizePages(app.pages, app.ast),
        isPublished: app.isPublished,
        createdAt: app.createdAt,
        updatedAt: app.updatedAt,
      })),
    });
  }),
);

router.post(
  "/workspaces/:workspaceId/apps",
  authenticate,
  asyncHandler(async (request, response) => {
    const { workspaceId } = parseInput(workspaceParamsSchema, request.params);
    await requireWorkspaceAccess(workspaceId, getAuthContext(request), workspaceEditors);
    const input = parseInput(createAppSchema, request.body);
    const initialAst: AppAst = input.ast === undefined ? emptyAppAst() : parseAppAst(input.ast);
    const pages = input.pages === undefined ? defaultAppPages(initialAst) : parsePages(input.pages);
    const ast = pages.find((page) => page.slug === "home")?.ast ?? pages[0]!.ast;
    const app = await AppModel.create({
      workspaceId: new Types.ObjectId(workspaceId),
      creatorId: new Types.ObjectId(getAuthContext(request).userId),
      name: input.name,
      slug: input.slug,
      activeTheme: input.activeTheme as ThemePreset,
      version: 1,
      ast,
      pages,
      isPublished: false,
    });
    await saveAppVersionSnapshot(app, getAuthContext(request).userId, "initial");
    response.status(201).json({ data: { app: appView(app) } });
  }),
);

router.get(
  "/apps/:appId",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId } = parseInput(appParamsSchema, request.params);
    const app = await AppModel.findById(appId);
    if (!app) throw notFound("App not found.");
    await requireWorkspaceAccess(app.workspaceId, getAuthContext(request), workspaceReaders);
    response.status(200).json({ data: { app: appView(app) } });
  }),
);

router.patch(
  "/apps/:appId",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId } = parseInput(appParamsSchema, request.params);
    const input = parseInput(updateAppSchema, request.body);
    const current = await AppModel.findById(appId);
    if (!current) throw notFound("App not found.");
    requireAppCreator(current, getAuthContext(request));

    const fields: { name?: string; activeTheme?: ThemePreset; ast?: AppAst; pages?: AppPage[] } = {};
    if (input.name !== undefined) fields.name = input.name;
    if (input.activeTheme !== undefined) fields.activeTheme = input.activeTheme;
    if (input.pages !== undefined) {
      fields.pages = parsePages(input.pages);
      fields.ast = fields.pages.find((page) => page.slug === "home")?.ast ?? fields.pages[0]!.ast;
    } else if (input.ast !== undefined) {
      fields.ast = parseAppAst(input.ast);
      const existingPages = normalizePages(current.pages, current.ast);
      const homeIndex = existingPages.findIndex((page) => page.slug === "home");
      fields.pages = existingPages.map((page, index) => index === (homeIndex < 0 ? 0 : homeIndex) ? { ...page, ast: fields.ast! } : page);
    }

    await saveAppVersionSnapshot(current, getAuthContext(request).userId, "edit");

    const updated = await AppModel.findOneAndUpdate(
      { _id: current._id, workspaceId: current.workspaceId, version: input.expectedVersion },
      { $set: fields, $inc: { version: 1 } },
      { new: true, runValidators: true },
    );
    if (!updated) throw conflict("The app changed since it was loaded. Reload it and retry your update.");
    await invalidatePublishedAppCache(updated.slug);
    response.status(200).json({ data: { app: appView(updated) } });
  }),
);

function parsePages(value: unknown): AppPage[] {
  const boundedValue = Array.isArray(value) ? value.map((candidate) => {
    if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return candidate;
    const page = candidate as Record<string, unknown>;
    return Object.hasOwn(page, "ast") ? { ...page, ast: parseAppAst(page.ast) } : page;
  }) : value;
  const result = appPagesSchema.safeParse(boundedValue);
  if (!result.success) throw badRequest("The app pages are invalid.", result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })));
  return result.data;
}

router.delete(
  "/apps/:appId",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId } = parseInput(appParamsSchema, request.params);
    const app = await AppModel.findById(appId);
    if (!app) throw notFound("App not found.");
    requireAppCreator(app, getAuthContext(request));

    const bucket = getAppAssetsBucket();
    const assets = await bucket.find({ "metadata.appId": app._id.toString() }).toArray();
    await Promise.all(assets.map((asset) => bucket.delete(asset._id)));
    await EntityRelationLinkModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await EntityRelationshipModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppPagePermissionModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppDataPermissionModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppNotificationModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await ApiIntegrationModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppWorkflowModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppValueHelpModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppReusableComponentModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await EndUserAccountModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppRoleModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await EntityAutoNumberCounterModel.deleteMany({ appId: app._id });
    await AppVersionModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await EntityModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppRecordModel.deleteMany({ appId: app._id, workspaceId: app.workspaceId });
    await AppModel.deleteOne({ _id: app._id, workspaceId: app.workspaceId });
    await invalidatePublishedAppCache(app.slug);
    response.status(204).end();
  }),
);

router.get(
  "/apps/:appId/versions",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId } = parseInput(appParamsSchema, request.params);
    const app = await AppModel.findById(appId);
    if (!app) throw notFound("App not found.");
    requireAppCreator(app, getAuthContext(request));
    await saveAppVersionSnapshot(app, getAuthContext(request).userId, "edit");
    const versions = await AppVersionModel.find({ appId: app._id, workspaceId: app.workspaceId })
      .sort({ version: -1 }).limit(100).select("_id version name activeTheme isPublished action createdAt").lean();
    response.status(200).json({ data: { versions: versions.map((item) => ({
      id: item._id.toString(), version: item.version, name: item.name, activeTheme: item.activeTheme,
      isPublished: item.isPublished, action: item.action, createdAt: item.createdAt.toISOString(),
    })) } });
  }),
);

router.post(
  "/apps/:appId/versions/:versionId/restore",
  authenticate,
  asyncHandler(async (request, response) => {
    const params = parseInput(appParamsSchema.extend({ versionId: objectIdSchema }).strict(), request.params);
    const input = parseInput(z.object({ expectedVersion: z.number().int().min(1) }).strict(), request.body);
    const app = await AppModel.findById(params.appId);
    if (!app) throw notFound("App not found.");
    requireAppCreator(app, getAuthContext(request));
    if (app.version !== input.expectedVersion) throw conflict("The app changed since it was loaded. Reload it and retry the restore.");
    const target = await AppVersionModel.findOne({ _id: new Types.ObjectId(params.versionId), appId: app._id, workspaceId: app.workspaceId }).lean();
    if (!target) throw notFound("App version not found.");
    await saveAppVersionSnapshot(app, getAuthContext(request).userId, "restore");
    const restored = await AppModel.findOneAndUpdate(
      { _id: app._id, workspaceId: app.workspaceId, version: input.expectedVersion },
      { $set: { name: target.name, activeTheme: target.activeTheme, ast: target.ast, pages: target.pages, isPublished: target.isPublished }, $inc: { version: 1 } },
      { new: true, runValidators: true },
    );
    if (!restored) throw conflict("The app changed while the restore was running. Reload it and retry.");
    await invalidatePublishedAppCache(restored.slug);
    response.status(200).json({ data: { app: appView(restored) } });
  }),
);

async function setPublishedState(request: Request, response: Response, published: boolean): Promise<void> {
  const { appId } = parseInput(appParamsSchema, request.params);
  const input = parseInput(publishSchema, request.body);
  const current = await AppModel.findById(appId);
  if (!current) throw notFound("App not found.");
  requireAppCreator(current, getAuthContext(request));
  await saveAppVersionSnapshot(current, getAuthContext(request).userId, published ? "publish" : "unpublish");
  const updated = await AppModel.findOneAndUpdate(
    { _id: current._id, workspaceId: current.workspaceId, version: input.expectedVersion },
    { $set: { isPublished: published }, $inc: { version: 1 } },
    { new: true, runValidators: true },
  );
  if (!updated) throw conflict("The app changed since it was loaded. Reload it and retry this action.");
  await invalidatePublishedAppCache(updated.slug);
  response.status(200).json({ data: { app: appView(updated) } });
}

router.post(
  "/apps/:appId/assets",
  assetUploadRateLimit,
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId } = parseInput(appParamsSchema, request.params);
    const contentType = request.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    const parsedContentType = imageTypeSchema.safeParse(contentType);
    if (!parsedContentType.success) throw badRequest("Upload a JPEG, PNG, WebP, GIF, or AVIF image.");

    const declaredLength = request.get("content-length");
    if (declaredLength !== undefined) {
      const byteLength = Number(declaredLength);
      if (!Number.isSafeInteger(byteLength) || byteLength < 0) throw badRequest("The image upload size is invalid.");
      if (byteLength > maxImageBytes) throw new HttpError(413, "IMAGE_TOO_LARGE", "Images must be 5 MB or smaller.");
    }

    const app = await AppModel.findById(appId);
    if (!app) throw notFound("App not found.");
    requireAppCreator(app, getAuthContext(request));

    const bucket = getAppAssetsBucket();
    const assetId = new mongoose.mongo.ObjectId();
    let uploadedBytes = 0;
    const signature = Buffer.alloc(16);
    let signatureLength = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        uploadedBytes += chunk.length;
        if (uploadedBytes > maxImageBytes) {
          callback(new HttpError(413, "IMAGE_TOO_LARGE", "Images must be 5 MB or smaller."));
          return;
        }
        if (signatureLength < signature.length) {
          const headerPart = chunk.subarray(0, signature.length - signatureLength);
          headerPart.copy(signature, signatureLength);
          signatureLength += headerPart.length;
        }
        callback(null, chunk);
      },
    });
    const upload = bucket.openUploadStreamWithId(assetId, `image-${assetId.toHexString()}`, {
      metadata: {
        appId: app._id.toString(),
        workspaceId: app.workspaceId.toString(),
        contentType: parsedContentType.data,
      },
    });

    try {
      await pipeline(request, limiter, upload);
    } catch (error) {
      await bucket.delete(assetId).catch(() => undefined);
      throw error;
    }
    if (uploadedBytes === 0) {
      await bucket.delete(assetId).catch(() => undefined);
      throw badRequest("The image file is empty.");
    }
    if (!imageSignatureMatches(parsedContentType.data, signature.subarray(0, signatureLength))) {
      await bucket.delete(assetId).catch(() => undefined);
      throw badRequest("The image contents do not match the selected file type.");
    }

    response.status(201).json({
      data: {
        asset: {
          id: assetId.toHexString(),
          url: `/api/assets/${assetId.toHexString()}`,
          contentType: parsedContentType.data,
          size: uploadedBytes,
        },
      },
    });
  }),
);

router.get(
  "/apps/:appId/files",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId } = parseInput(appParamsSchema, request.params);
    const app = await AppModel.findById(appId);
    if (!app) throw notFound("App not found.");
    requireAppCreator(app, getAuthContext(request));
    const files = await getAppAssetsBucket().find({ "metadata.appId": app._id.toString(), "metadata.kind": "file" }).sort({ uploadDate: -1 }).limit(500).toArray();
    response.status(200).json({ data: { files: files.map((file) => ({
      id: file._id.toString(), name: typeof file.metadata?.filename === "string" ? file.metadata.filename : "File",
      contentType: typeof file.metadata?.contentType === "string" ? file.metadata.contentType : "application/octet-stream",
      size: file.length, createdAt: file.uploadDate.toISOString(), url: `/api/assets/${file._id.toString()}/download`,
    })) } });
  }),
);

router.post(
  "/apps/:appId/files",
  fileUploadRateLimit,
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId } = parseInput(appParamsSchema, request.params);
    const filename = safeUploadedFilename(request.query.filename?.toString());
    const contentType = request.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    const parsedContentType = fileTypeSchema.safeParse(contentType);
    if (!parsedContentType.success) throw badRequest("Upload a PDF, plain text, CSV, JSON, or ZIP file.");
    const declaredLength = request.get("content-length");
    if (declaredLength !== undefined) {
      const byteLength = Number(declaredLength);
      if (!Number.isSafeInteger(byteLength) || byteLength < 0) throw badRequest("The file upload size is invalid.");
      if (byteLength > maxFileBytes) throw new HttpError(413, "FILE_TOO_LARGE", "Files must be 25 MB or smaller.");
    }
    const app = await AppModel.findById(appId);
    if (!app) throw notFound("App not found.");
    requireAppCreator(app, getAuthContext(request));

    const bucket = getAppAssetsBucket();
    const assetId = new mongoose.mongo.ObjectId();
    let uploadedBytes = 0;
    const signature = Buffer.alloc(8_192);
    let signatureLength = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        uploadedBytes += chunk.length;
        if (uploadedBytes > maxFileBytes) {
          callback(new HttpError(413, "FILE_TOO_LARGE", "Files must be 25 MB or smaller."));
          return;
        }
        if (signatureLength < signature.length) {
          const headerPart = chunk.subarray(0, signature.length - signatureLength);
          headerPart.copy(signature, signatureLength);
          signatureLength += headerPart.length;
        }
        callback(null, chunk);
      },
    });
    const upload = bucket.openUploadStreamWithId(assetId, `file-${assetId.toHexString()}`, {
      metadata: { appId: app._id.toString(), workspaceId: app.workspaceId.toString(), contentType: parsedContentType.data, filename, kind: "file" },
    });
    try {
      await pipeline(request, limiter, upload);
    } catch (error) {
      await bucket.delete(assetId).catch(() => undefined);
      throw error;
    }
    if (uploadedBytes === 0 || !fileSignatureMatches(parsedContentType.data, signature.subarray(0, signatureLength))) {
      await bucket.delete(assetId).catch(() => undefined);
      throw badRequest(uploadedBytes === 0 ? "The file is empty." : "The file contents do not match the selected file type.");
    }
    response.status(201).json({ data: { file: { id: assetId.toHexString(), name: filename, contentType: parsedContentType.data, size: uploadedBytes, url: `/api/assets/${assetId.toHexString()}/download` } } });
  }),
);

router.delete(
  "/apps/:appId/files/:fileId",
  authenticate,
  asyncHandler(async (request, response) => {
    const { appId, fileId } = parseInput(assetFileParamsSchema, request.params);
    const app = await AppModel.findById(appId);
    if (!app) throw notFound("App not found.");
    requireAppCreator(app, getAuthContext(request));
    const bucket = getAppAssetsBucket();
    const fileObjectId = new mongoose.mongo.ObjectId(fileId);
    const [file] = await bucket.find({ _id: fileObjectId, "metadata.appId": app._id.toString(), "metadata.kind": "file" }).limit(1).toArray();
    if (!file) throw notFound("File not found in this app.");
    await bucket.delete(fileObjectId);
    response.status(204).end();
  }),
);

router.post(
  "/apps/:appId/publish",
  authenticate,
  asyncHandler(async (request, response) => setPublishedState(request, response, true)),
);

router.post(
  "/apps/:appId/unpublish",
  authenticate,
  asyncHandler(async (request, response) => setPublishedState(request, response, false)),
);

export const appRouter = router;
