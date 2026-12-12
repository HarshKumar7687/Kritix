import { lazy, Suspense, useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.js";
import { ASTRenderer } from "../renderer/ASTRenderer.js";
import { useTheme } from "../theme/ThemeProvider.js";
import type { StudioApp } from "./types.js";
import { StudioEditor } from "./StudioEditor.js";
import { ProjectDashboard } from "./ProjectDashboard.js";
import { PreviewPageNavigation } from "./PreviewPageNavigation.js";
import { useStudioAppearance } from "./StudioAppearance.js";

const BackendStudio = lazy(() => import("./BackendStudio.js").then(({ BackendStudio: page }) => ({ default: page })));

function RouteLoading() {
  return <main className="workspace-loading min-h-screen"><span className="workspace-spinner" aria-hidden="true" /><p>Loading app…</p></main>;
}

function RouteError({ message }: { message: string }) {
  return <main className="live-state min-h-screen"><section className="live-error-card"><span className="studio-mark" aria-hidden="true">K</span><h1>We couldn’t open this app</h1><p>{message}</p><a className="quiet-action" href="/">Back to your apps</a></section></main>;
}

function AppPreview({ app, pageSlug, canEdit }: { app: StudioApp; pageSlug?: string | undefined; canEdit: boolean }) {
  const pages = app.pages?.length ? app.pages : [{ id: "home", name: "Home", slug: "home", ast: app.ast }];
  const page = pages.find((item) => item.slug === pageSlug) ?? pages.find((item) => item.slug === "home") ?? pages[0]!;
  const { setPreset } = useTheme();
  useEffect(() => { setPreset(app.activeTheme); }, [app.activeTheme, setPreset]);
  return (
    <main className="project-preview-page" data-live-app={app.slug}>
      <header className="project-preview-header">
        <a className="studio-brand dashboard-brand" href="/"><span className="studio-mark">K</span><span>Kritix<span className="brand-muted"> Studio</span></span></a>
        <PreviewPageNavigation appId={app.id} appName={app.name} pages={pages} activePageId={page.id} />
        <div className="project-preview-actions">{app.isPublished && <a className="secondary-action" href={`/live/${encodeURIComponent(app.slug)}`}>Open live app</a>}<span className={`project-status${app.isPublished ? " is-live" : ""}`}><i aria-hidden="true">{app.isPublished ? "✓" : "◷"}</i>{app.isPublished ? "Live app" : "Preview"}</span>{canEdit && <a className="secondary-action" href={`/edit/${encodeURIComponent(app.id)}`}>Edit app</a>}</div>
      </header>
      <section className="project-preview-canvas"><ASTRenderer className="live-app-renderer" ast={page.ast} appSlug={app.isPublished ? app.slug : undefined} /></section>
    </main>
  );
}

function CreatorOnlyNotice({ appName }: { appName: string }) {
  const { appearance } = useStudioAppearance();
  return <main className="edit-mode-page min-h-screen" data-studio-theme={appearance}><a className="studio-brand" href="/"><span className="studio-mark">K</span><span>Kritix<span className="brand-muted"> Studio</span></span></a><section className="creator-lock-card"><span className="material-symbols-outlined" aria-hidden="true">lock</span><p className="dashboard-eyebrow">CREATOR ACCESS REQUIRED</p><h1>Only the app creator can edit this app</h1><p>Your workspace account can view “{appName}”, but editing its pages, backend, and access settings is restricted to its creator.</p><a className="secondary-action" href="/">Back to your apps</a></section></main>;
}

function EditModePicker({ app }: { app: StudioApp }) {
  const { appearance } = useStudioAppearance();
  return <main className="edit-mode-page min-h-screen" data-studio-theme={appearance}>
    <header className="edit-mode-header"><a className="studio-brand" href="/"><span className="studio-mark">K</span><span>Kritix<span className="brand-muted"> Studio</span></span></a><a className="quiet-action" href={`/open/${encodeURIComponent(app.id)}`}>Back to app</a></header>
    <section className="edit-mode-content"><p className="dashboard-eyebrow">EDIT APP</p><h1>{app.name}</h1><p>Choose which workspace to open.</p>
      <div className="edit-mode-options">
        <a className="edit-mode-card" href={`/frontend/${encodeURIComponent(app.id)}`}><span className="material-symbols-outlined" aria-hidden="true">web</span><div><strong>Frontend</strong><small>Design pages, components, data bindings, and animations.</small></div><b className="material-symbols-outlined" aria-hidden="true">arrow_forward</b></a>
        <a className="edit-mode-card" href={`/backend/${encodeURIComponent(app.id)}`}><span className="material-symbols-outlined" aria-hidden="true">database</span><div><strong>Backend</strong><small>Manage entities, relationships, records, roles, users, and page access.</small></div><b className="material-symbols-outlined" aria-hidden="true">arrow_forward</b></a>
      </div>
    </section>
  </main>;
}

export function ProjectRoute({ mode, appId, pageSlug }: { mode: "edit" | "frontend" | "open" | "backend"; appId: string; pageSlug?: string | undefined }) {
  const { token, user } = useAuth();
  const [state, setState] = useState<{ status: "loading" } | { status: "ready"; app: StudioApp } | { status: "error"; message: string }>({ status: "loading" });
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setState({ status: "loading" });
    void apiRequest<{ app: StudioApp }>(`/api/apps/${encodeURIComponent(appId)}`, { signal: controller.signal }, token)
      .then(({ app }) => { if (!controller.signal.aborted) setState({ status: "ready", app }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({ status: "error", message: error instanceof Error ? error.message : "The app could not be loaded." }); });
    return () => controller.abort();
  }, [appId, token]);

  if (state.status === "loading") return <RouteLoading />;
  if (state.status === "error") return <RouteError message={state.message} />;
  if (mode !== "open" && state.app.creatorId !== user?.id) return <CreatorOnlyNotice appName={state.app.name} />;
  if (mode === "edit") return <EditModePicker app={state.app} />;
  if (mode === "frontend") return <StudioEditor key={state.app.id} initialApp={state.app} />;
  if (mode === "backend") return <Suspense fallback={<RouteLoading />}><BackendStudio key={state.app.id} app={state.app} /></Suspense>;
  return <AppPreview app={state.app} pageSlug={pageSlug} canEdit={state.app.creatorId === user?.id} />;
}

export function AuthenticatedWorkspaceRoute() {
  const path = window.location.pathname;
  const editMatch = /^\/edit\/([^/]+)\/?$/.exec(path);
  const frontendMatch = /^\/frontend\/([^/]+)\/?$/.exec(path);
  const backendMatch = /^\/backend\/([^/]+)\/?$/.exec(path);
  const previewMatch = /^\/open\/([^/]+)(?:\/([^/]+))?\/?$/.exec(path);
  const match = editMatch ?? frontendMatch ?? backendMatch ?? previewMatch;
  if (!match) return <ProjectDashboard />;
  let appId = match[1] ?? "";
  let pageSlug = match[2];
  try { appId = decodeURIComponent(appId); if (pageSlug) pageSlug = decodeURIComponent(pageSlug); } catch { /* The route loader will show a clear error for malformed ids. */ }
  return <ProjectRoute mode={editMatch ? "edit" : frontendMatch ? "frontend" : backendMatch ? "backend" : "open"} appId={appId} pageSlug={pageSlug} />;
}
