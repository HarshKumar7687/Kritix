import { useEffect, useRef, useState, type FormEvent } from "react";
import { ASTRenderer } from "./renderer/ASTRenderer.js";
import { RuntimeNotificationProvider, useRuntimeNotifications } from "./renderer/RuntimeDataContext.js";
import { ApiClientError, apiRequest } from "./api/client.js";
import { useTheme } from "./theme/ThemeProvider.js";
import type { StudioApp } from "./studio/types.js";
import type { AppPage } from "@kritix/shared";
import { LivePageNavigation } from "./LivePageNavigation.js";
import { PasswordVisibilityInput } from "./PasswordVisibilityInput.js";
import { applyDocumentSeo } from "./seo/documentMeta.js";

type LivePage = Pick<AppPage, "id" | "name" | "slug" | "ast">;
type LiveAppData = Pick<StudioApp, "name" | "slug" | "activeTheme" | "ast"> & { pages?: LivePage[] };
type LiveEndUser = { id: string; name: string; email: string } | null;
type LiveAppState =
  | { status: "loading" }
  | { status: "auth-required"; message: string }
  | { status: "ready"; app: LiveAppData; user: LiveEndUser }
  | { status: "error"; message: string };

function sessionKey(appSlug: string): string {
  return `kritix:end-user:${appSlug}`;
}

function storedToken(appSlug: string): string | null {
  try { return window.sessionStorage.getItem(sessionKey(appSlug)); }
  catch { return null; }
}

function mustChangeStoredPassword(appSlug: string): boolean {
  try { return window.sessionStorage.getItem(`${sessionKey(appSlug)}:change-password`) === "true"; }
  catch { return false; }
}

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - Date.parse(isoDate);
  if (!Number.isFinite(diffMs) || diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(isoDate).toLocaleDateString();
}

function LiveNotificationBell() {
  const { notifications, unreadCount, markAsRead, markAllAsRead, deleteNotification } = useRuntimeNotifications();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="live-notif-wrap" ref={containerRef}>
      <button
        type="button"
        className={`live-notif-bell${unreadCount > 0 ? " has-unread" : ""}`}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="material-symbols-outlined" aria-hidden="true">notifications</span>
        {unreadCount > 0 && <span className="live-notif-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && (
        <section className="live-notif-popover" role="dialog" aria-label="In-app notifications">
          <header className="live-notif-header">
            <div>
              <strong>Notifications</strong>
              <small>{unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}</small>
            </div>
            {unreadCount > 0 && (
              <button type="button" className="live-notif-mark-all" onClick={() => void markAllAsRead()}>
                Mark all read
              </button>
            )}
          </header>
          <div className="live-notif-list">
            {notifications.length === 0 ? (
              <div className="live-notif-empty">
                <span className="material-symbols-outlined" aria-hidden="true">notifications_none</span>
                <p>No notifications yet. Activity and data updates will appear here.</p>
              </div>
            ) : (
              notifications.map((item) => (
                <article key={item.id} className={`live-notif-item is-${item.kind}${item.isRead ? " is-read" : " is-unread"}`}>
                  <button
                    type="button"
                    className="live-notif-item-body"
                    onClick={() => { if (!item.isRead) void markAsRead(item.id); }}
                  >
                    <div className="live-notif-item-top">
                      <strong>{item.title}</strong>
                      <time dateTime={item.createdAt}>{formatRelativeTime(item.createdAt)}</time>
                    </div>
                    <p>{item.message}</p>
                    {item.entityName && <span className="live-notif-tag">{item.entityName}</span>}
                  </button>
                  <button
                    type="button"
                    className="live-notif-delete"
                    aria-label={`Dismiss ${item.title}`}
                    title="Dismiss"
                    onClick={() => void deleteNotification(item.id)}
                  >
                    ×
                  </button>
                </article>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function LiveToastContainer() {
  const { toasts, dismissToast } = useRuntimeNotifications();
  if (toasts.length === 0) return null;
  return (
    <div className="live-toast-stack" role="region" aria-label="Recent notifications" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`live-toast is-${toast.kind}`} role="status">
          <span className="live-toast-icon" aria-hidden="true">
            {toast.kind === "success" ? "✓" : toast.kind === "warning" ? "!" : "i"}
          </span>
          <div className="live-toast-copy">
            <strong>{toast.title}</strong>
            <p>{toast.message}</p>
          </div>
          <button type="button" className="live-toast-close" aria-label="Dismiss notification" onClick={() => dismissToast(toast.id)}>×</button>
        </div>
      ))}
    </div>
  );
}

export function LiveApp({ appSlug, pageSlug }: { appSlug: string; pageSlug?: string | undefined }) {
  const [state, setState] = useState<LiveAppState>({ status: "loading" });
  const [token, setToken] = useState<string | null>(() => storedToken(appSlug));
  const [mustChangePassword, setMustChangePassword] = useState(() => mustChangeStoredPassword(appSlug));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [changePasswordError, setChangePasswordError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  const [changePasswordPending, setChangePasswordPending] = useState(false);
  const { setPreset } = useTheme();

  useEffect(() => {
    if (mustChangePassword) return;
    const controller = new AbortController();
    setState({ status: "loading" });
    const pageQuery = pageSlug ? `?page=${encodeURIComponent(pageSlug)}` : "";
    void apiRequest<{ app: LiveAppData; user?: LiveEndUser }>(
      `/api/runtime/${encodeURIComponent(appSlug)}${pageQuery}`,
      { signal: controller.signal },
      token,
    )
      .then(({ app, user }) => {
        if (controller.signal.aborted) return;
        const pagePath = pageSlug ? `/live/${encodeURIComponent(appSlug)}/${encodeURIComponent(pageSlug)}` : `/live/${encodeURIComponent(appSlug)}`;
        applyDocumentSeo({
          title: `${app.name} — Built with Kritix Studio`,
          description: `Open ${app.name}, a live web application built with Kritix Studio no-code & AI builder.`,
          robots: "index, follow",
          canonicalPath: pagePath,
        });
        setPreset(app.activeTheme);
        setState({ status: "ready", app, user: user ?? null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiClientError && error.status === 401) {
          if (token) {
            try { window.sessionStorage.removeItem(sessionKey(appSlug)); } catch { /* Session storage may be unavailable. */ }
            setToken(null);
          }
          setState({ status: "auth-required", message: "Sign in with an account provided by this app’s administrator." });
          return;
        }
        setState({ status: "error", message: error instanceof Error ? error.message : "This app could not be loaded." });
      });
    return () => controller.abort();
  }, [appSlug, mustChangePassword, pageSlug, setPreset, token]);

  async function signIn(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setLoginError("");
    setLoginPending(true);
    try {
      const result = await apiRequest<{ accessToken: string; mustChangePassword: boolean }>(
        `/api/runtime/${encodeURIComponent(appSlug)}/auth/login`,
        { method: "POST", body: JSON.stringify({ email, password }) },
      );
      try { window.sessionStorage.setItem(sessionKey(appSlug), result.accessToken); } catch { /* The session remains available in memory for this tab. */ }
      try { window.sessionStorage.setItem(`${sessionKey(appSlug)}:change-password`, String(result.mustChangePassword)); } catch { /* The session remains available in memory for this tab. */ }
      setToken(result.accessToken);
      setMustChangePassword(result.mustChangePassword);
      setPassword("");
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Sign in failed. Check your credentials and try again.");
    } finally {
      setLoginPending(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault(); setChangePasswordError("");
    if (!token) { setChangePasswordError("Your sign-in session expired. Sign in again with the temporary password."); return; }
    if (newPassword.length < 5) { setChangePasswordError("Use at least 5 characters for the new password."); return; }
    if (newPassword !== confirmPassword) { setChangePasswordError("The new passwords do not match."); return; }
    setChangePasswordPending(true);
    try {
      await apiRequest<{ mustChangePassword: false }>(`/api/runtime/${encodeURIComponent(appSlug)}/auth/change-password`, {
        method: "POST", body: JSON.stringify({ currentPassword, newPassword }),
      }, token);
      try { window.sessionStorage.setItem(`${sessionKey(appSlug)}:change-password`, "false"); } catch { /* The session stays in memory if storage is unavailable. */ }
      setMustChangePassword(false); setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
    } catch (error) { setChangePasswordError(error instanceof Error ? error.message : "The password could not be changed."); }
    finally { setChangePasswordPending(false); }
  }

  function signOut(): void {
    try { window.sessionStorage.removeItem(sessionKey(appSlug)); } catch { /* Session storage may be unavailable. */ }
    try { window.sessionStorage.removeItem(`${sessionKey(appSlug)}:change-password`); } catch { /* Session storage may be unavailable. */ }
    setToken(null);
    setMustChangePassword(false);
  }

  if (state.status === "loading" || mustChangePassword) {
    if (mustChangePassword) return <main className="auth-screen live-auth-screen min-h-screen"><span className="auth-orb auth-orb-one" aria-hidden="true" /><span className="auth-orb auth-orb-two" aria-hidden="true" /><section className="auth-card live-auth-card"><span className="studio-mark" aria-hidden="true">K</span><h1>Set your password</h1><p className="auth-copy">For your first sign-in, choose a new password before opening this app.</p><form className="auth-form" onSubmit={(event) => void changePassword(event)}><label className="studio-field">Temporary password<PasswordVisibilityInput autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.currentTarget.value)} required maxLength={128} /></label><label className="studio-field">New password<PasswordVisibilityInput autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.currentTarget.value)} required minLength={5} maxLength={128} /></label><label className="studio-field">Confirm new password<PasswordVisibilityInput autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.currentTarget.value)} required minLength={5} maxLength={128} /></label>{changePasswordError && <p className="auth-error" role="alert">{changePasswordError}</p>}<button className="primary-action auth-submit" type="submit" disabled={changePasswordPending}>{changePasswordPending ? "Updating password…" : "Change password"}</button><button className="quiet-action live-auth-signout" type="button" onClick={signOut}>Sign out</button></form></section></main>;
    return <main className="live-state min-h-screen" aria-live="polite"><span className="workspace-spinner" aria-hidden="true" /><p>Loading app…</p></main>;
  }
  if (state.status === "auth-required") {
    return (
      <main className="auth-screen live-auth-screen min-h-screen">
        <span className="auth-orb auth-orb-one" aria-hidden="true" /><span className="auth-orb auth-orb-two" aria-hidden="true" />
        <section className="auth-card live-auth-card">
          <span className="studio-mark" aria-hidden="true">K</span>
          <h1>Sign in to continue</h1>
          <p className="auth-copy">{state.message}</p>
          <form className="auth-form" onSubmit={(event) => void signIn(event)}>
            <label className="studio-field">Email<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label>
            <label className="studio-field">Password<PasswordVisibilityInput autoComplete="current-password" value={password} onChange={(event) => setPassword(event.currentTarget.value)} required maxLength={128} /></label>
            {loginError && <p className="auth-error" role="alert">{loginError}</p>}
            <button className="primary-action auth-submit" type="submit" disabled={loginPending}>{loginPending ? "Signing in…" : "Sign in"}</button>
          </form>
        </section>
      </main>
    );
  }
  if (state.status === "error") {
    return <main className="live-state min-h-screen"><section className="live-error-card"><span className="studio-mark" aria-hidden="true">K</span><h1>This app isn’t available</h1><p>{state.message}</p><a className="quiet-action" href="/">Open Kritix Studio</a></section></main>;
  }

  const pages = state.app.pages?.length ? state.app.pages : [{ id: "home", name: "Home", slug: "home", ast: state.app.ast }];
  const page = pageSlug
    ? pages.find((item) => item.slug === pageSlug)
    : pages.find((item) => item.slug === "home") ?? pages[0];
  if (!page) {
    return <main className="live-state min-h-screen"><section className="live-error-card"><h1>Page unavailable</h1><p>This page does not exist or your role cannot view it.</p><a className="quiet-action" href={`/live/${encodeURIComponent(state.app.slug)}`}>Go to an available page</a></section></main>;
  }

  return (
    <RuntimeNotificationProvider appSlug={state.app.slug} token={token}>
      <main className="live-app min-h-screen" data-live-app={state.app.slug}>
        <header className="live-app-topbar">
          <a className="live-app-title" href={`/live/${encodeURIComponent(state.app.slug)}`}>{state.app.name}</a>
          <LivePageNavigation appName={state.app.name} appSlug={state.app.slug} pages={pages} activePageId={page.id} />
          <div className="live-runtime-session">
            {token && <LiveNotificationBell />}
            {token && (
              <>
                <span className="live-runtime-status" title={state.user?.email ?? undefined}>
                  {state.user?.name || "Signed in"}
                </span>
                <button className="live-signout-button" type="button" onClick={signOut}>Sign out</button>
              </>
            )}
          </div>
        </header>
        <ASTRenderer className="live-app-renderer" ast={page.ast} appSlug={state.app.slug} runtimeToken={token} />
        <LiveToastContainer />
      </main>
    </RuntimeNotificationProvider>
  );
}
