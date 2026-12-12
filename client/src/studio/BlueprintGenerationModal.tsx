import { useState, type FormEvent } from "react";
import { apiRequest } from "../api/client.js";

interface GeneratedBlueprint {
  appName: string;
  blueprint: string;
}

function blueprintFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${slug || "kritix-app"}.bbp`;
}

export function BlueprintGenerationModal({
  token,
  workspaceId,
  onClose,
  onBuildFromBlueprint,
}: {
  token: string;
  workspaceId: string;
  onClose: () => void;
  onBuildFromBlueprint?: (blueprint: GeneratedBlueprint) => void;
}) {
  const [description, setDescription] = useState("");
  const [blueprint, setBlueprint] = useState<GeneratedBlueprint | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  const downloadBlueprint = (document: GeneratedBlueprint): void => {
    const file = new Blob([document.blueprint], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = blueprintFilename(document.appName);
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };

  const generateBlueprint = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (generating) return;
    setGenerating(true);
    setError("");
    setBlueprint(null);
    try {
      const result = await apiRequest<{ blueprint: GeneratedBlueprint }>("/api/ai/generate-blueprint", {
        method: "POST",
        body: JSON.stringify({ workspaceId, description: description.trim() }),
      }, token);
      setBlueprint(result.blueprint);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "The BBP could not be generated.";
      setError(message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="ai-app-wizard-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !generating) onClose(); }}>
      <section className="ai-app-wizard bbp-generator-modal" role="dialog" aria-modal="true" aria-labelledby="bbp-generator-title">
        <header className="ai-app-wizard-header">
          <span className="ai-app-wizard-mark" aria-hidden="true">✦</span>
          <div><p>KRITIX BLUEPRINT GENERATOR</p><h2 id="bbp-generator-title">Describe your app idea</h2></div>
          <button type="button" onClick={onClose} disabled={generating} aria-label="Close BBP generator">×</button>
        </header>
        <form className="ai-app-wizard-form" onSubmit={(event) => void generateBlueprint(event)}>
          <div className="ai-app-wizard-intro"><strong>Start with a short description.</strong><span>Kritix expands it into a detailed BBP with pages, roles, workflows, entities, relationships, permissions, and design requirements.</span></div>
          <label className="studio-field">What should your app do?<small>Describe who it is for, what problem it solves, and the main things people need to do.</small>
            <textarea autoFocus required minLength={20} maxLength={5_000} rows={6} value={description} onChange={(event) => setDescription(event.currentTarget.value)} placeholder="For example: An employee management app for a growing company. HR manages employees and departments, staff can view their profiles and request leave, and managers approve requests and check attendance." />
          </label>
          <div className="bbp-generator-guidance"><span aria-hidden="true">✧</span><p>Download the generated <strong>.bbp</strong>, then upload it in <strong>Build with AI → Upload BBP</strong> to create the full app.</p></div>
          {blueprint && (
            <div className="bbp-generator-result" role="status">
              <div><strong>{blueprint.appName}.bbp is ready</strong><span>Download the blueprint or build the full-stack app immediately.</span></div>
              <div className="ai-app-wizard-actions">
                <button type="button" className="secondary-action" onClick={() => downloadBlueprint(blueprint)}>Download BBP <span aria-hidden="true">↓</span></button>
                {onBuildFromBlueprint && (
                  <button type="button" className="primary-action" onClick={() => onBuildFromBlueprint(blueprint)}>Build app from BBP →</button>
                )}
              </div>
            </div>
          )}
          {error && <p className="ai-app-wizard-error" role="alert">{error}</p>}
          <footer className="ai-app-wizard-actions">
            <button type="button" className="secondary-action" onClick={onClose} disabled={generating}>Close</button>
            <button type="submit" className="primary-action" disabled={generating || description.trim().length < 20}>{generating ? <><span className="workspace-spinner" /> Generating BBP…</> : "Generate BBP"}</button>
          </footer>
        </form>
      </section>
    </div>
  );
}
