import { AuthScreen } from "../auth/AuthScreen.js";
import { useAuth } from "../auth/AuthContext.js";
import { AuthenticatedWorkspaceRoute } from "./ProjectRoute.js";

function LoadingWorkspace() {
  return <main className="workspace-loading min-h-screen"><span className="workspace-spinner" aria-hidden="true" /><p>Opening your workspace…</p></main>;
}

export function WorkspaceGate() {
  const { token, user, loading } = useAuth();
  if (loading) return <LoadingWorkspace />;
  if (!token || !user) return <AuthScreen />;
  return <AuthenticatedWorkspaceRoute />;
}
