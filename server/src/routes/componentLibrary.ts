import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { AppModel } from "../models/App.js";
import { AppReusableComponentModel } from "../models/AppReusableComponent.js";
import { authenticate, getAuthContext } from "../middleware/authenticate.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { badRequest, conflict, notFound } from "../http/errors.js";
import { objectIdSchema, parseInput } from "../http/validation.js";
import { requireAppCreator } from "../security/appCreator.js";
import { validateAppAst } from "@kritix/shared";

const router = Router();
router.use(authenticate);
const appParamsSchema = z.object({ appId: objectIdSchema }).strict();
const componentParamsSchema = appParamsSchema.extend({ componentId: objectIdSchema }).strict();
const saveComponentSchema = z.object({ name: z.string().trim().min(1).max(80), node: z.unknown() }).strict();

async function getCreatorApp(request: import("express").Request, appId: string) {
  const app = await AppModel.findById(appId);
  if (!app) throw notFound("App not found.");
  requireAppCreator(app, getAuthContext(request));
  return app;
}

function componentView(component: { _id: Types.ObjectId; appId: Types.ObjectId; workspaceId: Types.ObjectId; name: string; node: unknown; createdAt: Date; updatedAt: Date }) {
  return { id: component._id.toString(), appId: component.appId.toString(), workspaceId: component.workspaceId.toString(), name: component.name, node: component.node, createdAt: component.createdAt.toISOString(), updatedAt: component.updatedAt.toISOString() };
}

function parseSingleComponent(value: unknown) {
  try {
    const ast = validateAppAst({ schemaVersion: 1, root: [value] });
    const node = ast.root[0];
    if (!node) throw new Error("A reusable component is required.");
    return node;
  } catch (error) {
    throw badRequest(error instanceof Error ? `That component cannot be saved: ${error.message}` : "That component cannot be saved.");
  }
}

router.get("/apps/:appId/reusable-components", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await getCreatorApp(request, appId);
  const components = await AppReusableComponentModel.find({ appId: app._id, workspaceId: app.workspaceId }).sort({ name: 1 }).lean();
  response.status(200).json({ data: { components: components.map((component) => componentView(component as unknown as Parameters<typeof componentView>[0])) } });
}));

router.post("/apps/:appId/reusable-components", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await getCreatorApp(request, appId);
  const input = parseInput(saveComponentSchema, request.body);
  const node = parseSingleComponent(input.node);
  try {
    const component = await AppReusableComponentModel.create({ appId: app._id, workspaceId: app.workspaceId, name: input.name, node, createdBy: new Types.ObjectId(getAuthContext(request).userId) });
    response.status(201).json({ data: { component: componentView(component as unknown as Parameters<typeof componentView>[0]) } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) throw conflict("A reusable component with that name already exists in this app.");
    throw error;
  }
}));

router.patch("/apps/:appId/reusable-components/:componentId", asyncHandler(async (request, response) => {
  const params = parseInput(componentParamsSchema, request.params);
  const app = await getCreatorApp(request, params.appId);
  const input = parseInput(saveComponentSchema, request.body);
  const component = await AppReusableComponentModel.findOne({ _id: new Types.ObjectId(params.componentId), appId: app._id, workspaceId: app.workspaceId });
  if (!component) throw notFound("Reusable component not found in this app.");
  component.name = input.name; component.node = parseSingleComponent(input.node);
  try { await component.save(); }
  catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) throw conflict("A reusable component with that name already exists in this app.");
    throw error;
  }
  response.status(200).json({ data: { component: componentView(component as unknown as Parameters<typeof componentView>[0]) } });
}));

router.delete("/apps/:appId/reusable-components/:componentId", asyncHandler(async (request, response) => {
  const params = parseInput(componentParamsSchema, request.params);
  const app = await getCreatorApp(request, params.appId);
  const result = await AppReusableComponentModel.deleteOne({ _id: new Types.ObjectId(params.componentId), appId: app._id, workspaceId: app.workspaceId });
  if (result.deletedCount === 0) throw notFound("Reusable component not found in this app.");
  response.status(204).end();
}));

export const componentLibraryRouter = router;
