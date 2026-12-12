import type { StudioApp } from "./types.js";
import { AppearanceToggle } from "./StudioAppearance.js";

export type DeviceMode = "desktop" | "tablet" | "mobile";
export type SaveState = "saved" | "saving" | "dirty" | "error";

const devices: Array<{ id: DeviceMode; label: string; icon: string }> = [
  { id: "desktop", label: "Desktop", icon: "desktop_windows" },
  { id: "tablet", label: "Tablet", icon: "tablet_android" },
  { id: "mobile", label: "Mobile", icon: "smartphone" },
];

export function StudioHeader({
  app,
  saveState,
  device,
  canUndo,
  canRedo,
  publishing,
  onUndo,
  onRedo,
  onDeviceChange,
  onPublish,
  onLogout,
}: {
  app: StudioApp;
  saveState: SaveState;
  device: DeviceMode;
  canUndo: boolean;
  canRedo: boolean;
  publishing: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDeviceChange: (device: DeviceMode) => void;
  onPublish: () => void;
  onLogout: () => void;
}) {
  const statusLabel: Record<SaveState, string> = {
    saved: "All changes saved",
    saving: "Saving changes",
    dirty: "Unsaved changes",
    error: "Could not save changes",
  };

  return (
    <header className="command-bar">
      <div className="command-brand-group">
        <a className="studio-brand command-brand" href="/" aria-label="Kritix Studio home">
          <span className="studio-mark" aria-hidden="true">K</span>
          <span>Kritix<span className="brand-muted"> Studio</span></span>
        </a>
        <span className="command-divider" aria-hidden="true" />
        <div className="document-name"><span>{app.name}</span><small>{app.slug}</small></div>
      </div>

      <div className="command-center">
        <div className="history-controls" role="group" aria-label="Edit history">
          <button className="icon-button material-symbols-outlined" type="button" onClick={onUndo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">undo</button>
          <button className="icon-button material-symbols-outlined" type="button" onClick={onRedo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">redo</button>
        </div>
        <div className="device-switcher" role="group" aria-label="Preview size">
          {devices.map((item) => (
            <button key={item.id} type="button" className={device === item.id ? "is-active" : ""} aria-pressed={device === item.id} aria-label={`${item.label} preview`} title={`${item.label} preview`} onClick={() => onDeviceChange(item.id)}>
              <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="command-actions">
        <AppearanceToggle />
        <span className={`save-indicator is-${saveState}`} role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">{saveState === "saving" ? "sync" : saveState === "error" ? "error" : saveState === "dirty" ? "edit" : "check_circle"}</span>
          {statusLabel[saveState]}
        </span>
        {app.isPublished && <a className="live-link" href={`/live/${encodeURIComponent(app.slug)}`} target="_blank" rel="noopener noreferrer">View live <span className="material-symbols-outlined" aria-hidden="true">open_in_new</span></a>}
        <button className="primary-action publish-action" type="button" onClick={onPublish} disabled={publishing || saveState === "error"}>
          {publishing ? "Publishing…" : app.isPublished ? "Update live app" : "Publish"}
        </button>
        <button className="user-menu-button material-symbols-outlined" type="button" onClick={onLogout} aria-label="Sign out" title="Sign out">logout</button>
      </div>
    </header>
  );
}
