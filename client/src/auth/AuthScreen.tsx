import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "./AuthContext.js";
import { PasswordVisibilityInput } from "../PasswordVisibilityInput.js";
import { applyDocumentSeo, DEFAULT_SEO_DESCRIPTION, DEFAULT_SEO_TITLE } from "../seo/documentMeta.js";

export function AuthScreen() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    applyDocumentSeo({
      title: DEFAULT_SEO_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
      robots: "index, follow",
      canonicalPath: "/",
    });
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "register") await register({ name, workspaceName, email, password });
      else await login({ email, password });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Your account could not be opened.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-screen min-h-screen">
      <div className="auth-orb auth-orb-one" aria-hidden="true" />
      <div className="auth-orb auth-orb-two" aria-hidden="true" />
      <section className="auth-card" aria-labelledby="auth-title">
        <a className="studio-brand auth-brand" href="/" aria-label="Kritix Studio home">
          <span className="studio-mark" aria-hidden="true">K</span>
          <span>Kritix<span className="brand-muted"> Studio</span></span>
        </a>
        <p className="eyebrow">YOUR CREATIVE WORKSPACE</p>
        <h1 id="auth-title">{mode === "register" ? "Create your workspace" : "Welcome back"}</h1>
        <p className="auth-copy">{mode === "register" ? "Set up an account to start building your app." : "Sign in to continue building your apps."}</p>

        <div className="auth-tabs" role="tablist" aria-label="Account action">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "is-active" : ""} onClick={() => { setMode("login"); setError(""); }}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "is-active" : ""} onClick={() => { setMode("register"); setError(""); }}>Create account</button>
        </div>

        <form className="auth-form" onSubmit={submit}>
          {mode === "register" && (
            <>
              <label className="studio-field">Your name<input autoComplete="name" value={name} onChange={(event) => setName(event.currentTarget.value)} minLength={1} maxLength={120} required /></label>
              <label className="studio-field">Workspace name<input autoComplete="organization" value={workspaceName} onChange={(event) => setWorkspaceName(event.currentTarget.value)} minLength={1} maxLength={120} required /></label>
            </>
          )}
          <label className="studio-field">Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.currentTarget.value)} maxLength={254} required /></label>
          <label className="studio-field">Password<PasswordVisibilityInput autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.currentTarget.value)} minLength={mode === "register" ? 6 : 1} maxLength={128} required /></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="primary-action auth-submit" type="submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "register" ? "Create workspace" : "Sign in"}
          </button>
        </form>
        <p className="auth-footnote">Your workspace and apps stay scoped to your account.</p>
      </section>
    </main>
  );
}
