import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { apiRequest } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.js";
import type { StudioApp } from "./types.js";
import { AppearanceToggle, useStudioAppearance } from "./StudioAppearance.js";
import { AIFullStackAppWizard } from "./AIFullStackAppWizard.js";
import { BlueprintGenerationModal } from "./BlueprintGenerationModal.js";
import { applyDocumentSeo, DEFAULT_SEO_DESCRIPTION } from "../seo/documentMeta.js";

function makeSlug(value: string): string {
  const base = value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 44) || "app";
  return `${base}-${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}`;
}

function AppModal({ title, children, onClose, danger = false }: { title: string; children: ReactNode; onClose: () => void; danger?: boolean }) {
  return (
    <div className="project-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="project-modal-title">
        <button className="project-modal-close" type="button" aria-label="Close dialog" onClick={onClose}>×</button>
        <div className={`project-modal-icon${danger ? " is-danger" : ""}`} aria-hidden="true">{danger ? "!" : "＋"}</div>
        <h2 id="project-modal-title">{title}</h2>
        {children}
      </section>
    </div>
  );
}

export function ProjectDashboard() {
  const { token, user, logout } = useAuth();
  const { appearance } = useStudioAppearance();
  const [apps, setApps] = useState<StudioApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);
  const [pendingBlueprint, setPendingBlueprint] = useState<{ appName: string; blueprint: string } | null>(null);
  const [showBlueprintGenerator, setShowBlueprintGenerator] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [renamingApp, setRenamingApp] = useState<StudioApp | null>(null);
  const [appName, setAppName] = useState("");
  const [renameError, setRenameError] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [deletingApp, setDeletingApp] = useState<StudioApp | null>(null);
  useEffect(() => {
    applyDocumentSeo({
      title: "Your Apps — Kritix Studio",
      description: DEFAULT_SEO_DESCRIPTION,
      robots: "noindex, nofollow",
      canonicalPath: "/",
    });
  }, []);
  const [deleting, setDeleting] = useState(false);

  const workspaceId = user?.workspaceIds[0];

  useEffect(() => {
    if (!token || !workspaceId) {
      setLoading(false);
      if (user && !workspaceId) setError("This account does not have a workspace yet.");
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void apiRequest<StudioApp[]>(`/api/workspaces/${workspaceId}/apps`, { signal: controller.signal }, token)
      .then(setApps)
      .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Projects could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, workspaceId, user]);

  const createApp = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!token || !workspaceId || creating) return;
    const name = newName.trim();
    if (!name) { setCreateError("Enter a name for your app."); return; }
    setCreating(true);
    setCreateError("");
    try {
      const result = await apiRequest<{ app: StudioApp }>(`/api/workspaces/${workspaceId}/apps`, {
        method: "POST",
        body: JSON.stringify({ name, slug: makeSlug(name), activeTheme: "frosted-glass" }),
      }, token);
      setApps((current) => [result.app, ...current]);
      setNewName("");
      setShowCreate(false);
    } catch (caught) {
      setCreateError(caught instanceof Error ? caught.message : "The app could not be created.");
    } finally {
      setCreating(false);
    }
  };

  const deleteApp = async (): Promise<void> => {
    if (!token || !deletingApp || deleting) return;
    setDeleting(true);
    setError("");
    try {
      await apiRequest<void>(`/api/apps/${deletingApp.id}`, { method: "DELETE" }, token);
      setApps((current) => current.filter((app) => app.id !== deletingApp.id));
      setDeletingApp(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The app could not be deleted.");
      setDeletingApp(null);
    } finally {
      setDeleting(false);
    }
  };

  const renameApp = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const name = appName.trim();
    if (!token || !renamingApp || renaming || !name) return;
    setRenaming(true);
    setRenameError("");
    try {
      const result = await apiRequest<{ app: StudioApp }>(`/api/apps/${renamingApp.id}`, {
        method: "PATCH",
        body: JSON.stringify({ expectedVersion: renamingApp.version, name }),
      }, token);
      setApps((current) => current.map((app) => app.id === result.app.id ? result.app : app));
      setRenamingApp(null);
    } catch (caught) {
      setRenameError(caught instanceof Error ? caught.message : "The app name could not be updated.");
    } finally {
      setRenaming(false);
    }
  };

  return (
    <main className="project-dashboard min-h-screen" data-studio-theme={appearance}>
      <header className="dashboard-header">
        <a className="studio-brand dashboard-brand" href="/" aria-label="Kritix Studio home"><span className="studio-mark">K</span><span>Kritix<span className="brand-muted"> Studio</span></span></a>
        <div className="dashboard-user"><AppearanceToggle className="dashboard-appearance-toggle" /><span className="dashboard-user-avatar">{user?.name?.slice(0, 1).toUpperCase() || "K"}</span><span>{user?.name || "Workspace"}</span><button type="button" className="quiet-action" onClick={logout}>Sign out</button></div>
      </header>
      <section className="dashboard-content">
        <div className="dashboard-eyebrow"><span className="dashboard-accent-icon" aria-hidden="true">✦</span> YOUR WORKSPACE</div>
        <div className="dashboard-title-row">
          <div><h1>Your apps</h1><p>Build, preview, and manage everything in one place.</p></div>
          <div className="dashboard-create-actions"><button className="secondary-action dashboard-ai-create-button" type="button" onClick={() => setShowGenerator(true)} disabled={!token || !workspaceId}><span aria-hidden="true">✦</span> Build with AI</button><button className="secondary-action dashboard-bbp-create-button" type="button" onClick={() => setShowBlueprintGenerator(true)} disabled={!token || !workspaceId}><span aria-hidden="true">⇩</span> Generate BBP</button><button className="primary-action dashboard-create-button" type="button" onClick={() => { setCreateError(""); setShowCreate(true); }}><span aria-hidden="true">＋</span> Create blank app</button></div>
        </div>
        {error && <div className="dashboard-error" role="alert"><span>{error}</span><button className="quiet-action" type="button" onClick={() => window.location.reload()}>Retry</button></div>}
        {loading ? <div className="dashboard-loading"><span className="workspace-spinner" /><p>Loading your apps…</p></div> : apps.length > 0 ? (
          <div className="project-grid">
            {apps.map((app) => (
              <article className="project-card" key={app.id}>
                <a className="project-card-preview" href={`/open/${encodeURIComponent(app.id)}`} aria-label={`Open ${app.name}`}>
                  <div className="project-preview-glow" /><div className="project-preview-window"><span /><span /><span /><div className="project-preview-lines"><i /><i /><i /></div><div className="project-preview-block" /></div>
                  <span className="project-preview-open">↗</span>
                </a>
                <div className="project-card-info"><div className="project-card-title"><div><h2>{app.name}</h2><p>{app.slug}</p></div><span className={`project-status${app.isPublished ? " is-live" : ""}`}><i aria-hidden="true">{app.isPublished ? "✓" : "◷"}</i>{app.isPublished ? "Live" : "Draft"}</span></div>
                  <div className="project-card-meta"><span>Updated {new Date(app.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span><span>{app.pages?.length ?? 1} {(app.pages?.length ?? 1) === 1 ? "page" : "pages"}</span></div>
                  <div className="project-card-actions"><a className="primary-action" href={`/open/${encodeURIComponent(app.id)}`}>Open app <span aria-hidden="true">↗</span></a>{app.creatorId === user?.id && <><a className="secondary-action" href={`/edit/${encodeURIComponent(app.id)}`}>Edit</a><button className="project-rename-button" type="button" aria-label={`Rename ${app.name}`} title="Rename app" onClick={() => { setRenamingApp(app); setAppName(app.name); setRenameError(""); }}>✎</button><button className="project-delete-button" type="button" aria-label={`Delete ${app.name}`} title="Delete app" onClick={() => setDeletingApp(app)}>⌫</button></>}</div>
                </div>
              </article>
            ))}
            <button className="project-add-card" type="button" onClick={() => { setCreateError(""); setShowCreate(true); }}><span>＋</span><strong>Create another app</strong><small>Start with a blank canvas</small></button>
          </div>
        ) : !error ? (
          <div className="dashboard-empty"><div className="dashboard-empty-art"><span>✦</span><i /><i /><i /></div><h2>Your next idea starts here</h2><p>Create an app to start shaping your next great experience.</p><button className="primary-action" type="button" onClick={() => setShowCreate(true)}>Create your first app <span aria-hidden="true">→</span></button></div>
        ) : null}
        <footer className="dashboard-footer"><span>KRITIX STUDIO</span><span>{apps.length} {apps.length === 1 ? "app" : "apps"} in this workspace</span></footer>
      </section>

      {showCreate && <AppModal title="Create a new app" onClose={() => { if (!creating) setShowCreate(false); }}><p>Give your project a name. You can change it any time.</p><form className="dashboard-modal-form" onSubmit={(event) => void createApp(event)}><label className="studio-field">App name<input autoFocus maxLength={120} value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="e.g. Northstar Studio" /></label>{createError && <p className="dashboard-modal-error" role="alert">{createError}</p>}<div className="project-modal-actions"><button className="secondary-action" type="button" onClick={() => setShowCreate(false)} disabled={creating}>Cancel</button><button className="primary-action" type="submit" disabled={creating || !newName.trim()}>{creating ? "Creating…" : "Create app"}</button></div></form></AppModal>}
      {showGenerator && token && workspaceId && (
        <AIFullStackAppWizard
          token={token}
          workspaceId={workspaceId}
          initialBlueprint={pendingBlueprint}
          onClose={() => { setShowGenerator(false); setPendingBlueprint(null); }}
          onCreated={(app) => setApps((current) => [app, ...current.filter((item) => item.id !== app.id)])}
        />
      )}
      {showBlueprintGenerator && token && workspaceId && (
        <BlueprintGenerationModal
          token={token}
          workspaceId={workspaceId}
          onClose={() => setShowBlueprintGenerator(false)}
          onBuildFromBlueprint={(blueprint) => {
            setShowBlueprintGenerator(false);
            setPendingBlueprint(blueprint);
            setShowGenerator(true);
          }}
        />
      )}
      {renamingApp && <AppModal title="Rename app" onClose={() => { if (!renaming) setRenamingApp(null); }}><p>Update the name shown in your workspace and editor.</p><form className="dashboard-modal-form" onSubmit={(event) => void renameApp(event)}><label className="studio-field">App name<input autoFocus maxLength={120} value={appName} onChange={(event) => setAppName(event.target.value)} /></label>{renameError && <p className="dashboard-modal-error" role="alert">{renameError}</p>}<div className="project-modal-actions"><button className="secondary-action" type="button" onClick={() => setRenamingApp(null)} disabled={renaming}>Cancel</button><button className="primary-action" type="submit" disabled={renaming || !appName.trim() || appName.trim() === renamingApp.name}>{renaming ? "Saving…" : "Save name"}</button></div></form></AppModal>}
      {deletingApp && <AppModal title={`Delete “${deletingApp.name}”?`} onClose={() => { if (!deleting) setDeletingApp(null); }} danger><p>This permanently deletes the app, its pages, uploaded images, and stored records. This can’t be undone.</p><div className="project-modal-actions"><button className="secondary-action" type="button" onClick={() => setDeletingApp(null)} disabled={deleting}>Cancel</button><button className="danger-action" type="button" onClick={() => void deleteApp()} disabled={deleting}>{deleting ? "Deleting…" : "Delete app"}</button></div></AppModal>}
    </main>
  );
}
