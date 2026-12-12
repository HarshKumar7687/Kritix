import { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import type { StudioApp } from "./types.js";

interface VersionSummary {
  id: string;
  version: number;
  name: string;
  activeTheme: string;
  isPublished: boolean;
  action: "initial" | "edit" | "publish" | "unpublish" | "restore";
  createdAt: string;
}

const actionLabel: Record<VersionSummary["action"], string> = {
  initial: "Created",
  edit: "Saved edit",
  publish: "Published",
  unpublish: "Unpublished",
  restore: "Before restore",
};

export function AppVersionHistory({ app, token }: { app: StudioApp; token: string | null }) {
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoading(true);
    void apiRequest<{ versions: VersionSummary[] }>(`/api/apps/${app.id}/versions`, { signal: controller.signal }, token)
      .then(({ versions: result }) => { if (!controller.signal.aborted) setVersions(result); })
      .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Version history could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [app.id, token]);

  const restore = async (version: VersionSummary): Promise<void> => {
    if (!token || restoringId) return;
    if (!window.confirm(`Restore “${version.name}” from version ${version.version}? The current app will be saved in history first.`)) return;
    setRestoringId(version.id);
    setError("");
    setNotice("");
    try {
      await apiRequest<{ app: StudioApp }>(`/api/apps/${app.id}/versions/${version.id}/restore`, {
        method: "POST", body: JSON.stringify({ expectedVersion: app.version }),
      }, token);
      setNotice(`Version ${version.version} restored. Opening the frontend editor…`);
      window.setTimeout(() => window.location.assign(`/frontend/${encodeURIComponent(app.id)}`), 350);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That version could not be restored.");
      setRestoringId("");
    }
  };

  return <section className="backend-section-panel app-version-history">
    <div className="backend-section-heading"><div><p className="backend-eyebrow">RECOVERY</p><h2>App version history</h2><p>Each saved design and publish change is kept as a restorable snapshot. Up to 100 versions are retained.</p></div><span className="backend-app-pill">Current v{app.version}</span></div>
    {error && <div className="backend-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")}>Dismiss</button></div>}
    {notice && <div className="backend-notice" role="status">{notice}</div>}
    {loading ? <div className="backend-loading"><span className="workspace-spinner" /><p>Loading version history…</p></div> : versions.length ? <div className="app-version-list">
      {versions.map((version) => <article className="app-version-row" key={version.id}>
        <span className="app-version-mark" aria-hidden="true">{version.version === app.version ? "●" : "↺"}</span>
        <div className="app-version-info"><div><strong>Version {version.version}</strong>{version.version === app.version && <span className="app-version-current">Current</span>}<span className="app-version-action">{actionLabel[version.action]}</span></div><p>{version.name} · {version.activeTheme} theme · {version.isPublished ? "Published" : "Draft"}</p><time dateTime={version.createdAt}>{new Date(version.createdAt).toLocaleString()}</time></div>
        <button className="backend-button secondary" type="button" disabled={version.version === app.version || Boolean(restoringId)} onClick={() => void restore(version)}>{restoringId === version.id ? "Restoring…" : "Restore"}</button>
      </article>)}
    </div> : <div className="backend-empty-state compact"><span>↺</span><h3>No saved versions yet</h3><p>Version snapshots appear as you edit, publish, or restore this app.</p></div>}
  </section>;
}
