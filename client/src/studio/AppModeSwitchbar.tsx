import type { MouseEvent } from "react";

export type AppWorkspaceMode = "backend" | "frontend";

export function AppModeSwitchbar({ appId, active, busy = false, onNavigate }: {
  appId: string;
  active: AppWorkspaceMode;
  busy?: boolean;
  onNavigate?: ((href: string) => void) | undefined;
}) {
  const frontendHref = `/frontend/${encodeURIComponent(appId)}`;
  const backendHref = `/backend/${encodeURIComponent(appId)}`;
  const handleClick = (event: MouseEvent<HTMLAnchorElement>, href: string, mode: AppWorkspaceMode): void => {
    if (mode === active || busy) {
      event.preventDefault();
      return;
    }
    if (onNavigate) {
      event.preventDefault();
      onNavigate(href);
    }
  };

  return <nav className="app-mode-switchbar" aria-label="App workspace">
    <span className="app-mode-switchbar-label">WORKSPACE</span>
    <div className="app-mode-switcher">
      <a href={frontendHref} className={active === "frontend" ? "is-active" : ""} aria-current={active === "frontend" ? "page" : undefined} aria-disabled={busy || undefined} onClick={(event) => handleClick(event, frontendHref, "frontend")}><span className="material-symbols-outlined" aria-hidden="true">web</span>Frontend</a>
      <a href={backendHref} className={active === "backend" ? "is-active" : ""} aria-current={active === "backend" ? "page" : undefined} aria-disabled={busy || undefined} onClick={(event) => handleClick(event, backendHref, "backend")}><span className="material-symbols-outlined" aria-hidden="true">database</span>Backend</a>
    </div>
    {busy && <span className="app-mode-switchbar-saving" role="status">Saving before switching…</span>}
  </nav>;
}
