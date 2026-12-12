import { randomUUID } from "node:crypto";
import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { appWorkflowInputSchema, createApiIntegrationInputSchema, jsonObjectSchema } from "@kritix/shared";
import { ApiIntegrationModel } from "../models/ApiIntegration.js";
import { AppRoleModel } from "../models/AppRole.js";
import { AppWorkflowModel } from "../models/AppWorkflow.js";
import { AppModel } from "../models/App.js";
import { EntityModel } from "../models/Entity.js";
import { authenticate, getAuthContext } from "../middleware/authenticate.js";
import { asyncHandler } from "../http/asyncHandler.js";
import { badRequest, conflict, notFound } from "../http/errors.js";
import { objectIdSchema, parseInput } from "../http/validation.js";
import { requireAppCreator } from "../security/appCreator.js";
import { integrationTestRateLimit } from "../middleware/rateLimits.js";
import { apiIntegrationView, assertIntegrationBaseUrl, encryptIntegrationSecret, performIntegrationRequest } from "../services/restIntegrations.js";

const router = Router();
router.use(authenticate);

const appParamsSchema = z.object({ appId: objectIdSchema }).strict();
const integrationParamsSchema = appParamsSchema.extend({ integrationId: objectIdSchema }).strict();
const workflowParamsSchema = appParamsSchema.extend({ workflowId: objectIdSchema }).strict();
const updateIntegrationSchema = createApiIntegrationInputSchema.partial().strict().refine((value) => Object.values(value).some((item) => item !== undefined), "Provide integration changes to save.");
const integrationTestSchema = z.object({ method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]), path: z.string().trim().min(1).max(500), body: jsonObjectSchema.optional() }).strict();

async function manageableApp(request: import("express").Request, appId: string) {
  const app = await AppModel.findById(appId);
  if (!app) throw notFound("App not found.");
  requireAppCreator(app, getAuthContext(request));
  return app;
}

function checkCredentialInput(authType: "none" | "bearer" | "apiKey" | undefined, headerName: string | undefined, secret: string | undefined, hasSecret: boolean): void {
  if (authType === "none") return;
  if (authType === "apiKey" && (!headerName || !/^[A-Za-z0-9-]{1,80}$/.test(headerName) || /^(host|content-length|connection|cookie|set-cookie|transfer-encoding|authorization|proxy-)/i.test(headerName))) {
    throw badRequest("Choose a safe API key header name such as X-API-Key.");
  }
  if (secret !== undefined && secret.length === 0 || secret === undefined && !hasSecret) throw badRequest("Enter the credential for this integration.");
}

router.get("/apps/:appId/integrations", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await manageableApp(request, appId);
  const integrations = await ApiIntegrationModel.find({ appId: app._id, workspaceId: app.workspaceId }).select("+secretCiphertext").sort({ name: 1 }).lean();
  response.status(200).json({ data: { integrations: integrations.map((integration) => apiIntegrationView(integration as unknown as Parameters<typeof apiIntegrationView>[0])) } });
}));

router.post("/apps/:appId/integrations", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await manageableApp(request, appId);
  const input = parseInput(createApiIntegrationInputSchema, request.body);
  await assertIntegrationBaseUrl(input.baseUrl);
  checkCredentialInput(input.authType, input.headerName, input.secret, false);
  const credential = input.authType === "none" ? {} : encryptIntegrationSecret(app._id, input.secret!);
  try {
    const integration = await ApiIntegrationModel.create({
      appId: app._id, workspaceId: app.workspaceId, name: input.name, baseUrl: new URL(input.baseUrl).href.replace(/\/$/, ""),
      authType: input.authType,
        headerName: input.authType === "apiKey"
          ? input.headerName ?? "X-API-Key"
          : null,
        ...credential,
      createdBy: new Types.ObjectId(getAuthContext(request).userId),
    });
    response.status(201).json({ data: { integration: apiIntegrationView(integration as unknown as Parameters<typeof apiIntegrationView>[0]) } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) throw conflict("An integration with that name already exists in this app.");
    throw error;
  }
}));

router.patch("/apps/:appId/integrations/:integrationId", asyncHandler(async (request, response) => {
  const params = parseInput(integrationParamsSchema, request.params);
  const app = await manageableApp(request, params.appId);
  const input = parseInput(updateIntegrationSchema, request.body);
  const integration = await ApiIntegrationModel.findOne({ _id: new Types.ObjectId(params.integrationId), appId: app._id, workspaceId: app.workspaceId }).select("+secretCiphertext");
  if (!integration) throw notFound("REST integration not found in this app.");
  const authType = input.authType ?? integration.authType;
  const headerName = input.headerName ?? integration.headerName ?? undefined;
  checkCredentialInput(authType, headerName, input.secret, Boolean(integration.secretCiphertext));
  if (input.baseUrl !== undefined) {
    await assertIntegrationBaseUrl(input.baseUrl);
    integration.baseUrl = new URL(input.baseUrl).href.replace(/\/$/, "");
  }
  if (input.name !== undefined) integration.name = input.name;
  integration.authType = authType;
  integration.headerName = authType === "apiKey" ? headerName ?? "X-API-Key" : null;
  if (authType === "none") {
    integration.secretCiphertext = null; integration.secretIv = null; integration.secretTag = null;
  } else if (input.secret !== undefined) {
    Object.assign(integration, encryptIntegrationSecret(app._id, input.secret));
  }
  try {
    await integration.save();
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) throw conflict("An integration with that name already exists in this app.");
    throw error;
  }
  response.status(200).json({ data: { integration: apiIntegrationView(integration as unknown as Parameters<typeof apiIntegrationView>[0]) } });
}));

router.post("/apps/:appId/integrations/:integrationId/test", integrationTestRateLimit, asyncHandler(async (request, response) => {
  const params = parseInput(integrationParamsSchema, request.params);
  const app = await manageableApp(request, params.appId);
  const input = parseInput(integrationTestSchema, request.body);
  const result = await performIntegrationRequest({ appId: app._id, workspaceId: app.workspaceId, integrationId: new Types.ObjectId(params.integrationId), method: input.method, path: input.path, ...(input.body ? { body: input.body } : {}) });
  response.status(200).json({ data: result });
}));

router.delete("/apps/:appId/integrations/:integrationId", asyncHandler(async (request, response) => {
  const params = parseInput(integrationParamsSchema, request.params);
  const app = await manageableApp(request, params.appId);
  const integrationId = new Types.ObjectId(params.integrationId);
  if (await AppWorkflowModel.exists({ appId: app._id, workspaceId: app.workspaceId, "actions.integrationId": integrationId.toString() })) throw conflict("Remove this integration from its workflows before deleting it.");
  const result = await ApiIntegrationModel.deleteOne({ _id: integrationId, appId: app._id, workspaceId: app.workspaceId });
  if (result.deletedCount === 0) throw notFound("REST integration not found in this app.");
  response.status(204).end();
}));

function workflowView(workflow: {
  _id: Types.ObjectId;
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  enabled: boolean;
  trigger: { entityId: Types.ObjectId | string; event: "created" | "updated" | "deleted" };
  actions: unknown;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: workflow._id.toString(),
    appId: workflow.appId.toString(),
    workspaceId: workflow.workspaceId.toString(),
    name: workflow.name,
    enabled: workflow.enabled,
    trigger: { entityId: String(workflow.trigger.entityId), event: workflow.trigger.event },
    actions: Array.isArray(workflow.actions) ? workflow.actions : [],
    createdAt: workflow.createdAt.toISOString(),
    updatedAt: workflow.updatedAt.toISOString(),
  };
}

router.get("/apps/:appId/workflows", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await manageableApp(request, appId);
  const workflows = await AppWorkflowModel.find({ appId: app._id, workspaceId: app.workspaceId }).sort({ updatedAt: -1 }).lean();
  response.status(200).json({ data: { workflows: workflows.map((workflow) => workflowView(workflow)) } });
}));

async function validateWorkflow(appId: Types.ObjectId, workspaceId: Types.ObjectId, input: ReturnType<typeof appWorkflowInputSchema.parse>): Promise<void> {
  const entity = await EntityModel.exists({ _id: new Types.ObjectId(input.trigger.entityId), appId, workspaceId });
  if (!entity) throw badRequest("Choose a trigger entity from this app.");
  for (const action of input.actions) {
    if (action.type === "restRequest") {
      const integration = await ApiIntegrationModel.exists({ _id: new Types.ObjectId(action.integrationId), appId, workspaceId });
      if (!integration) throw badRequest("Every REST workflow action must use an integration from this app.");
      if (action.path.startsWith("/") || action.path.includes("\\") || action.path.split("/").some((part) => part === "..")) throw badRequest("Workflow paths must be relative and cannot contain parent-directory segments.");
    } else if (action.type === "inAppNotification" && action.recipientMode === "role") {
      const role = action.roleId ? await AppRoleModel.exists({ _id: new Types.ObjectId(action.roleId), appId, workspaceId }) : null;
      if (!role) throw badRequest("Choose a valid role from this app for role-targeted notifications.");
    }
  }
}

router.post("/apps/:appId/workflows", asyncHandler(async (request, response) => {
  const { appId } = parseInput(appParamsSchema, request.params);
  const app = await manageableApp(request, appId);
  const input = parseInput(appWorkflowInputSchema, request.body);
  await validateWorkflow(app._id, app.workspaceId, input);
  const workflow = await AppWorkflowModel.create({
    appId: app._id, workspaceId: app.workspaceId, name: input.name, enabled: input.enabled,
    trigger: { entityId: new Types.ObjectId(input.trigger.entityId), event: input.trigger.event },
    actions: input.actions.map((action) => ({ ...action, id: action.id || randomUUID() })),
    createdBy: new Types.ObjectId(getAuthContext(request).userId),
  });
  response.status(201).json({ data: { workflow: workflowView(workflow) } });
}));

router.patch("/apps/:appId/workflows/:workflowId", asyncHandler(async (request, response) => {
  const params = parseInput(workflowParamsSchema, request.params);
  const app = await manageableApp(request, params.appId);
  const input = parseInput(appWorkflowInputSchema, request.body);
  await validateWorkflow(app._id, app.workspaceId, input);
  const workflow = await AppWorkflowModel.findOne({ _id: new Types.ObjectId(params.workflowId), appId: app._id, workspaceId: app.workspaceId });
  if (!workflow) throw notFound("Workflow not found in this app.");
  workflow.name = input.name;
  workflow.enabled = input.enabled;
  workflow.trigger = { entityId: new Types.ObjectId(input.trigger.entityId), event: input.trigger.event };
  workflow.actions = input.actions.map((action) => ({ ...action, id: action.id || randomUUID() }));
  workflow.markModified("trigger");
  workflow.markModified("actions");
  await workflow.save();
  response.status(200).json({ data: { workflow: workflowView(workflow) } });
}));

router.delete("/apps/:appId/workflows/:workflowId", asyncHandler(async (request, response) => {
  const params = parseInput(workflowParamsSchema, request.params);
  const app = await manageableApp(request, params.appId);
  const result = await AppWorkflowModel.deleteOne({ _id: new Types.ObjectId(params.workflowId), appId: app._id, workspaceId: app.workspaceId });
  if (result.deletedCount === 0) throw notFound("Workflow not found in this app.");
  response.status(204).end();
}));

export const automationStudioRouter = router;
