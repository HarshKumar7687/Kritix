import { useEffect, useState, type FormEvent } from "react";
import { themePresets, type AppGenerationSpecification, type GeneratedAppPlan } from "@kritix/shared";
import { apiRequest } from "../api/client.js";
import type { StudioApp } from "./types.js";
import { readBlueprintDocument } from "./blueprintDocument.js";
import { takeBlueprintFileSelection } from "./blueprintFileSelection.js";

function lines(value: string, maximum: number): string[] {
  return Array.from(new Map(value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).map((item) => [item.toLowerCase(), item])).values()).slice(0, maximum);
}

function themeLabel(value: string): string {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function AIFullStackAppWizard({
  token,
  workspaceId,
  initialName = "",
  initialBlueprint = null,
  onClose,
  onCreated,
}: {
  token: string;
  workspaceId: string;
  initialName?: string;
  initialBlueprint?: { appName: string; blueprint: string } | null;
  onClose: () => void;
  onCreated: (app: StudioApp) => void;
}) {
  const [mode, setMode] = useState<"blueprint" | "manual">("blueprint");
  const [name, setName] = useState(initialBlueprint?.appName || initialName);
  const [description, setDescription] = useState(initialBlueprint?.blueprint || "");
  const [blueprintFileName, setBlueprintFileName] = useState(initialBlueprint ? `${initialBlueprint.appName}.bbp` : "");
  const [readingBlueprint, setReadingBlueprint] = useState(false);
  const [audience, setAudience] = useState("");
  const [featureText, setFeatureText] = useState("");
  const [pageText, setPageText] = useState("Home\nDashboard\nRecords");
  const [dataRequirements, setDataRequirements] = useState("");
  const [roleText, setRoleText] = useState("");
  const [theme, setTheme] = useState<(typeof themePresets)[number]>("frosted-glass");
  const [aiReady, setAiReady] = useState(false);
  const [aiLoading, setAiLoading] = useState(true);
  const [modelError, setModelError] = useState("");
  const [plan, setPlan] = useState<GeneratedAppPlan | null>(null);
  const [error, setError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<{ available: boolean }>("/api/ai/status", { signal: controller.signal }, token)
      .then(({ available }) => {
        if (controller.signal.aborted) return;
        setAiReady(available);
        if (!available) setModelError("The local AI service does not have its configured model available. Check Ollama and try again.");
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setModelError(caught instanceof Error ? caught.message : "The local AI service could not be reached.");
      })
      .finally(() => { if (!controller.signal.aborted) setAiLoading(false); });
    return () => controller.abort();
  }, [token]);

  const specification = (): AppGenerationSpecification => ({
    name: name.trim(),
    description: description.trim(),
    audience: audience.trim(),
    features: lines(featureText, 30),
    pages: lines(pageText, 20),
    dataRequirements: dataRequirements.trim(),
    roles: lines(roleText, 12),
    theme,
  });

  const generatePlan = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!aiReady || aiLoading || generating) return;
    if (mode === "blueprint" && (!blueprintFileName || description.trim().length < 40)) {
      setError("Upload a complete blueprint before generating the app.");
      return;
    }
    setGenerating(true);
    setError("");
    setPlan(null);
    try {
      const result = await apiRequest<{ plan: GeneratedAppPlan }>("/api/ai/generate-app", {
        method: "POST",
        body: JSON.stringify({ workspaceId, specification: specification() }),
      }, token);
      setPlan(result.plan);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The full-stack app plan could not be generated.");
    } finally {
      setGenerating(false);
    }
  };

  const createApp = async (): Promise<void> => {
    if (!plan || creating) return;
    setCreating(true);
    setError("");
    try {
      const result = await apiRequest<{ app: StudioApp }>("/api/ai/create-generated-app", {
        method: "POST",
        body: JSON.stringify({ workspaceId, name: name.trim(), theme, plan }),
      }, token);
      onCreated(result.app);
      window.location.assign(`/edit/${encodeURIComponent(result.app.id)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The generated app could not be created.");
    } finally {
      setCreating(false);
    }
  };

  const selectBlueprint = async (event: FormEvent<HTMLInputElement>): Promise<void> => {
    const file = takeBlueprintFileSelection(event.currentTarget);
    if (!file) return;
    setReadingBlueprint(true);
    setError("");
    setBlueprintFileName("");
    try {
      const text = await readBlueprintDocument(file);
      const appName = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 120);
      setDescription(text);
      setName(appName || "Generated app");
      setAudience("");
      setFeatureText("");
      setPageText("");
      setDataRequirements("");
      setRoleText("");
      setBlueprintFileName(file.name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The blueprint file could not be read.");
    } finally {
      setReadingBlueprint(false);
    }
  };

  return (
    <div className="ai-app-wizard-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !generating && !creating && !readingBlueprint) onClose(); }}>
      <section className="ai-app-wizard" role="dialog" aria-modal="true" aria-labelledby="ai-app-wizard-title">
        <header className="ai-app-wizard-header"><span className="ai-app-wizard-mark" aria-hidden="true">✦</span><div><p>KRITIX APP GENERATOR</p><h2 id="ai-app-wizard-title">{plan ? "Review your app plan" : mode === "blueprint" ? "Generate from your blueprint" : "Describe the app you want"}</h2></div><button type="button" onClick={onClose} disabled={generating || creating || readingBlueprint} aria-label="Close generator">×</button></header>
        {!plan ? <form className="ai-app-wizard-form" onSubmit={(event) => void generatePlan(event)}>
          <div className="ai-app-mode-switch" role="tablist" aria-label="App requirements source"><button type="button" role="tab" aria-selected={mode === "blueprint"} className={mode === "blueprint" ? "is-active" : ""} onClick={() => { setMode("blueprint"); setError(""); }}>Upload BBP</button><button type="button" role="tab" aria-selected={mode === "manual"} className={mode === "manual" ? "is-active" : ""} onClick={() => { setMode("manual"); setError(""); }}>Fill details</button></div>
          <div className="ai-app-wizard-intro"><strong>{mode === "blueprint" ? "Upload your complete blueprint to build the app." : "One brief creates the backend and frontend together."}</strong><span>{mode === "blueprint" ? "Kritix reads the requirements and generates entities, sample data, relationships, workflows, notifications, roles, permissions, app users, and pages." : "Kritix will build entities, sample data, relationships, workflows, notifications, roles, permissions, app users (default password 12345), and connected pages."}</span></div>
          {mode === "blueprint" ? <div className="ai-blueprint-panel">
            <label className={`ai-blueprint-drop${blueprintFileName ? " has-file" : ""}`}><span className="ai-blueprint-icon" aria-hidden="true">⇧</span><strong>{readingBlueprint ? "Reading blueprint…" : blueprintFileName || "Choose your BBP file"}</strong><small>{blueprintFileName ? `${description.length.toLocaleString()} characters extracted · customize name/theme below` : "Supports text .bbp, Word .docx, .txt, and .md · up to 12 MB"}</small><input type="file" aria-label="Upload your application blueprint" accept=".bbp,.docx,.txt,.md,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void selectBlueprint(event)} disabled={readingBlueprint || generating} /></label>
            {blueprintFileName && (
              <div className="ai-app-wizard-grid">
                <label className="studio-field">App name<input required maxLength={120} value={name} onChange={(event) => setName(event.currentTarget.value)} /></label>
                <label className="studio-field">Visual theme<select value={theme} onChange={(event) => setTheme(event.currentTarget.value as typeof theme)}>{themePresets.map((preset) => <option key={preset} value={preset}>{themeLabel(preset)}</option>)}</select></label>
              </div>
            )}
          </div> : <>
          <div className="ai-app-wizard-grid">
            <label className="studio-field">App name<input required autoFocus minLength={1} maxLength={120} value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="e.g. Employee Hub" /></label>
            <label className="studio-field">Visual theme<select value={theme} onChange={(event) => setTheme(event.currentTarget.value as typeof theme)}>{themePresets.map((preset) => <option key={preset} value={preset}>{themeLabel(preset)}</option>)}</select></label>
          </div>
          <label className="studio-field">What should the app do?<textarea required minLength={10} maxLength={60_000} value={description} onChange={(event) => setDescription(event.currentTarget.value)} placeholder="Describe the problem it solves, main workflow, and what users should be able to accomplish." rows={4} /></label>
          <div className="ai-app-wizard-grid">
            <label className="studio-field">Who will use it?<input maxLength={1_000} value={audience} onChange={(event) => setAudience(event.currentTarget.value)} placeholder="e.g. HR staff and managers" /></label>
            <label className="studio-field">Pages to include <small>One per line</small><textarea maxLength={1_600} value={pageText} onChange={(event) => setPageText(event.currentTarget.value)} rows={3} /></label>
            <label className="studio-field">Key features <small>One per line</small><textarea maxLength={7_500} value={featureText} onChange={(event) => setFeatureText(event.currentTarget.value)} rows={4} placeholder={"Employee directory\nLeave requests\nManager dashboard"} /></label>
            <label className="studio-field">Backend data <small>Entities, fields, and how they relate</small><textarea maxLength={3_000} value={dataRequirements} onChange={(event) => setDataRequirements(event.currentTarget.value)} rows={4} placeholder="Employees have a name, email, department, and manager. Leave requests belong to an employee." /></label>
            <label className="studio-field">User roles <small>Optional, one per line</small><textarea maxLength={1_000} value={roleText} onChange={(event) => setRoleText(event.currentTarget.value)} rows={2} placeholder={"Admin\nHR\nStaff"} /></label>
          </div>
          </>}
          {modelError && <p className="ai-app-wizard-error" role="status">{modelError}</p>}
          {error && <p className="ai-app-wizard-error" role="alert">{error}</p>}
          <footer className="ai-app-wizard-actions"><button type="button" className="secondary-action" onClick={onClose} disabled={generating || readingBlueprint}>Cancel</button><button type="submit" className="primary-action" disabled={generating || readingBlueprint || aiLoading || !aiReady || !name.trim() || description.trim().length < (mode === "blueprint" ? 40 : 10) || mode === "blueprint" && !blueprintFileName}>{generating ? <><span className="workspace-spinner" /> Designing your full-stack app…</> : mode === "blueprint" ? "Generate app from BBP" : "Generate app plan"}</button></footer>
        </form> : <div className="ai-app-plan-review">
          <div className="ai-blueprint-options"><label className="studio-field">App name<input required maxLength={120} value={name} onChange={(event) => setName(event.currentTarget.value)} /></label><label className="studio-field">Visual theme<select value={theme} onChange={(event) => setTheme(event.currentTarget.value as typeof theme)}>{themePresets.map((preset) => <option key={preset} value={preset}>{themeLabel(preset)}</option>)}</select></label></div>
          <p className="ai-app-plan-summary">{plan.summary}</p>
          <div className="ai-app-plan-counts">
            <span><strong>{plan.entities.length}</strong> entities</span>
            <span><strong>{plan.relationships.length}</strong> relationships</span>
            <span><strong>{plan.pages.length}</strong> pages</span>
            <span><strong>{plan.roles.length}</strong> roles</span>
            <span><strong>{plan.workflows?.length ?? 0}</strong> workflows</span>
            <span><strong>{plan.dataPermissions?.length ?? 0}</strong> data rules</span>
            <span><strong>{plan.users?.length ?? 0}</strong> app users</span>
          </div>
          <div className="ai-app-plan-columns">
            <section><h3>Backend entities</h3>{plan.entities.map((entity) => <article key={entity.name}><strong>{entity.name}</strong><small>Key: {entity.primaryKey.name} · {entity.fields.length} fields · 5 sample records</small><p>{entity.fields.map((field) => field.label).join(" · ") || "Primary key only"}</p></article>)}</section>
            <section><h3>Frontend pages</h3>{plan.pages.map((page) => <article key={page.id}><strong>{page.name}</strong><small>/{page.slug}</small><p>{page.ast.root.length} top-level sections</p></article>)}{plan.relationships.length > 0 && <div className="ai-app-plan-relations"><h3>Relationships</h3>{plan.relationships.map((relationship) => <p key={`${relationship.sourceEntity}-${relationship.fieldName}`}><strong>{relationship.name}</strong><span>{relationship.sourceEntity} → {relationship.targetEntity} · {relationship.type}</span></p>)}</div>}</section>
          </div>
          {plan.roles.length > 0 && <section className="ai-app-plan-roles"><h3>App roles and page access</h3>{plan.roles.map((role) => <span key={role.name}><strong>{role.name}</strong> {role.pages.join(", ") || "All pages"}</span>)}</section>}
          {(plan.workflows?.length ?? 0) > 0 && (
            <section className="ai-app-plan-roles">
              <h3>Workflows &amp; notifications</h3>
              {plan.workflows?.map((workflow) => (
                <span key={`${workflow.entityName}-${workflow.event}-${workflow.name}`}>
                  <strong>{workflow.name}</strong> {workflow.entityName} ({workflow.event})
                </span>
              ))}
            </section>
          )}
          {(plan.users?.length ?? 0) > 0 && (
            <section className="ai-app-plan-roles">
              <h3>Generated app users (default password: <code>12345</code>)</h3>
              {plan.users?.map((user) => (
                <span key={user.email}>
                  <strong>{user.email}</strong> {user.roleNames.join(", ") || "No role"}
                </span>
              ))}
            </section>
          )}
          <p className="ai-app-plan-note">Creates entities, sample records, workflows, notifications, role &amp; data permissions, and app users with default password <code>12345</code>.</p>
          {error && <p className="ai-app-wizard-error" role="alert">{error}</p>}
          <footer className="ai-app-wizard-actions"><button type="button" className="secondary-action" onClick={() => { setPlan(null); setError(""); }} disabled={creating}>Edit specifications</button><button type="button" className="primary-action" onClick={() => void createApp()} disabled={creating}>{creating ? "Creating app…" : "Create full-stack app"}</button></footer>
        </div>}
      </section>
    </div>
  );
}
