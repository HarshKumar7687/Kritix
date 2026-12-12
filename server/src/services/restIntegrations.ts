import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import type { IncomingMessage } from "node:http";
import { env } from "../config/env.js";
import { badRequest, HttpError, notFound } from "../http/errors.js";
import { ApiIntegrationModel, type ApiIntegrationShape } from "../models/ApiIntegration.js";
import type { IntegrationHttpMethod } from "@kritix/shared";
import { Types } from "mongoose";

const responseLimit = 1_000_000;
type ResolvedPublicUrl = { url: URL; addresses: Array<{ address: string; family: number }> };

function encryptionKey(appId: Types.ObjectId | string): Buffer {
  return createHash("sha256").update(env.INTEGRATION_ENCRYPTION_KEY).update(":kritix-integration:").update(String(appId)).digest();
}

export function encryptIntegrationSecret(appId: Types.ObjectId | string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(appId), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return { secretCiphertext: ciphertext.toString("base64"), secretIv: iv.toString("base64"), secretTag: cipher.getAuthTag().toString("base64") };
}

function decryptIntegrationSecret(appId: Types.ObjectId | string, integration: ApiIntegrationShape): string {
  if (!integration.secretCiphertext || !integration.secretIv || !integration.secretTag) return "";
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(appId), Buffer.from(integration.secretIv, "base64"));
  decipher.setAuthTag(Buffer.from(integration.secretTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(integration.secretCiphertext, "base64")), decipher.final()]).toString("utf8");
}

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const octets = address.split(".").map(Number);
    const a = octets[0] ?? 0; const b = octets[1] ?? 0;
    return a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0) || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19);
  }
  const normalized = address.toLowerCase();
  return normalized === "::" || normalized === "::1" || normalized.startsWith("fc") || normalized.startsWith("fd") || /^fe[89ab]/.test(normalized) || normalized.startsWith("ff") || normalized.startsWith("::ffff:");
}

async function resolveIntegrationBaseUrl(value: string): Promise<ResolvedPublicUrl> {
  let url: URL;
  try { url = new URL(value); } catch { throw badRequest("Enter a valid integration URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || isIP(url.hostname) !== 0) {
    throw badRequest("REST integrations require a public HTTPS domain without credentials, query strings, or fragments.");
  }
  const hostname = url.hostname.toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) throw badRequest("REST integrations cannot target local or private hosts.");
  let addresses: Array<{ address: string; family: number }>;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    addresses = await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("DNS timeout")), 3_000); }),
    ]);
  } catch { throw badRequest("The integration domain could not be resolved safely."); }
  finally { if (timer) clearTimeout(timer); }
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) throw badRequest("REST integrations cannot target local or private hosts.");
  return { url, addresses };
}

export async function assertIntegrationBaseUrl(value: string): Promise<URL> {
  return (await resolveIntegrationBaseUrl(value)).url;
}

function integrationTarget(baseUrl: URL, path: string): URL {
  const normalizedPath = path.trim();
  if (!normalizedPath || normalizedPath.startsWith("/") || normalizedPath.startsWith("\\") || normalizedPath.includes("\\") || normalizedPath.split("/").some((part) => part === "..") || /^[a-z][a-z\d+.-]*:/i.test(normalizedPath)) {
    throw badRequest("Use a relative REST path without parent-directory segments.");
  }
  const target = new URL(normalizedPath, baseUrl.href.endsWith("/") ? baseUrl : `${baseUrl.href}/`);
  if (target.origin !== baseUrl.origin || !target.pathname.startsWith(baseUrl.pathname.replace(/\/?$/, "/"))) throw badRequest("The request path must stay within the configured integration base path.");
  return target;
}

function readPinnedHttpsResponse(target: URL, addresses: Array<{ address: string; family: number }>, method: IntegrationHttpMethod, headers: Record<string, string>, body?: string): Promise<{ status: number; contentType: string; body: string }> {
  return new Promise((resolve, reject) => {
    let timedOut = false;
    let tooLarge = false;
    const selectedAddress = addresses[0]!;
    const request = httpsRequest(target, {
      method,
      headers,
      agent: false,
      servername: target.hostname,
      timeout: 12_000,
      lookup: (_hostname, options, callback) => {
        const done = callback as unknown as (...args: unknown[]) => void;
        if (typeof options === "object" && options !== null && "all" in options && options.all) done(null, addresses);
        else done(null, selectedAddress.address, selectedAddress.family);
      },
    }, (response: IncomingMessage) => {
      const status = response.statusCode ?? 502;
      if (status >= 300 && status < 400) { response.resume(); reject(new HttpError(502, "INTEGRATION_REDIRECT_BLOCKED", "Redirects are blocked for REST integrations.")); return; }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer | string) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > responseLimit) {
          tooLarge = true;
          request.destroy(new Error("Integration response too large."));
          return;
        }
        chunks.push(bytes);
      });
      response.on("end", () => resolve({ status, contentType: response.headers["content-type"] ?? "application/octet-stream", body: Buffer.concat(chunks).toString("utf8") }));
      response.on("error", (error) => reject(error));
    });
    request.on("timeout", () => { timedOut = true; request.destroy(new Error("Integration request timed out.")); });
    request.on("error", (error) => {
      if (tooLarge) reject(new HttpError(502, "INTEGRATION_RESPONSE_TOO_LARGE", "The REST integration response exceeded 1 MB."));
      else if (timedOut) reject(new HttpError(504, "INTEGRATION_TIMEOUT", "The REST integration timed out."));
      else reject(new HttpError(502, "INTEGRATION_UNAVAILABLE", "The REST integration request failed."));
    });
    if (body !== undefined) request.write(body);
    request.end();
  });
}

export async function performIntegrationRequest(input: {
  appId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  integrationId: Types.ObjectId;
  method: IntegrationHttpMethod;
  path: string;
  body?: Record<string, unknown>;
}): Promise<{ status: number; contentType: string; body: string }> {
  const integration = await ApiIntegrationModel.findOne({ _id: input.integrationId, appId: input.appId, workspaceId: input.workspaceId })
    .select("+secretCiphertext +secretIv +secretTag");
  if (!integration) throw notFound("REST integration not found in this app.");
  const resolvedBase = await resolveIntegrationBaseUrl(integration.baseUrl);
  const target = integrationTarget(resolvedBase.url, input.path);
  const headers = new Headers({ Accept: "application/json, text/plain;q=0.9, */*;q=0.1" });
  if (integration.authType !== "none") {
    const secret = decryptIntegrationSecret(input.appId, integration);
    if (!secret) throw badRequest("Add a credential to this REST integration before using it.");
    const headerName = integration.authType === "bearer" ? "Authorization" : integration.headerName ?? "X-API-Key";
    headers.set(headerName, integration.authType === "bearer" ? `Bearer ${secret}` : secret);
  }
  const hasBody = Boolean(input.body && input.method !== "GET" && input.method !== "DELETE");
  if (hasBody) headers.set("Content-Type", "application/json");
  return readPinnedHttpsResponse(target, resolvedBase.addresses, input.method, Object.fromEntries(headers), hasBody ? JSON.stringify(input.body) : undefined);
}

export function apiIntegrationView(integration: ApiIntegrationShape & { _id: Types.ObjectId }) {
  return {
    id: integration._id.toString(), appId: integration.appId.toString(), workspaceId: integration.workspaceId.toString(),
    name: integration.name, baseUrl: integration.baseUrl, authType: integration.authType, headerName: integration.headerName ?? undefined,
    hasSecret: Boolean(integration.secretCiphertext), createdAt: integration.createdAt.toISOString(), updatedAt: integration.updatedAt.toISOString(),
  };
}
