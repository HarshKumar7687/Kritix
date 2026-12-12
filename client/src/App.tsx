import { AuthProvider } from "./auth/AuthContext.js";
import { LiveApp } from "./LiveApp.js";
import { ThemeProvider } from "./theme/ThemeProvider.js";
import { WorkspaceGate } from "./studio/WorkspaceGate.js";
import { StudioAppearanceProvider } from "./studio/StudioAppearance.js";

function RouteResolver() {
  const match = /^\/live\/([^/]+)(?:\/([^/]+))?\/?$/.exec(window.location.pathname);
  if (match?.[1]) {
    let appSlug = match[1];
    let pageSlug = match[2];
    try { appSlug = decodeURIComponent(appSlug); if (pageSlug) pageSlug = decodeURIComponent(pageSlug); } catch { /* Keep the raw path for the API to reject. */ }
    return <LiveApp key={appSlug} appSlug={appSlug} pageSlug={pageSlug} />;
  }
  return <AuthProvider><StudioAppearanceProvider><WorkspaceGate /></StudioAppearanceProvider></AuthProvider>;
}

export function App() {
  return (
    <ThemeProvider initialTheme="obsidian-cyber">
      <RouteResolver />
    </ThemeProvider>
  );
}
