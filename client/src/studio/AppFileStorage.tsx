import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { apiRequest } from "../api/client.js";

interface AppFile {
  id: string;
  name: string;
  contentType: string;
  size: number;
  createdAt: string;
  url: string;
}

const acceptedTypes = new Set(["application/pdf", "text/plain", "text/csv", "application/json", "application/zip"]);
const maxFileSize = 25 * 1024 * 1024;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AppFileStorage({ appId, token }: { appId: string; token: string | null }) {
  const [files, setFiles] = useState<AppFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (): Promise<void> => {
    if (!token) return;
    const result = await apiRequest<{ files: AppFile[] }>(`/api/apps/${appId}/files`, {}, token);
    setFiles(result.files);
  }, [appId, token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void refresh().catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Files could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const uploadFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !token) return;
    if (!acceptedTypes.has(file.type)) {
      setError("Upload a PDF, plain text, CSV, JSON, or ZIP file.");
      return;
    }
    if (file.size === 0 || file.size > maxFileSize) {
      setError(file.size === 0 ? "The selected file is empty." : "Files must be 25 MB or smaller.");
      return;
    }
    setUploading(true);
    setError("");
    setNotice("");
    try {
      await apiRequest<{ file: AppFile }>(`/api/apps/${appId}/files?filename=${encodeURIComponent(file.name)}`, {
        method: "POST", headers: { "Content-Type": file.type }, body: file,
      }, token);
      await refresh();
      setNotice(`${file.name} uploaded.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The file could not be uploaded.");
    } finally {
      setUploading(false);
    }
  };

  const deleteFile = async (file: AppFile): Promise<void> => {
    if (!token || !window.confirm(`Delete ${file.name} from this app?`)) return;
    setError("");
    setNotice("");
    try {
      await apiRequest<void>(`/api/apps/${appId}/files/${file.id}`, { method: "DELETE" }, token);
      setFiles((current) => current.filter((item) => item.id !== file.id));
      setNotice(`${file.name} deleted.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The file could not be deleted.");
    }
  };

  const copyFileUrl = async (file: AppFile): Promise<void> => {
    try {
      await navigator.clipboard.writeText(new URL(file.url, window.location.origin).href);
      setNotice(`Link copied for ${file.name}.`);
    } catch {
      setError("Clipboard access is unavailable. Open the file and copy its address from the browser.");
    }
  };

  return <section className="backend-section-panel app-file-storage">
    <div className="backend-section-heading"><div><p className="backend-eyebrow">APP ASSETS</p><h2>File storage</h2><p>Store reusable PDFs, text, CSV, JSON, and ZIP assets with this app. Maximum file size is 25 MB.</p></div><label className={`backend-button primary app-file-upload${uploading ? " is-busy" : ""}`}>{uploading ? "Uploading…" : "＋ Upload file"}<input type="file" accept=".pdf,.txt,.csv,.json,.zip,application/pdf,text/plain,text/csv,application/json,application/zip" disabled={uploading} onChange={(event) => void uploadFile(event)} /></label></div>
    {error && <div className="backend-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")}>Dismiss</button></div>}
    {notice && <div className="backend-notice" role="status">✓ {notice}</div>}
    {loading ? <div className="backend-loading"><span className="workspace-spinner" /><p>Loading stored files…</p></div> : files.length ? <div className="app-file-list">
      {files.map((file) => <article className="app-file-row" key={file.id}><span className="app-file-icon" aria-hidden="true">▤</span><div className="app-file-info"><strong title={file.name}>{file.name}</strong><small>{file.contentType} · {formatSize(file.size)} · {new Date(file.createdAt).toLocaleDateString()}</small></div><div className="backend-row-actions"><a href={file.url} target="_blank" rel="noopener noreferrer">Download</a><button type="button" onClick={() => void copyFileUrl(file)}>Copy link</button><button type="button" className="is-danger" onClick={() => void deleteFile(file)}>Delete</button></div></article>)}
    </div> : <div className="backend-empty-state compact"><span>▤</span><h3>No files uploaded yet</h3><p>Upload a reusable document or data file for your app.</p></div>}
  </section>;
}
