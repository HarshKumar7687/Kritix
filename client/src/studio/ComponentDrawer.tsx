import { useCallback, useEffect, useMemo, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import { componentTypes, type AppReusableComponentDefinition, type ComponentNode, type ComponentType } from "@kritix/shared";
import { apiRequest } from "../api/client.js";
import { canContainComponent, componentGroups } from "./astOperations.js";

const componentGlyph: Record<ComponentType, string> = {
  Box: "crop_square",
  Section: "view_agenda",
  Container: "view_in_ar",
  Hero: "auto_awesome",
  Stack: "view_stream",
  Grid: "grid_view",
  Heading: "title",
  Text: "notes",
  Button: "smart_button",
  Link: "link",
  Image: "image",
  Carousel: "view_carousel",
  Accordion: "expand_more",
  Card: "credit_card",
  Badge: "sell",
  Quote: "format_quote",
  Stat: "monitoring",
  Callout: "campaign",
  Divider: "horizontal_rule",
  Spacer: "space_bar",
  List: "checklist",
  Input: "input",
  Textarea: "edit_note",
  Form: "assignment",
  Chart: "bar_chart",
  Repeater: "repeat",
  Navbar: "menu",
  Footer: "vertical_align_bottom",
  Logo: "branding_watermark",
  Avatar: "account_circle",
  Icon: "interests",
  Video: "videocam",
  SocialLinks: "group",
  Breadcrumbs: "route",
  SearchField: "search",
  Select: "arrow_drop_down_circle",
  Checkbox: "check_box",
  Toggle: "toggle_on",
  RadioGroup: "radio_button_checked",
  Progress: "progress_activity",
  Rating: "star",
  Table: "table_chart",
  Timeline: "timeline",
  FeatureList: "featured_play_list",
  PricingCard: "price_change",
  ProductCard: "shopping_bag",
  Announcement: "notifications_active",
  MetricGrid: "analytics",
  CodeBlock: "code",
  MapCard: "map",
};

function componentLabel(type: ComponentType): string {
  return type.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

function DraggableComponent({ type, onAdd, allowed, parentType }: { type: ComponentType; onAdd: (type: ComponentType) => void; allowed: boolean; parentType: ComponentType | null }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `component:${type}`,
    data: { componentType: type },
    disabled: !allowed,
  });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;

  return (
    <button
      ref={setNodeRef}
      className={`component-tile${isDragging ? " is-dragging" : ""}${allowed ? "" : " is-unavailable"}`}
      type="button"
      disabled={!allowed}
      title={allowed ? `Add ${componentLabel(type)}` : `${componentLabel(type)} cannot be added inside ${parentType ? componentLabel(parentType) : "this component"}`}
      style={style}
      onClick={() => onAdd(type)}
      {...attributes}
      {...listeners}
    >
      <span className="component-glyph material-symbols-outlined" aria-hidden="true">{componentGlyph[type]}</span>
      <span>{componentLabel(type)}</span>
      <span className="component-add material-symbols-outlined" aria-hidden="true">add</span>
    </button>
  );
}

export function ComponentDrawer({ appId, token, selectedNode, onAddReusable, onAdd, parentType = null, notice = "" }: { appId: string; token: string | null; selectedNode: ComponentNode | null; onAddReusable: (node: ComponentNode) => void; onAdd: (type: ComponentType) => void; parentType?: ComponentType | null; notice?: string }) {
  const [query, setQuery] = useState("");
  const [reusableComponents, setReusableComponents] = useState<AppReusableComponentDefinition[]>([]);
  const [libraryExpanded, setLibraryExpanded] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [libraryBusy, setLibraryBusy] = useState(false);
  const normalized = query.trim().toLowerCase();
  const groups = useMemo(
    () => componentGroups.map((group) => ({
      ...group,
      types: group.types.filter((type) => type.toLowerCase().includes(normalized) || componentLabel(type).toLowerCase().includes(normalized)),
    })).filter((group) => group.types.length > 0),
    [normalized],
  );
  const visibleComponentCount = groups.reduce((total, group) => total + group.types.length, 0);

  const refreshLibrary = useCallback(async (): Promise<void> => {
    if (!token) return;
    const result = await apiRequest<{ components: AppReusableComponentDefinition[] }>(`/api/apps/${appId}/reusable-components`, {}, token);
    setReusableComponents(result.components);
  }, [appId, token]);

  useEffect(() => {
    if (!libraryExpanded) return;
    void refreshLibrary().catch((caught: unknown) => setLibraryError(caught instanceof Error ? caught.message : "Reusable components could not be loaded."));
  }, [libraryExpanded, refreshLibrary]);

  const saveSelected = async (): Promise<void> => {
    if (!selectedNode || !token || libraryBusy) return;
    const name = window.prompt("Name this reusable component", selectedNode.type);
    if (!name?.trim()) return;
    setLibraryBusy(true); setLibraryError("");
    try {
      await apiRequest<{ component: AppReusableComponentDefinition }>(`/api/apps/${appId}/reusable-components`, { method: "POST", body: JSON.stringify({ name: name.trim(), node: selectedNode }) }, token);
      await refreshLibrary();
    } catch (caught) { setLibraryError(caught instanceof Error ? caught.message : "The reusable component could not be saved."); }
    finally { setLibraryBusy(false); }
  };

  const removeReusable = async (component: AppReusableComponentDefinition): Promise<void> => {
    if (!token || !window.confirm(`Delete the saved “${component.name}” component? Existing copies on pages stay unchanged.`)) return;
    setLibraryBusy(true); setLibraryError("");
    try { await apiRequest<void>(`/api/apps/${appId}/reusable-components/${component.id}`, { method: "DELETE" }, token); await refreshLibrary(); }
    catch (caught) { setLibraryError(caught instanceof Error ? caught.message : "The reusable component could not be deleted."); }
    finally { setLibraryBusy(false); }
  };

  return (
    <section className="drawer-section" aria-labelledby="components-heading">
      <div className="panel-heading">
        <div>
          <p className="panel-kicker">BUILD</p>
          <h2 id="components-heading">Components</h2>
        </div>
        <span className="panel-count">{componentTypes.length}</span>
      </div>
      <label className="component-search">
        <svg className="component-search-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.2 4.2" /></svg>
        <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Find a component" aria-label="Find a component" />
      </label>
      <p className={`drawer-instruction${notice ? " has-notice" : ""}`} role={notice ? "status" : undefined}>{notice || (normalized ? `Showing ${visibleComponentCount} matching components out of ${componentTypes.length}.` : parentType ? `Adding inside ${componentLabel(parentType)}; incompatible components stay visible but are disabled.` : `All ${componentTypes.length} components are grouped below. Select one to add it to the page.`)}</p>
      <div className="component-groups">
        {groups.map((group) => (
          <section className="component-group" key={group.label} aria-label={`${group.label} components`}>
            <h3>{group.label}</h3>
            <div className="component-grid">
              {group.types.map((type) => {
                const allowed = !parentType || canContainComponent(parentType, type);
                return <DraggableComponent key={type} type={type} onAdd={onAdd} allowed={allowed} parentType={parentType} />;
              })}
            </div>
          </section>
        ))}
        {groups.length === 0 && <p className="empty-search">No components match “{query}”.</p>}
      </div>
      <section className={`reusable-component-library${libraryExpanded ? " is-expanded" : ""}`} aria-label="Reusable components">
        <button type="button" className="reusable-library-toggle" aria-expanded={libraryExpanded} onClick={() => setLibraryExpanded((expanded) => !expanded)}>
          <span><strong>Reusable blocks</strong><small>Optional saved component groups</small></span>
          <span className="reusable-library-count">{reusableComponents.length}</span>
          <span className="reusable-library-chevron" aria-hidden="true">{libraryExpanded ? "−" : "+"}</span>
        </button>
        {libraryExpanded && <div className="reusable-library-content">
          <div className="reusable-library-actions"><small>Select a component and save it to reuse on other pages.</small><button type="button" className="reusable-save-button" onClick={() => void saveSelected()} disabled={!selectedNode || !token || libraryBusy}>{libraryBusy ? "Saving…" : "＋ Save selected"}</button></div>
          {libraryError && <p className="reusable-library-error" role="alert">{libraryError}</p>}
          {reusableComponents.length ? <div className="reusable-library-list">{reusableComponents.map((component) => <div className="reusable-library-item" key={component.id}><button type="button" onClick={() => onAddReusable(component.node)} title={`Insert ${component.name}`}><span className="material-symbols-outlined" aria-hidden="true">widgets</span><span><strong>{component.name}</strong><small>{componentLabel(component.node.type)}</small></span><i className="material-symbols-outlined" aria-hidden="true">add</i></button><button type="button" className="reusable-library-delete material-symbols-outlined" onClick={() => void removeReusable(component)} disabled={libraryBusy} aria-label={`Delete ${component.name}`}>close</button></div>)}</div> : <p className="reusable-library-empty">No saved blocks yet.</p>}
        </div>}
      </section>
    </section>
  );
}
