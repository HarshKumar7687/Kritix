import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { type AppAst } from "@kritix/shared";
import { apiRequest } from "../api/client.js";
import { parseGeneratedAst } from "./astMerge.js";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  baseAst?: AppAst;
  proposal?: AppAst;
  streaming?: boolean;
  error?: string;
  applyMessage?: string;
}

interface ChatStreamCallbacks {
  onToken: (token: string) => void;
}

function safeMarkdownHref(value: string): string | null {
  try {
    const url = new URL(value, window.location.origin);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function InlineMarkdown({ source }: { source: string }) {
  const tokenPattern = /(`[^`]+`|\*\*.+?\*\*|~~.+?~~|\*[^*\n]+\*|\[[^\]]+\]\([^)]+\))/g;
  const output: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenPattern.exec(source)) !== null) {
    if (match.index > lastIndex) output.push(source.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${match.index}-${token}`;
    if (token.startsWith("**")) output.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("~~")) output.push(<del key={key}>{token.slice(2, -2)}</del>);
    else if (token.startsWith("*")) output.push(<em key={key}>{token.slice(1, -1)}</em>);
    else if (token.startsWith("`")) output.push(<code key={key}>{token.slice(1, -1)}</code>);
    else {
      const splitAt = token.indexOf("](");
      const label = token.slice(1, splitAt);
      const href = safeMarkdownHref(token.slice(splitAt + 2, -1));
      output.push(href
        ? <a key={key} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
        : label);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < source.length) output.push(source.slice(lastIndex));
  return <>{output}</>;
}

function MarkdownMessage({ source }: { source: string }) {
  const lines = source.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let ordered = false;
  let code: string[] | null = null;
  let codeLanguage = "";

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return;
    blocks.push(<p key={`p-${blocks.length}`}><InlineMarkdown source={paragraph.join(" ")} /></p>);
    paragraph = [];
  };
  const flushList = (): void => {
    if (list.length === 0) return;
    const Tag = ordered ? "ol" : "ul";
    blocks.push(<Tag key={`list-${blocks.length}`}>{list.map((item, index) => <li key={`${index}-${item}`}><InlineMarkdown source={item} /></li>)}</Tag>);
    list = [];
  };
  const flushText = (): void => { flushParagraph(); flushList(); };

  lines.forEach((line, index) => {
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flushText();
      if (code === null) {
        code = [];
        codeLanguage = fence[1] ?? "";
      } else {
        blocks.push(<pre key={`code-${blocks.length}`} data-language={codeLanguage || undefined}><code>{code.join("\n")}</code></pre>);
        code = null;
        codeLanguage = "";
      }
      return;
    }
    if (code !== null) {
      code.push(line);
      if (index === lines.length - 1) blocks.push(<pre key={`code-${blocks.length}`} data-language={codeLanguage || undefined}><code>{code.join("\n")}</code></pre>);
      return;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    const unorderedItem = /^\s*[-*+]\s+(.+)$/.exec(line);
    const orderedItem = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (!line.trim() || heading || unorderedItem || orderedItem || /^\s*>/.test(line) || /^\s*([-*_])\1\1+\s*$/.test(line)) flushText();
    if (!line.trim()) return;
    if (heading) {
      const content = <InlineMarkdown source={heading[2] ?? ""} />;
      const level = heading[1]?.length ?? 1;
      if (level === 1) blocks.push(<h1 key={`h-${blocks.length}`}>{content}</h1>);
      else if (level === 2) blocks.push(<h2 key={`h-${blocks.length}`}>{content}</h2>);
      else if (level === 3) blocks.push(<h3 key={`h-${blocks.length}`}>{content}</h3>);
      else blocks.push(<h4 key={`h-${blocks.length}`}>{content}</h4>);
      return;
    }
    if (unorderedItem || orderedItem) {
      const isOrdered = Boolean(orderedItem);
      if (list.length > 0 && ordered !== isOrdered) flushList();
      ordered = isOrdered;
      list.push((unorderedItem?.[1] ?? orderedItem?.[1]) || "");
      return;
    }
    if (/^\s*>/.test(line)) {
      blocks.push(<blockquote key={`quote-${blocks.length}`}><InlineMarkdown source={line.replace(/^\s*>\s?/, "")} /></blockquote>);
      return;
    }
    if (/^\s*([-*_])\1\1+\s*$/.test(line)) {
      blocks.push(<hr key={`hr-${blocks.length}`} />);
      return;
    }
    paragraph.push(line.trim());
  });

  flushText();
  return <div className="ai-markdown">{blocks}</div>;
}

function apiError(payload: unknown, fallback: string): string {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return fallback;
  const error = (payload as Record<string, unknown>).error;
  if (typeof error !== "object" || error === null || Array.isArray(error)) return fallback;
  const message = (error as Record<string, unknown>).message;
  return typeof message === "string" ? message : fallback;
}

async function consumeChatStream(
  response: Response,
  callbacks: ChatStreamCallbacks,
  signal: AbortSignal,
): Promise<void> {
  if (!response.body) throw new Error("The AI service did not start a streaming response.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const consumeBlock = (block: string): void => {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (data.length === 0) return;
    let payload: unknown;
    try { payload = JSON.parse(data.join("\n")); }
    catch { throw new Error("The AI service sent an invalid streaming event."); }
    if (event === "token") {
      if (typeof payload === "object" && payload !== null && typeof (payload as Record<string, unknown>).token === "string") {
        callbacks.onToken((payload as { token: string }).token);
      }
    } else if (event === "error") {
      const streamMessage = typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? (payload as Record<string, unknown>).message
        : undefined;
      throw new Error(typeof streamMessage === "string" ? streamMessage : apiError(payload, "The AI service could not complete this response."));
    }
  };

  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      for (const block of blocks) consumeBlock(block);
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeBlock(buffer);
  } finally {
    if (signal.aborted) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function messageId(): string {
  return crypto.randomUUID();
}

export function AICopilot({
  token,
  appId,
  pageId,
  currentAst,
  docked,
  onDockChange,
  onApply,
}: {
  token: string | null;
  appId: string;
  pageId: string;
  currentAst: AppAst;
  docked: boolean;
  onDockChange: (docked: boolean) => void;
  onApply: (proposal: AppAst, baseline: AppAst) => number;
}) {
  const [open, setOpen] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const [modelLoading, setModelLoading] = useState(true);
  const [modelError, setModelError] = useState("");
  const [modelAttempt, setModelAttempt] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!token) {
      setModelLoading(false);
      setModelError("Sign in again to connect the AI co-pilot.");
      return;
    }
    const controller = new AbortController();
    setModelLoading(true);
    setModelError("");
    void apiRequest<{ available: boolean }>("/api/ai/status", { signal: controller.signal }, token)
      .then(({ available }) => {
        if (controller.signal.aborted) return;
        setAiReady(available);
        if (!available) setModelError("The local AI service is not ready. Check Ollama and retry.");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setModelError(error instanceof Error ? error.message : "The local AI service could not be reached.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setModelLoading(false);
      });
    return () => controller.abort();
  }, [token, modelAttempt]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  useEffect(() => {
    const element = messagesRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, modelError]);

  const updateMessage = useCallback((id: string, updater: (message: ChatMessage) => ChatMessage): void => {
    setMessages((current) => current.map((message) => message.id === id ? updater(message) : message));
  }, []);

  const sendMessage = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const prompt = draft.trim();
    if (!prompt || busy || modelLoading || !aiReady || !token) return;

    const baseline = currentAst;
    const userMessage: ChatMessage = { id: messageId(), role: "user", content: prompt };
    const assistantId = messageId();
    const assistantMessage: ChatMessage = { id: assistantId, role: "assistant", content: "", baseAst: baseline, streaming: true };
    const conversation = [...messages, userMessage]
      .filter((message) => message.content && !message.error)
      .slice(-39)
      .map((message) => ({
        role: message.role,
        content: message.proposal
          ? `A valid app AST proposal was generated${message.applyMessage ? `; ${message.applyMessage}` : ""}. The current AST is included separately.`
          : message.content.slice(0, 12_000),
      }));
    setMessages((current) => [...current.slice(-38), userMessage, assistantMessage]);
    setDraft("");
    setBusy(true);
    setModelError("");

    const controller = new AbortController();
    controllerRef.current = controller;
    let content = "";
    try {
      let response: Response;
      try {
        response = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
          body: JSON.stringify({ appId, pageId, messages: conversation, currentAst: baseline }),
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) throw error;
        throw new Error("The API could not be reached. Check that the server and Ollama are running.");
      }

      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => undefined);
        throw new Error(apiError(payload, `The AI service returned HTTP ${response.status}.`));
      }
      await consumeChatStream(response, {
        onToken: (tokenChunk) => {
          content += tokenChunk;
          updateMessage(assistantId, (message) => ({ ...message, content }));
        },
      }, controller.signal);

      if (controller.signal.aborted) {
        updateMessage(assistantId, (message) => ({ ...message, streaming: false, error: "Generation stopped." }));
      } else {
        try {
          const proposal = parseGeneratedAst(content);
          updateMessage(assistantId, (message) => ({ ...message, streaming: false, proposal }));
        } catch (error) {
          updateMessage(assistantId, (message) => ({
            ...message,
            streaming: false,
            error: error instanceof Error ? error.message : "The response could not be validated as an app AST.",
          }));
        }
      }
    } catch (error) {
      const stopped = controller.signal.aborted;
      updateMessage(assistantId, (message) => ({
        ...message,
        streaming: false,
        error: stopped ? "Generation stopped." : error instanceof Error ? error.message : "The AI response failed.",
      }));
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      setBusy(false);
    }
  };

  const stopGeneration = (): void => controllerRef.current?.abort();

  const applyProposal = (message: ChatMessage): void => {
    if (!message.proposal || !message.baseAst) return;
    try {
      const changes = onApply(message.proposal, message.baseAst);
      updateMessage(message.id, (current) => ({
        ...current,
        applyMessage: changes > 0 ? `Applied ${changes} AST change${changes === 1 ? "" : "s"}.` : "This response has no new changes to merge.",
      }));
    } catch (error) {
      updateMessage(message.id, (current) => ({
        ...current,
        applyMessage: error instanceof Error ? error.message : "The generated AST could not be merged into this canvas.",
      }));
    }
  };

  const retryModels = (): void => setModelAttempt((attempt) => attempt + 1);

  if (!open) {
    return (
      <button className={docked ? "ai-docked-launcher" : "ai-launcher"} type="button" onClick={() => setOpen(true)} aria-label="Open AI co-pilot">
        <span aria-hidden="true">✦</span><span>AI co-pilot</span>{modelError && <i aria-label="Ollama unavailable" />}
      </button>
    );
  }

  return (
    <aside className={`ai-copilot${docked ? " is-docked" : ""}`} aria-label="AI co-pilot">
      <header className="ai-copilot-header">
        <span className="ai-brand-mark" aria-hidden="true">✦</span>
        <div className="ai-copilot-heading"><strong>Studio co-pilot</strong><small>Powered by local Ollama</small></div>
        <button className="ai-icon-button" type="button" onClick={() => onDockChange(!docked)} aria-label={docked ? "Undock co-pilot" : "Dock co-pilot"} title={docked ? "Undock" : "Dock to workspace"}>{docked ? "⇥" : "⇤"}</button>
        <button className="ai-icon-button" type="button" onClick={() => setOpen(false)} aria-label="Collapse co-pilot" title="Collapse">−</button>
      </header>

      <div className="ai-message-list" ref={messagesRef} aria-live="polite" aria-relevant="additions text">
        {messages.length === 0 && (
          <div className="ai-welcome">
            <span className="ai-welcome-orb" aria-hidden="true">✦</span>
            <h2>What are we building?</h2>
            <p>Ask for a new section, a layout change, or motion. Your current AST is included as context.</p>
            <div className="ai-suggestions">
              <button type="button" onClick={() => setDraft("Create a hero section with a headline, supporting text, and a primary call to action.")}>Create a hero section</button>
              <button type="button" onClick={() => setDraft("Add a responsive three-card pricing section with spring entrance animation.")}>Add pricing cards</button>
            </div>
          </div>
        )}
        {messages.map((message) => (
          <article className={`ai-message is-${message.role}`} key={message.id}>
            <span className="ai-message-avatar" aria-hidden="true">{message.role === "assistant" ? "✦" : "Y"}</span>
            <div className="ai-message-content">
              <div className="ai-message-label">{message.role === "assistant" ? "CO-PILOT" : "YOU"}{message.streaming && <span className="ai-streaming-indicator"> · generating</span>}</div>
              {message.proposal
                ? <pre className="ai-json-preview"><code>{JSON.stringify(message.proposal, null, 2)}</code></pre>
                : message.content
                  ? <MarkdownMessage source={message.content} />
                  : message.streaming && <span className="ai-typing"><i /><i /><i /></span>}
              {message.error && <p className="ai-message-error" role="status">{message.error}</p>}
              {message.proposal && !message.streaming && (
                <button className="ai-apply-button" type="button" onClick={() => applyProposal(message)}>
                  <span aria-hidden="true">↳</span> Apply to canvas
                </button>
              )}
              {message.applyMessage && <p className="ai-apply-feedback" role="status">{message.applyMessage}</p>}
            </div>
          </article>
        ))}
        {modelError && <div className="ai-status-card" role="status"><span aria-hidden="true">◉</span><p>{modelError}</p><button type="button" onClick={retryModels} disabled={modelLoading}>Retry connection</button></div>}
      </div>

      <form className="ai-composer" onSubmit={(event) => void sendMessage(event)}>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Describe the change you want…"
          aria-label="Message the AI co-pilot"
          maxLength={12_000}
          rows={3}
          disabled={modelLoading || !aiReady || busy}
        />
        <div className="ai-composer-footer">
          <span>Current app AST is sent as context</span>
          {busy
            ? <button className="ai-stop-button" type="button" onClick={stopGeneration}>Stop</button>
            : <button className="ai-send-button" type="submit" disabled={!draft.trim() || !aiReady || modelLoading}><span>Generate</span><span aria-hidden="true">↗</span></button>}
        </div>
      </form>
    </aside>
  );
}
