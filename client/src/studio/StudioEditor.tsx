import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { DndContext, DragOverlay, pointerWithin, type DragEndEvent, type DragStartEvent, useDroppable } from "@dnd-kit/core";
import { appAstSchema, appPagesSchema, defaultAppPages, emptyAppAst, type AppAst, type AppPage, type ComponentNode, type ComponentType, type EntityDefinition, type ThemePreset } from "@kritix/shared";
import { apiRequest } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.js";
import { ASTRenderer } from "../renderer/ASTRenderer.js";
import { ThemeProvider } from "../theme/ThemeProvider.js";
import { ComponentDrawer } from "./ComponentDrawer.js";
import { appendChildNode, canContainChildren, canContainComponent, cloneComponentNode, createComponentNode, findNode, isComponentType, normalizeComponentHierarchy, removeNode, updateNode } from "./astOperations.js";
import { AICopilot } from "./AICopilot.js";
import { mergeGeneratedAst } from "./astMerge.js";
import { Inspector } from "./Inspector.js";
import { LayerTree } from "./LayerTree.js";
import { StudioHeader, type DeviceMode, type SaveState } from "./StudioHeader.js";
import { AppModeSwitchbar } from "./AppModeSwitchbar.js";
import type { StudioApp } from "./types.js";
import { useStudioAppearance } from "./StudioAppearance.js";
import { applyDocumentSeo, DEFAULT_SEO_DESCRIPTION } from "../seo/documentMeta.js";

interface HistoryState {
  ast: AppAst;
  past: AppAst[];
  future: AppAst[];
}

type HistoryAction =
  | { type: "load"; ast: AppAst }
  | { type: "update"; ast: AppAst }
  | { type: "updateNode"; nodeId: string; updater: (node: ComponentNode) => ComponentNode }
  | { type: "undo" }
  | { type: "redo" };

function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  if (action.type === "load") return { ast: action.ast, past: [], future: [] };
  if (action.type === "updateNode") {
    const ast = updateNode(state.ast, action.nodeId, action.updater);
    if (ast === state.ast) return state;
    return { ast, past: [...state.past, state.ast].slice(-100), future: [] };
  }
  if (action.type === "update") {
    if (action.ast === state.ast) return state;
    return { ast: action.ast, past: [...state.past, state.ast].slice(-100), future: [] };
  }
  if (action.type === "undo") {
    const previous = state.past.at(-1);
    if (!previous) return state;
    return { ast: previous, past: state.past.slice(0, -1), future: [state.ast, ...state.future].slice(0, 100) };
  }
  const next = state.future[0];
  if (!next) return state;
  return { ast: next, past: [...state.past, state.ast].slice(-100), future: state.future.slice(1) };
}

function snapshot(pages: AppPage[], activeTheme: ThemePreset): string {
  return JSON.stringify({ pages, activeTheme });
}

type PageDialog = { kind: "create" } | { kind: "rename"; pageId: string } | { kind: "delete"; pageId: string };
type PageSource = "blank" | "entity";

type EditorEntity = Pick<EntityDefinition, "id" | "name" | "slug" | "fields">;

function createEntityRecordsPageAst(entity: EditorEntity): AppAst {
  const container = createComponentNode("Container");
  const section = createComponentNode("Section");
  const title = createComponentNode("Heading");
  title.props = { ...title.props, text: entity.name, level: 1 };
  const intro = createComponentNode("Text");
  intro.props = { ...intro.props, text: `Browse ${entity.name.toLowerCase()} from your connected backend entity.` };
  const repeater = createComponentNode("Repeater");
  repeater.props = { ...repeater.props, emptyText: `No ${entity.name.toLowerCase()} found.` };
  repeater.dataBinding = { entityName: entity.slug, mode: "collection", sortOrder: "desc", pageSize: 25, includeRelations: true };
  const card = createComponentNode("Card");
  const displayFields = entity.fields.filter((field) => !["Object", "Array"].includes(field.type)).slice(0, 9);
  const primary = displayFields.find((field) => field.primaryKey) ?? displayFields[0];
  const recordTitle = createComponentNode("Heading");
  recordTitle.props = { ...recordTitle.props, text: primary ? `{{${primary.name}}}` : "{{recordId}}", level: 3 };
  const fieldLines = displayFields.filter((field) => field.id !== primary?.id).map((field) => {
    const line = createComponentNode("Text");
    line.props = { ...line.props, text: `${field.label}: {{${field.name}}}` };
    return line;
  });
  card.children = [recordTitle, ...fieldLines];
  repeater.children = [card];
  section.children = [title, intro, repeater];
  container.children = [section];
  return { schemaVersion: 1, root: [container] };
}

function pageSlug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "page";
}

function uniquePageSlug(name: string, pages: AppPage[]): string {
  const baseSlug = pageSlug(name);
  let slug = baseSlug;
  let suffix = 2;
  while (pages.some((page) => page.slug === slug)) slug = `${baseSlug.slice(0, 55)}-${suffix++}`;
  return slug;
}

function CanvasArea({
  ast,
  app,
  activeTheme,
  device,
  selectedNodeId,
  editingNodeId,
  onSelectNode,
  onClearSelection,
  onStartEditing,
  onCancelEditing,
  onCommitText,
}: {
  ast: AppAst;
  app: StudioApp;
  activeTheme: ThemePreset;
  device: DeviceMode;
  selectedNodeId: string | null;
  editingNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onClearSelection: () => void;
  onStartEditing: (nodeId: string) => void;
  onCancelEditing: () => void;
  onCommitText: (nodeId: string, text: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "studio-canvas" });

  return (
    <section className="canvas-panel" aria-label="App canvas">
      <div className="canvas-toolbar">
        <div className="canvas-name"><span className="canvas-live-icon" aria-hidden="true">▦</span> Canvas <span className="canvas-dimensions">{device === "desktop" ? "Responsive" : device === "tablet" ? "768 px" : "390 px"}</span></div>
        <span className="canvas-zoom">100%</span>
      </div>
      <div className={`canvas-scroll canvas-scroll-${device}`}>
        <div
          ref={setNodeRef}
          className={`canvas-artboard device-${device}${isOver ? " is-drop-target" : ""}`}
          onClick={onClearSelection}
          aria-label="Drop components onto the app canvas"
        >
          <ThemeProvider key={activeTheme} initialTheme={activeTheme}>
            {ast.root.length === 0
              ? <div className="canvas-empty"><span className="canvas-empty-mark">＋</span><strong>Your canvas starts here</strong><span>Drag a component from the left panel.</span></div>
              : <ASTRenderer
                  ast={ast}
                  appSlug={app.isPublished ? app.slug : undefined}
                  editable
                  selectedNodeId={selectedNodeId}
                  editingNodeId={editingNodeId}
                  onSelectNode={onSelectNode}
                  onClearSelection={onClearSelection}
                  onStartEditing={onStartEditing}
                  onCancelEditing={onCancelEditing}
                  onCommitText={onCommitText}
                />}
          </ThemeProvider>
        </div>
      </div>
    </section>
  );
}

export function StudioEditor({ initialApp }: { initialApp: StudioApp }) {
  const { token, logout } = useAuth();
  const { appearance } = useStudioAppearance();
  const initialPages = useMemo(() => (initialApp.pages?.length ? initialApp.pages : defaultAppPages(initialApp.ast)).map((page) => ({ ...page, ast: normalizeComponentHierarchy(page.ast) })), [initialApp.pages, initialApp.ast]);
  const initialPage = initialPages[0]!;
  const [app, setApp] = useState(initialApp);
  const [pages, setPages] = useState<AppPage[]>(initialPages);
  const [activePageId, setActivePageId] = useState(initialPage.id);
  const [history, dispatch] = useReducer(historyReducer, initialPage.ast, (ast) => ({ ast, past: [], future: [] }));
  const [activeTheme, setActiveTheme] = useState<ThemePreset>(initialApp.activeTheme);
  const [savedSnapshot, setSavedSnapshot] = useState(() => snapshot(initialPages, initialApp.activeTheme));
  const [serverVersion, setServerVersion] = useState(initialApp.version);
  const versionRef = useRef(initialApp.version);
  const pendingSaveRef = useRef<Promise<number> | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [device, setDevice] = useState<DeviceMode>("desktop");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [draggingType, setDraggingType] = useState<ComponentType | null>(null);
  const [placementNotice, setPlacementNotice] = useState("");
  const [aiDocked, setAiDocked] = useState(false);
  const [pageDialog, setPageDialog] = useState<PageDialog | null>(null);
  const [pageName, setPageName] = useState("");
  const [pageSource, setPageSource] = useState<PageSource>("blank");
  const [pageEntityId, setPageEntityId] = useState("");
  const [entities, setEntities] = useState<EditorEntity[]>([]);
  const [entitiesLoading, setEntitiesLoading] = useState(false);
  const [entitiesError, setEntitiesError] = useState("");
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setEntitiesLoading(true); setEntitiesError("");
    void apiRequest<{ entities: EditorEntity[] }>(`/api/apps/${app.id}/entities`, { signal: controller.signal }, token)
      .then((result) => { if (!controller.signal.aborted) { setEntities(result.entities); setPageEntityId((current) => result.entities.some((entity) => entity.id === current) ? current : result.entities[0]?.id ?? ""); } })
      .catch((caught: unknown) => { if (!controller.signal.aborted) setEntitiesError(caught instanceof Error ? caught.message : "Backend entities could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setEntitiesLoading(false); });
    return () => controller.abort();
  }, [app.id, token]);

  const currentPages = useMemo(() => pages.map((page) => page.id === activePageId ? { ...page, ast: history.ast } : page), [pages, activePageId, history.ast]);
  const currentSnapshot = useMemo(() => snapshot(currentPages, activeTheme), [currentPages, activeTheme]);
  const dirty = currentSnapshot !== savedSnapshot;
  const selectedNode = useMemo(() => findNode(history.ast, selectedNodeId), [history.ast, selectedNodeId]);
  const selectedParentType = selectedNode && canContainChildren(selectedNode.type) ? selectedNode.type : null;

  const saveDraft = useCallback(async (force = false): Promise<number> => {
    if (!token) throw new Error("Your session expired. Sign in again to save.");
    const pending = pendingSaveRef.current;
    if (pending) await pending;

    const savedPages = appPagesSchema.parse(currentPages.map((page) => ({ ...page, ast: appAstSchema.parse(page.ast) })));
    const savedAst = savedPages.find((page) => page.slug === "home")?.ast ?? savedPages[0]!.ast;
    const requestSnapshot = snapshot(savedPages, activeTheme);
    if (!force && requestSnapshot === savedSnapshot) return versionRef.current;

    setSaveState("saving");
    setSaveError("");
    const request = apiRequest<{ app: StudioApp }>(`/api/apps/${app.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: versionRef.current, ast: savedAst, pages: savedPages, activeTheme }),
    }, token).then((result) => {
      versionRef.current = result.app.version;
      setServerVersion(result.app.version);
      setApp((current) => ({ ...current, version: result.app.version, updatedAt: result.app.updatedAt }));
      setSavedSnapshot(requestSnapshot);
      setSaveState("saved");
      return result.app.version;
    }).catch((error: unknown) => {
      setSaveState("error");
      setSaveError(error instanceof Error ? error.message : "The app could not be saved.");
      throw error;
    });

    pendingSaveRef.current = request;
    try {
      return await request;
    } finally {
      if (pendingSaveRef.current === request) pendingSaveRef.current = null;
    }
  }, [activeTheme, app.id, currentPages, savedSnapshot, token]);

  useEffect(() => {
    applyDocumentSeo({
      title: `Design ${app.name} — Kritix Studio`,
      description: DEFAULT_SEO_DESCRIPTION,
      robots: "noindex, nofollow",
      canonicalPath: `/frontend/${encodeURIComponent(app.id)}`,
    });
  }, [app.id, app.name]);

  useEffect(() => {
    if (publishing) return;
    if (!dirty) {
      setSaveState((current) => current === "dirty" ? "saved" : current);
      return;
    }
    setSaveState((current) => current === "error" ? current : "dirty");
    const timeout = window.setTimeout(() => {
      void saveDraft().catch(() => undefined);
    }, 650);
    return () => window.clearTimeout(timeout);
  }, [dirty, publishing, saveDraft]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target;
      const editingControl = target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (editingControl || !(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === "z") {
        event.preventDefault();
        dispatch({ type: event.shiftKey ? "redo" : "undo" });
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveDraft(true).catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saveDraft]);

  const addComponent = (type: ComponentType, parentNodeId?: string, forceRoot = false): void => {
    const node = createComponentNode(type);
    const selectedParentId = !forceRoot && selectedNode && canContainChildren(selectedNode.type) && canContainComponent(selectedNode.type, type)
      ? selectedNode.id
      : undefined;
    const targetParentId = parentNodeId ?? selectedParentId;
    let nextAst: AppAst;
    if (targetParentId) {
      const parent = findNode(history.ast, targetParentId);
      if (!parent || !canContainComponent(parent.type, type)) {
        setPlacementNotice(parent ? `${parent.type} cannot contain ${type}. Choose an allowed child component.` : "The selected container is no longer available.");
        return;
      }
      nextAst = appendChildNode(history.ast, targetParentId, node);
      if (nextAst === history.ast) return;
    } else {
      nextAst = { ...history.ast, root: [...history.ast.root, node] };
    }
    setPlacementNotice("");
    dispatch({ type: "update", ast: nextAst });
    setSelectedNodeId(node.id);
    setEditingNodeId(null);
  };

  const addReusableComponent = (sourceNode: ComponentNode): void => {
    const node = cloneComponentNode(sourceNode);
    const parentNodeId = selectedNode && canContainChildren(selectedNode.type) && canContainComponent(selectedNode.type, node.type) ? selectedNode.id : undefined;
    const nextAst = parentNodeId ? appendChildNode(history.ast, parentNodeId, node) : { ...history.ast, root: [...history.ast.root, node] };
    dispatch({ type: "update", ast: nextAst });
    setSelectedNodeId(node.id); setEditingNodeId(null); setPlacementNotice("");
  };

  const updateSelected = (updater: (node: ComponentNode) => ComponentNode): void => {
    if (!selectedNodeId) return;
    dispatch({ type: "updateNode", nodeId: selectedNodeId, updater });
  };

  const commitText = (nodeId: string, text: string): void => {
    dispatch({ type: "updateNode", nodeId, updater: (node) => ({ ...node, props: { ...node.props, text } }) });
    setEditingNodeId(null);
  };

  const removeLayer = (nodeId: string): void => {
    const nextAst = removeNode(history.ast, nodeId);
    dispatch({ type: "update", ast: nextAst });
    if (selectedNodeId === nodeId || !findNode(nextAst, selectedNodeId)) setSelectedNodeId(null);
    setEditingNodeId(null);
  };

  const applyAiProposal = (proposal: AppAst, baseline: AppAst): number => {
    const result = mergeGeneratedAst(history.ast, baseline, proposal);
    if (result.changes > 0) dispatch({ type: "update", ast: result.ast });
    return result.changes;
  };

  const uploadImage = async (file: File): Promise<string> => {
    if (!token) throw new Error("Your session expired. Sign in again to upload an image.");
    const result = await apiRequest<{ asset: { url: string } }>(`/api/apps/${app.id}/assets`, {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    }, token);
    return result.asset.url;
  };

  const publish = async (): Promise<void> => {
    if (!token || publishing) return;
    setPublishing(true);
    setSaveError("");
    try {
      const expectedVersion = await saveDraft(true);
      const result = await apiRequest<{ app: StudioApp }>(`/api/apps/${app.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ expectedVersion }),
      }, token);
      versionRef.current = result.app.version;
      setServerVersion(result.app.version);
      setApp(result.app);
      setSavedSnapshot(snapshot(currentPages, activeTheme));
      setSaveState("saved");
    } catch (error) {
      setSaveState("error");
      setSaveError(error instanceof Error ? error.message : "The app could not be published.");
    } finally {
      setPublishing(false);
    }
  };

  const switchPage = (page: AppPage): void => {
    if (page.id === activePageId) return;
    setPages(currentPages);
    setActivePageId(page.id);
    dispatch({ type: "load", ast: page.ast });
    setSelectedNodeId(null);
    setEditingNodeId(null);
    setPlacementNotice("");
  };

  const savePageDialog = (): void => {
    const name = pageName.trim();
    if (pageDialog?.kind === "create") {
      if (!name || currentPages.length >= 100) return;
      const entity = pageSource === "entity" ? entities.find((item) => item.id === pageEntityId) : undefined;
      if (pageSource === "entity" && !entity) return;
      const slug = uniquePageSlug(name, currentPages);
      const page: AppPage = { id: crypto.randomUUID(), name, slug, ast: entity ? createEntityRecordsPageAst(entity) : emptyAppAst() };
      setPages([...currentPages, page]);
      setActivePageId(page.id);
      dispatch({ type: "load", ast: page.ast });
      setSelectedNodeId(null);
      setEditingNodeId(null);
    } else if (pageDialog?.kind === "rename" && name) {
      setPages(currentPages.map((page) => page.id === pageDialog.pageId ? { ...page, name } : page));
    }
    setPageDialog(null);
  };

  const duplicateCurrentPage = (): void => {
    if (currentPages.length >= 100) return;
    const source = currentPages.find((page) => page.id === activePageId);
    if (!source) return;
    const name = `${source.name} copy`.slice(0, 80);
    const duplicate: AppPage = { id: crypto.randomUUID(), name, slug: uniquePageSlug(name, currentPages), ast: structuredClone(source.ast) };
    const nextPages = [...currentPages, duplicate];
    setPages(nextPages);
    setActivePageId(duplicate.id);
    dispatch({ type: "load", ast: duplicate.ast });
    setSelectedNodeId(null);
    setEditingNodeId(null);
  };

  const moveCurrentPage = (direction: -1 | 1): void => {
    const index = currentPages.findIndex((page) => page.id === activePageId);
    const destination = index + direction;
    if (index < 0 || destination < 0 || destination >= currentPages.length) return;
    const reordered = [...currentPages];
    [reordered[index], reordered[destination]] = [reordered[destination]!, reordered[index]!];
    setPages(reordered);
  };

  const deletePage = (pageId: string): void => {
    if (currentPages.length <= 1) return;
    const index = currentPages.findIndex((page) => page.id === pageId);
    const remaining = currentPages.filter((page) => page.id !== pageId);
    setPages(remaining);
    if (pageId === activePageId) {
      const nextPage = remaining[Math.min(index, remaining.length - 1)]!;
      setActivePageId(nextPage.id);
      dispatch({ type: "load", ast: nextPage.ast });
      setSelectedNodeId(null);
      setEditingNodeId(null);
    }
    setPageDialog(null);
  };

  const navigateWorkspace = (href: string): void => {
    if (switchingWorkspace) return;
    setSwitchingWorkspace(true);
    void saveDraft().then(() => {
      window.location.assign(href);
    }).catch(() => {
      setSwitchingWorkspace(false);
    });
  };

  const handleDragStart = (event: DragStartEvent): void => {
    const type = event.active.data.current?.componentType;
    setDraggingType(isComponentType(type) ? type : null);
  };

  const handleDragEnd = (event: DragEndEvent): void => {
    const type = event.active.data.current?.componentType;
    setDraggingType(null);
    if (!isComponentType(type) || !event.over) return;

    const start = event.activatorEvent;
    const clientX = "clientX" in start && typeof start.clientX === "number" ? start.clientX : null;
    const clientY = "clientY" in start && typeof start.clientY === "number" ? start.clientY : null;
    const dropElement = clientX !== null && clientY !== null
      ? document.elementFromPoint(clientX + event.delta.x, clientY + event.delta.y)
      : null;
    const nestedContainer = dropElement?.closest<HTMLElement>("[data-container-node-id]")?.dataset.containerNodeId;
    const parentNodeId = nestedContainer ?? event.over.data.current?.containerNodeId;

    if (typeof parentNodeId === "string") addComponent(type, parentNodeId);
    else if (event.over.id === "studio-canvas") addComponent(type, undefined, true);
  };

  return (
    <DndContext collisionDetection={pointerWithin} onDragStart={handleDragStart} onDragCancel={() => setDraggingType(null)} onDragEnd={handleDragEnd}>
      <main className={`studio-app${publishing ? " is-publishing" : ""}`} data-studio-theme={appearance} aria-busy={publishing}>
        <AppModeSwitchbar appId={app.id} active="frontend" busy={switchingWorkspace} onNavigate={navigateWorkspace} />
        <StudioHeader
          app={app}
          saveState={saveState}
          device={device}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          publishing={publishing}
          onUndo={() => dispatch({ type: "undo" })}
          onRedo={() => dispatch({ type: "redo" })}
          onDeviceChange={setDevice}
          onPublish={() => void publish()}
          onLogout={logout}
        />

        <nav className="studio-pagebar" aria-label="App pages">
          <div className="studio-pagebar-label"><span aria-hidden="true">▤</span> Pages</div>
          <div className="studio-page-tabs">{currentPages.map((page) => <button key={page.id} type="button" className={`studio-page-tab${page.id === activePageId ? " is-active" : ""}`} aria-current={page.id === activePageId ? "page" : undefined} onClick={() => switchPage(page)} title={`${page.name} · /${page.slug}`}><span className="studio-page-tab-icon" aria-hidden="true">◫</span>{page.name}</button>)}</div>
          <button className="studio-page-add" type="button" onClick={() => { setPageName(""); setPageSource("blank"); setPageEntityId(entities[0]?.id ?? ""); setPageDialog({ kind: "create" }); }} disabled={currentPages.length >= 100}><span aria-hidden="true">＋</span> Add page</button>
          <div className="studio-page-tools"><button type="button" onClick={() => moveCurrentPage(-1)} disabled={currentPages.findIndex((page) => page.id === activePageId) <= 0} title="Move page earlier in navigation">←</button><button type="button" onClick={() => moveCurrentPage(1)} disabled={currentPages.findIndex((page) => page.id === activePageId) >= currentPages.length - 1} title="Move page later in navigation">→</button><button type="button" onClick={duplicateCurrentPage} disabled={currentPages.length >= 100} title="Duplicate current page">⧉</button><button type="button" onClick={() => { setPageName(currentPages.find((page) => page.id === activePageId)?.name ?? ""); setPageDialog({ kind: "rename", pageId: activePageId }); }} title="Rename current page">Rename</button><button type="button" className="is-danger" onClick={() => setPageDialog({ kind: "delete", pageId: activePageId })} disabled={currentPages.length <= 1} title={currentPages.length <= 1 ? "An app must have at least one page" : "Delete current page"}>Delete</button></div>
        </nav>

        {saveError && <div className="editor-alert" role="alert"><span>{saveError}</span><button type="button" onClick={() => { setSaveError(""); setSaveState("dirty"); void saveDraft(true).catch(() => undefined); }}>Retry save</button></div>}

        <div className={`editor-layout${aiDocked ? " has-ai-dock" : ""}`}>
          <aside className="left-sidebar" aria-label="Components and layers">
            <ComponentDrawer appId={app.id} token={token} selectedNode={selectedNode} onAddReusable={addReusableComponent} parentType={selectedParentType} notice={placementNotice} onAdd={addComponent} />
            <LayerTree nodes={history.ast.root} selectedNodeId={selectedNodeId} onSelect={(nodeId) => { setSelectedNodeId(nodeId); setEditingNodeId(null); }} onRemove={removeLayer} />
          </aside>

          <CanvasArea
            ast={history.ast}
            app={app}
            activeTheme={activeTheme}
            device={device}
            selectedNodeId={selectedNodeId}
            editingNodeId={editingNodeId}
            onSelectNode={(nodeId) => { setSelectedNodeId(nodeId); setEditingNodeId(null); }}
            onClearSelection={() => setSelectedNodeId(null)}
            onStartEditing={(nodeId) => { setSelectedNodeId(nodeId); setEditingNodeId(nodeId); }}
            onCancelEditing={() => setEditingNodeId(null)}
            onCommitText={commitText}
          />

          <Inspector
            selectedNode={selectedNode}
            onUpdateNode={updateSelected}
            onUploadImage={uploadImage}
            entities={entities}
            activeTheme={activeTheme}
            onThemeChange={(theme) => setActiveTheme(theme)}
          />
          <AICopilot
            token={token}
            appId={app.id}
            pageId={activePageId}
            currentAst={history.ast}
            docked={aiDocked}
            onDockChange={setAiDocked}
            onApply={applyAiProposal}
          />
        </div>

        <DragOverlay>
          {draggingType && <div className="drag-preview"><span aria-hidden="true">◇</span> {draggingType}</div>}
        </DragOverlay>
        <div className="studio-statusbar">
          <span>{selectedNode ? `${selectedNode.type} selected` : "No selection"}</span>
          <span>v{serverVersion} · {app.isPublished ? "Live app" : "Draft"}</span>
        </div>
      </main>
      {pageDialog && <div className="project-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPageDialog(null); }}>
        <section className="project-modal page-modal" role="dialog" aria-modal="true" aria-labelledby="page-modal-title">
          <button className="project-modal-close" type="button" aria-label="Close dialog" onClick={() => setPageDialog(null)}>×</button>
          <div className={`project-modal-icon${pageDialog.kind === "delete" ? " is-danger" : ""}`} aria-hidden="true">{pageDialog.kind === "delete" ? "!" : "▤"}</div>
          <h2 id="page-modal-title">{pageDialog.kind === "create" ? "Add a page" : pageDialog.kind === "rename" ? "Rename page" : "Delete this page?"}</h2>
          {pageDialog.kind === "delete" ? <>
            <p>Delete “{currentPages.find((page) => page.id === pageDialog.pageId)?.name}” from this app? This can’t be undone.</p>
            <div className="project-modal-actions"><button className="secondary-action" type="button" onClick={() => setPageDialog(null)}>Cancel</button><button className="danger-action" type="button" onClick={() => deletePage(pageDialog.pageId)}>Delete page</button></div>
          </> : <form className="dashboard-modal-form" onSubmit={(event) => { event.preventDefault(); savePageDialog(); }}>
            {pageDialog.kind === "create" && <label className="studio-field">Start with<select value={pageSource} onChange={(event) => { const source = event.currentTarget.value as PageSource; setPageSource(source); if (source === "entity" && !pageName.trim()) setPageName(`${entities[0]?.name ?? "Data"} list`); }}><option value="blank">Blank page</option><option value="entity">Backend entity records</option></select></label>}
            {pageDialog.kind === "create" && pageSource === "entity" && <>
              <label className="studio-field">Backend entity<select value={pageEntityId} onChange={(event) => { const nextId = event.currentTarget.value; setPageEntityId(nextId); const entity = entities.find((item) => item.id === nextId); if (entity && (!pageName.trim() || entities.some((item) => pageName === `${item.name} list`))) setPageName(`${entity.name} list`); }}><option value="">Choose an entity</option>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select></label>
              <p className="auth-copy">This creates a page with a live Repeater connected to the entity. Published data access follows your app’s role and record permissions.</p>
              {entitiesLoading && <small>Loading backend entities…</small>}{entitiesError && <p className="auth-error" role="alert">{entitiesError}</p>}{!entitiesLoading && !entities.length && !entitiesError && <p className="auth-copy">Create an entity in the Backend first, then return here.</p>}
            </>}
            <label className="studio-field">Page name<input autoFocus={pageDialog.kind !== "create"} maxLength={80} value={pageName} onChange={(event) => setPageName(event.target.value)} placeholder="e.g. About" /></label>
            {pageDialog.kind === "create" && pageName.trim() && <small className="page-slug-preview">URL: /{pageSlug(pageName)}</small>}
            <div className="project-modal-actions"><button className="secondary-action" type="button" onClick={() => setPageDialog(null)}>Cancel</button><button className="primary-action" type="submit" disabled={!pageName.trim() || pageDialog.kind === "create" && pageSource === "entity" && (!pageEntityId || entitiesLoading)}>{pageDialog.kind === "create" ? pageSource === "entity" ? "Create data page" : "Add page" : "Save name"}</button></div>
          </form>}
        </section>
      </div>}
    </DndContext>
  );
}
