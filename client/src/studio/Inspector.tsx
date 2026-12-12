import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { entityQueryInputSchema, entranceAnimationPresets, hoverAnimationPresets, type AnimationConfiguration, type ComponentNode, type ComponentType, type DataBindingConfiguration, type DataActionConfiguration, type EntityDefinition, type EntityQueryFilter, type JsonValue, type ThemePreset } from "@kritix/shared";
import { ThemePicker } from "../theme/ThemePicker.js";
import { componentRegistry } from "../renderer/componentRegistry.js";

type InspectorTab = "layout" | "style" | "animation" | "data" | "theme";

const tabs: Array<{ id: InspectorTab; label: string }> = [
  { id: "layout", label: "Layout" },
  { id: "style", label: "Style" },
  { id: "animation", label: "Motion" },
  { id: "data", label: "Data" },
  { id: "theme", label: "Theme" },
];

type ComponentField = { key: string; label: string; multiline?: boolean; numeric?: boolean; toggle?: boolean };
const componentFields: Partial<Record<ComponentType, ComponentField[]>> = {
  Heading: [{ key: "text", label: "Heading text", multiline: true }, { key: "level", label: "Heading level", numeric: true }],
  Text: [{ key: "text", label: "Text", multiline: true }],
  Navbar: [{ key: "brand", label: "Brand" }, { key: "brandHref", label: "Brand destination" }, { key: "linksText", label: "Navigation links", multiline: true }, { key: "sticky", label: "Stick to top while scrolling", toggle: true }],
  Footer: [{ key: "brand", label: "Brand" }, { key: "copyright", label: "Copyright" }, { key: "linksText", label: "Footer links", multiline: true }],
  Logo: [{ key: "text", label: "Logo text" }, { key: "href", label: "Destination" }],
  Avatar: [{ key: "name", label: "Name" }, { key: "src", label: "Image URL" }, { key: "size", label: "Size", numeric: true }],
  Video: [{ key: "title", label: "Title" }, { key: "src", label: "Video URL" }, { key: "poster", label: "Poster image URL" }],
  SocialLinks: [{ key: "linksText", label: "Social links", multiline: true }],
  Breadcrumbs: [{ key: "itemsText", label: "Breadcrumbs", multiline: true }],
  SearchField: [{ key: "name", label: "Field name" }, { key: "placeholder", label: "Placeholder" }, { key: "buttonText", label: "Button text" }],
  Select: [{ key: "label", label: "Label" }, { key: "name", label: "Field name" }, { key: "placeholder", label: "Placeholder" }, { key: "optionsText", label: "Options", multiline: true }],
  Checkbox: [{ key: "label", label: "Label" }, { key: "name", label: "Field name" }, { key: "optionValue", label: "Submitted value" }, { key: "checked", label: "Checked by default", toggle: true }, { key: "required", label: "Required", toggle: true }],
  Toggle: [{ key: "label", label: "Label" }, { key: "name", label: "Field name" }, { key: "optionValue", label: "Submitted value" }, { key: "checked", label: "On by default", toggle: true }, { key: "required", label: "Required", toggle: true }],
  RadioGroup: [{ key: "label", label: "Label" }, { key: "name", label: "Field name" }, { key: "optionsText", label: "Options", multiline: true }],
  Progress: [{ key: "label", label: "Label" }, { key: "value", label: "Value", numeric: true }, { key: "max", label: "Maximum", numeric: true }],
  Rating: [{ key: "label", label: "Label" }, { key: "value", label: "Rating", numeric: true }, { key: "max", label: "Maximum stars", numeric: true }],
  Table: [{ key: "title", label: "Title" }, { key: "rowsText", label: "Rows (CSV)", multiline: true }],
  Timeline: [{ key: "title", label: "Title" }, { key: "itemsText", label: "Timeline items", multiline: true }],
  FeatureList: [{ key: "title", label: "Title" }, { key: "itemsText", label: "Features", multiline: true }],
  PricingCard: [{ key: "title", label: "Plan name" }, { key: "price", label: "Price" }, { key: "period", label: "Billing period" }, { key: "featuresText", label: "Features", multiline: true }, { key: "buttonText", label: "Button text" }, { key: "href", label: "Button destination" }],
  ProductCard: [{ key: "title", label: "Product name" }, { key: "price", label: "Price" }, { key: "description", label: "Description", multiline: true }, { key: "imageUrl", label: "Image URL" }, { key: "buttonText", label: "Button text" }, { key: "href", label: "Destination" }],
  Announcement: [{ key: "label", label: "Label" }, { key: "text", label: "Message" }, { key: "href", label: "Destination" }],
  MetricGrid: [{ key: "title", label: "Title" }, { key: "metricsText", label: "Metrics", multiline: true }],
  CodeBlock: [{ key: "language", label: "Language" }, { key: "code", label: "Code", multiline: true }],
  MapCard: [{ key: "title", label: "Title" }, { key: "address", label: "Address" }, { key: "buttonText", label: "Button text" }],
};

function Field({ label, value, placeholder, onChange, type = "text", min, max, step }: {
  label: string;
  value: string | number;
  placeholder?: string;
  onChange: (value: string) => void;
  type?: "text" | "number";
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label className="inspector-field">
      <span>{label}</span>
      <input type={type} value={value} placeholder={placeholder} min={min} max={max} step={step} onChange={(event) => onChange(event.currentTarget.value)} />
    </label>
  );
}

const googleMaterialSymbols = [...new Set([
  "home", "dashboard", "menu", "close", "search", "person", "group", "groups", "group_add", "person_add", "person_remove", "account_circle", "manage_accounts", "settings", "notifications", "mail", "mark_email_read", "alternate_email", "chat", "forum", "send", "support_agent", "calendar_month", "calendar_today", "date_range", "event", "schedule", "alarm", "timer", "work", "business", "school", "engineering", "medical_services", "health_and_safety", "edit", "delete", "add", "remove", "check", "check_circle", "task_alt", "cancel", "pending", "error", "block", "arrow_forward", "arrow_back", "arrow_upward", "arrow_downward", "chevron_right", "chevron_left", "expand_more", "expand_less", "keyboard_arrow_down", "logout", "login", "favorite", "star", "grade", "shopping_cart", "shopping_bag", "inventory_2", "store", "storefront", "payments", "credit_card", "account_balance", "savings", "currency_rupee", "currency_exchange", "price_check", "receipt_long", "point_of_sale", "bar_chart", "monitoring", "analytics", "show_chart", "query_stats", "trending_up", "trending_down", "pie_chart", "stacked_bar_chart", "cloud", "cloud_upload", "cloud_download", "folder", "folder_open", "description", "article", "notes", "picture_as_pdf", "image", "photo_library", "attach_file", "link", "language", "help", "info", "warning", "verified", "verified_user", "shield", "security", "key", "lock", "lock_open", "visibility", "visibility_off", "upload", "download", "share", "filter_list", "sort", "refresh", "history", "update", "badge", "bolt", "rocket_launch", "apps", "widgets", "extension", "integration_instructions", "api", "database", "storage", "dns", "code", "terminal", "webhook", "schema", "data_object", "table_rows", "view_list", "view_module", "grid_view", "view_kanban", "tune", "palette", "brush", "format_color_fill", "dark_mode", "light_mode", "contrast", "brightness_6", "devices", "desktop_windows", "laptop", "phone_iphone", "tablet_mac", "print", "keyboard", "mouse", "wifi", "map", "location_on", "place", "directions", "near_me", "restaurant", "local_cafe", "phone", "call", "sms", "campaign", "contacts", "rocket", "public", "travel_explore", "favorite_border", "thumb_up", "thumb_down", "sentiment_satisfied", "emoji_objects", "lightbulb", "celebration", "auto_awesome", "star_rate", "more_horiz", "more_vert", "arrow_drop_down", "open_in_new", "launch", "first_page", "last_page", "undo", "redo", "play_arrow", "pause", "stop", "skip_next", "skip_previous", "done_all", "task", "description", "text_fields", "format_list_bulleted", "format_quote", "edit_note", "content_copy", "content_paste", "save", "save_as", "drive_file_move", "archive", "unarchive", "delete_forever", "restore", "build", "construction", "science", "biotech", "factory", "inventory", "flight", "directions_car", "pets", "fitness_center", "sports_soccer", "music_note", "movie", "videocam", "volume_up", "headphones", "camera_alt", "cloud_done", "sync", "sync_alt", "offline_bolt", "bolt", "speed", "timer_off", "hourglass_empty", "calendar_view_month", "event_available", "event_busy", "today", "person_search", "manage_search", "filter_alt", "settings_suggest", "admin_panel_settings", "policy", "fingerprint", "verified", "privacy_tip", "report", "help_center", "contact_support", "question_mark", "checklist", "assignment", "assignment_turned_in", "task_alt", "bookmark", "bookmarks", "flag", "push_pin", "label", "local_offer", "sell", "handshake", "volunteer_activism", "emoji_events", "military_tech", "workspace_premium", "star_half", "trending_flat", "horizontal_rule", "more",
])];

function iconGlyph(value: string): string {
  const normalized = value.trim();
  const explicit = /^(?:u\+|&#x)([\da-f]{4,6});?$/i.exec(normalized)?.[1];
  const bare = /^(?:e|f)[\da-f]{3,5}$/i.test(normalized) ? normalized : undefined;
  const codePoint = explicit ?? bare;
  if (!codePoint) return value.trim();
  const parsed = Number.parseInt(codePoint, 16);
  return parsed <= 0x10ffff ? String.fromCodePoint(parsed) : "";
}

function IconPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const filteredIcons = googleMaterialSymbols.filter((name) => name.includes(query.trim().toLowerCase()));
  return (
    <div className="icon-picker">
      <div className="inspector-field">
        <span>Google Material Symbol</span>
        <span className="icon-picker-value">
          <span className="material-symbols-outlined" aria-hidden="true">{iconGlyph(value)}</span>
          <input aria-label="Google Material Symbol name or code point" value={value} placeholder="Search or paste U+E88A" onChange={(event) => onChange(event.currentTarget.value)} />
          <button type="button" aria-expanded={open} aria-label={open ? "Close icon picker" : "Browse Google icons"} onClick={() => setOpen((current) => !current)}>{open ? "×" : "⌄"}</button>
        </span>
      </div>
      {open && <div className="icon-picker-popover">
        <label className="inspector-field"><span>Find an icon</span><input autoFocus value={query} placeholder="Try home, search, calendar…" onChange={(event) => setQuery(event.currentTarget.value)} /></label>
        <div className="icon-picker-grid" role="listbox" aria-label="Google Material Symbols">
          {filteredIcons.map((name) => <button key={name} type="button" role="option" aria-selected={value === name} title={name.replaceAll("_", " ")} onClick={() => { onChange(name); setOpen(false); }}><span className="material-symbols-outlined" aria-hidden="true">{name}</span><small>{name.replaceAll("_", " ")}</small></button>)}
          {filteredIcons.length === 0 && <p>No matching icons. Paste a Google icon name or code point above.</p>}
        </div>
      </div>}
      <p className="inspector-hint">Choose from Google Material Symbols, type a symbol name, or paste its code point (for example U+E88A). Leave blank for an empty icon slot.</p>
    </div>
  );
}

function pickerColor(value: string, fallback: string): string {
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(value.trim())?.[1];
  if (!hex) return fallback;
  if (hex.length === 3 || hex.length === 4) return `#${hex.slice(0, 3).split("").map((part) => `${part}${part}`).join("")}`;
  return `#${hex.slice(0, 6)}`;
}

function ColorField({ label, value, fallback, onChange }: { label: string; value: string; fallback: string; onChange: (value: string) => void }) {
  const inputId = useId();
  const [draft, setDraft] = useState(value);
  const lastEmittedValue = useRef<string | null>(null);
  useEffect(() => {
    if (lastEmittedValue.current === value) {
      lastEmittedValue.current = null;
      return;
    }
    setDraft(value);
  }, [value]);
  const pickerValue = pickerColor(value, fallback);

  const changeText = (nextValue: string): void => {
    setDraft(nextValue);
    const normalized = nextValue.trim();
    if (normalized === "" || CSS.supports("color", normalized)) {
      lastEmittedValue.current = normalized;
      onChange(normalized);
    }
  };

  return (
    <div className="inspector-field color-field">
      <span>{label}</span>
      <div className="color-control">
        <span className="color-picker-control" title={`Choose ${label.toLowerCase()} color`}>
          <span className="color-picker-preview" style={{ backgroundColor: pickerValue }} aria-hidden="true" />
          <input type="color" value={pickerValue} aria-label={`Pick ${label.toLowerCase()}`} onChange={(event) => { const nextValue = event.currentTarget.value.toUpperCase(); lastEmittedValue.current = nextValue; setDraft(nextValue); onChange(nextValue); }} />
        </span>
        <div className="color-text-control"><label htmlFor={inputId}>HEX / CSS</label><input id={inputId} type="text" value={draft} placeholder="#1A2B3C" spellCheck={false} autoComplete="off" aria-label={`${label} hex or CSS color`} onChange={(event) => changeText(event.currentTarget.value)} onBlur={() => { if (draft.trim() && !CSS.supports("color", draft.trim())) setDraft(value); }} /></div>
        <button className="color-reset-button" type="button" disabled={!value} aria-label={`Reset ${label.toLowerCase()}`} title={value ? "Use theme default" : "Already using theme default"} onClick={() => { lastEmittedValue.current = ""; setDraft(""); onChange(""); }}>↺</button>
      </div>
      <small>Pick a color or enter a hex value.</small>
    </div>
  );
}

function SelectField({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="inspector-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function TextAreaField({ label, value, placeholder, onChange }: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="inspector-field">
      <span>{label}</span>
      <textarea value={value} placeholder={placeholder} rows={4} onChange={(event) => onChange(event.currentTarget.value)} />
    </label>
  );
}

function updateStyle(node: ComponentNode, key: string, value: string): ComponentNode {
  const style = { ...node.style };
  if (value === "") delete style[key];
  else style[key] = value;
  return { ...node, style };
}

function updateAnimation<K extends keyof AnimationConfiguration>(node: ComponentNode, key: K, value: AnimationConfiguration[K] | undefined): ComponentNode {
  const animation = { ...node.animation };
  if (value === undefined) delete animation[key];
  else animation[key] = value;
  return { ...node, animation };
}

export function Inspector({
  selectedNode,
  onUpdateNode,
  onUploadImage,
  entities,
  activeTheme,
  onThemeChange,
}: {
  selectedNode: ComponentNode | null;
  onUpdateNode: (updater: (node: ComponentNode) => ComponentNode) => void;
  onUploadImage: (file: File) => Promise<string>;
  entities: Array<Pick<EntityDefinition, "id" | "name" | "slug" | "fields">>;
  activeTheme: ThemePreset;
  onThemeChange: (theme: ThemePreset) => void;
}) {
  const [tab, setTab] = useState<InspectorTab>("layout");
  const [filterDraft, setFilterDraft] = useState("[]");
  const [filterError, setFilterError] = useState("");
  const filterInputEdit = useRef(false);
  const filterSignature = JSON.stringify(selectedNode?.dataBinding?.filters ?? []);
  useEffect(() => {
    if (filterInputEdit.current) {
      filterInputEdit.current = false;
      return;
    }
    setFilterDraft(JSON.stringify(selectedNode?.dataBinding?.filters ?? [], null, 2));
    setFilterError("");
  }, [selectedNode?.id, filterSignature]);
  const [imageUploading, setImageUploading] = useState(false);
  const [imageUploadError, setImageUploadError] = useState("");

  const updateProp = (key: string, value: JsonValue): void => {
    if (!selectedNode) return;
    onUpdateNode((node) => ({ ...node, props: { ...node.props, [key]: value } }));
  };

  const updateStyleValue = (key: string, value: string): void => {
    if (selectedNode) onUpdateNode((node) => updateStyle(node, key, value));
  };

  const handleImageUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
    if (!supportedTypes.has(file.type)) {
      setImageUploadError("Choose a JPEG, PNG, WebP, GIF, or AVIF image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageUploadError("Images must be 5 MB or smaller.");
      return;
    }
    setImageUploading(true);
    setImageUploadError("");
    try {
      const src = await onUploadImage(file);
      onUpdateNode((node) => ({
        ...node,
        props: {
          ...node.props,
          src,
          alt: typeof node.props.alt === "string" && node.props.alt.trim()
            ? node.props.alt
            : file.name.replace(/\.[^.]+$/, ""),
        },
      }));
    } catch (error) {
      setImageUploadError(error instanceof Error ? error.message : "The image could not be uploaded.");
    } finally {
      setImageUploading(false);
    }
  };

  const renderLayout = () => {
    if (!selectedNode) return <p className="inspector-empty">Select a component to edit its layout.</p>;
    const listItems = Array.isArray(selectedNode.props.items) ? selectedNode.props.items.map((item) => item === null ? "" : typeof item === "string" || typeof item === "number" || typeof item === "boolean" ? String(item) : JSON.stringify(item)) : [];
    return (
      <div className="inspector-controls">
        <div className="selected-component-card"><span className="selected-component-icon">◇</span><span><strong>{selectedNode.type}</strong><small>{selectedNode.id.slice(0, 8)}</small></span></div>
        {componentFields[selectedNode.type] && <>
          <div className="inspector-group-label">{selectedNode.type} settings</div>
          {componentFields[selectedNode.type]?.map((field) => {
            const rawValue = selectedNode.props[field.key];
            if (field.toggle) return <label className="binding-toggle" key={field.key}><input type="checkbox" checked={rawValue === true} onChange={(event) => updateProp(field.key, event.currentTarget.checked)} /><span><strong>{field.label}</strong></span></label>;
            if (field.multiline) return <TextAreaField key={field.key} label={field.label} value={typeof rawValue === "string" ? rawValue : ""} onChange={(value) => updateProp(field.key, value)} />;
            const value = typeof rawValue === "string" || typeof rawValue === "number" ? rawValue : "";
            return <Field key={field.key} label={field.label} type={field.numeric ? "number" : "text"} value={value} onChange={(nextValue) => updateProp(field.key, field.numeric ? Number(nextValue) || 0 : nextValue)} />;
          })}
        </>}
        {selectedNode.type === "Icon" && <>
          <div className="inspector-group-label">Icon selection</div>
          <IconPicker value={typeof selectedNode.props.name === "string" ? selectedNode.props.name : ""} onChange={(value) => updateProp("name", value)} />
        </>}
        {selectedNode.type === "List" && (
          <>
            <div className="inspector-group-label">List items</div>
            <SelectField label="List style" value={selectedNode.props.listType === "ordered" ? "ordered" : "unordered"} options={[{ value: "unordered", label: "Bulleted" }, { value: "ordered", label: "Numbered" }]} onChange={(value) => updateProp("listType", value)} />
            {listItems.length > 0 ? <div className="inspector-row-editor">{listItems.map((item, index) => <label className="inspector-row-input" key={`${selectedNode.id}-list-item-${index}`}><span>{index + 1}</span><input aria-label={`List item ${index + 1}`} value={item} onChange={(event) => updateProp("items", listItems.map((current, itemIndex) => itemIndex === index ? event.currentTarget.value : current))} /><button type="button" aria-label={`Remove list item ${index + 1}`} title="Remove item" onClick={() => updateProp("items", listItems.filter((_, itemIndex) => itemIndex !== index))}>×</button></label>)}</div> : <p className="inspector-hint">This list is empty. Add an item to get started.</p>}
            <button className="inspector-add-row" type="button" onClick={() => updateProp("items", [...listItems, "New list item"])}>＋ Add list item</button>
          </>
        )}
        {(selectedNode.type === "Stack" || selectedNode.type === "Grid") && (
          <Field label="Gap" type="number" min={0} max={240} value={typeof selectedNode.props.gap === "number" ? selectedNode.props.gap : 16} onChange={(value) => updateProp("gap", Number(value) || 0)} />
        )}
        {selectedNode.type === "Stack" && (
          <SelectField label="Direction" value={selectedNode.props.direction === "row" ? "row" : "column"} options={[{ value: "column", label: "Vertical" }, { value: "row", label: "Horizontal" }]} onChange={(value) => updateProp("direction", value)} />
        )}
        {selectedNode.type === "Grid" && (
          <>
            <Field label="Columns" type="number" min={1} max={8} value={typeof selectedNode.props.columns === "number" ? selectedNode.props.columns : 2} onChange={(value) => updateProp("columns", Math.max(1, Math.min(8, Number(value) || 1)))} />
            <Field label="Row gap" type="number" min={0} max={240} value={typeof selectedNode.props.rowGap === "number" ? selectedNode.props.rowGap : (typeof selectedNode.props.gap === "number" ? selectedNode.props.gap : 16)} onChange={(value) => updateProp("rowGap", Math.max(0, Math.min(240, Number(value) || 0)))} />
            <Field label="Column gap" type="number" min={0} max={240} value={typeof selectedNode.props.columnGap === "number" ? selectedNode.props.columnGap : (typeof selectedNode.props.gap === "number" ? selectedNode.props.gap : 16)} onChange={(value) => updateProp("columnGap", Math.max(0, Math.min(240, Number(value) || 0)))} />
            <div className="inspector-group-label">Grid rows & text cells</div>
            {listItems.length > 0 ? <div className="inspector-row-editor">{listItems.map((item, index) => <label className="inspector-row-input" key={`${selectedNode.id}-grid-item-${index}`}><span>{index + 1}</span><input aria-label={`Grid item ${index + 1}`} value={item} onChange={(event) => updateProp("items", listItems.map((current, itemIndex) => itemIndex === index ? event.currentTarget.value : current))} /><button type="button" aria-label={`Remove grid item ${index + 1}`} title="Remove item" onClick={() => updateProp("items", listItems.filter((_, itemIndex) => itemIndex !== index))}>×</button></label>)}</div> : <p className="inspector-hint">Add editable text cells here, or select a component and add it from the component panel. Cells wrap into rows based on the column count.</p>}
            <div className="inspector-add-row-group"><button className="inspector-add-row" type="button" onClick={() => updateProp("items", [...listItems, `Grid item ${listItems.length + 1}`])}>＋ Add cell</button><button className="inspector-add-row" type="button" onClick={() => { const columns = Math.max(1, Math.min(8, Math.floor(Number(selectedNode.props.columns) || 2))); const count = listItems.length + (selectedNode.children?.length ?? 0); const pad = count % columns === 0 ? 0 : columns - count % columns; const additions = Array.from({ length: pad + columns }, (_, index) => `Grid item ${listItems.length + index + 1}`); updateProp("items", [...listItems, ...additions]); }}>＋ Add row</button></div>
            <p className="inspector-hint">Grid cells are text items. Components added from the component panel stay editable as regular child components.</p>
          </>
        )}
        {selectedNode.type === "Carousel" && (
          <>
            <div className="inspector-group-label">Slides</div>
            <p className="inspector-hint">{selectedNode.children?.length ?? 0} slides. Select the carousel, then add images or other components from the drawer.</p>
            <label className="binding-toggle"><input type="checkbox" checked={selectedNode.props.showArrows !== false} onChange={(event) => updateProp("showArrows", event.currentTarget.checked)} /><span><strong>Arrow controls</strong><small>Show previous and next buttons</small></span></label>
            <label className="binding-toggle"><input type="checkbox" checked={selectedNode.props.showDots !== false} onChange={(event) => updateProp("showDots", event.currentTarget.checked)} /><span><strong>Slide indicators</strong><small>Show clickable position dots</small></span></label>
            <label className="binding-toggle"><input type="checkbox" checked={selectedNode.props.autoPlay === true} onChange={(event) => updateProp("autoPlay", event.currentTarget.checked)} /><span><strong>Auto play</strong><small>Advance slides on the live app</small></span></label>
            {selectedNode.props.autoPlay === true && <Field label="Interval (ms)" type="number" min={1_000} max={60_000} step={500} value={typeof selectedNode.props.intervalMs === "number" ? selectedNode.props.intervalMs : 5_000} onChange={(value) => updateProp("intervalMs", Math.max(1_000, Math.min(60_000, Number(value) || 5_000)))} />}
          </>
        )}
        {selectedNode.type === "Form" && (
          <>
            <div className="inspector-group-label">Form layout</div>
            <Field label="Columns" type="number" min={1} max={4} value={typeof selectedNode.props.columns === "number" ? selectedNode.props.columns : 1} onChange={(value) => updateProp("columns", Math.max(1, Math.min(4, Number(value) || 1)))} />
            <Field label="Field gap" type="number" min={0} max={120} value={typeof selectedNode.props.gap === "number" ? selectedNode.props.gap : 16} onChange={(value) => updateProp("gap", Math.max(0, Math.min(120, Number(value) || 0)))} />
            <Field label="Success message" value={typeof selectedNode.props.successMessage === "string" ? selectedNode.props.successMessage : "Your response was saved."} onChange={(value) => updateProp("successMessage", value)} />
            <p className="inspector-hint">Add fields inside this Form, then choose a submit button and connect a collection in the Data tab.</p>
          </>
        )}
        {selectedNode.type === "Input" && (
          <>
            <div className="inspector-group-label">Form field</div>
            <Field label="Label" value={typeof selectedNode.props.label === "string" ? selectedNode.props.label : ""} placeholder="Field label" onChange={(value) => updateProp("label", value)} />
            <Field label="Field name" value={typeof selectedNode.props.name === "string" ? selectedNode.props.name : ""} placeholder="unique_field_name" onChange={(value) => updateProp("name", value)} />
            <SelectField label="Field type" value={typeof selectedNode.props.inputType === "string" ? selectedNode.props.inputType : "text"} options={[
              { value: "text", label: "Text" }, { value: "email", label: "Email" }, { value: "number", label: "Number" }, { value: "tel", label: "Phone" }, { value: "url", label: "URL" }, { value: "password", label: "Password" }, { value: "search", label: "Search" }, { value: "date", label: "Date" }, { value: "time", label: "Time" }, { value: "checkbox", label: "Checkbox" }, { value: "radio", label: "Radio" }, { value: "select", label: "Dropdown" },
            ]} onChange={(value) => updateProp("inputType", value)} />
            {selectedNode.props.inputType === "select" && <TextAreaField label="Options" value={typeof selectedNode.props.options === "string" ? selectedNode.props.options : "Option 1\nOption 2"} placeholder={"value | label\nOption values, one per line"} onChange={(value) => updateProp("options", value)} />}
            {(selectedNode.props.inputType === "checkbox" || selectedNode.props.inputType === "radio") && <>
              <Field label="Submitted value" value={typeof selectedNode.props.optionValue === "string" ? selectedNode.props.optionValue : "yes"} onChange={(value) => updateProp("optionValue", value)} />
              <label className="binding-toggle"><input type="checkbox" checked={selectedNode.props.checked === true} onChange={(event) => updateProp("checked", event.currentTarget.checked)} /><span><strong>Checked by default</strong></span></label>
            </>}
            {selectedNode.props.inputType !== "checkbox" && selectedNode.props.inputType !== "radio" && selectedNode.props.inputType !== "select" && <>
              <Field label="Placeholder" value={typeof selectedNode.props.placeholder === "string" ? selectedNode.props.placeholder : ""} onChange={(value) => updateProp("placeholder", value)} />
              <Field label="Default value" value={typeof selectedNode.props.value === "string" || typeof selectedNode.props.value === "number" ? selectedNode.props.value : ""} onChange={(value) => updateProp("value", value)} />
            </>}
            {selectedNode.props.inputType === "select" && <Field label="Placeholder" value={typeof selectedNode.props.placeholder === "string" ? selectedNode.props.placeholder : "Choose an option"} onChange={(value) => updateProp("placeholder", value)} />}
            <label className="binding-toggle"><input type="checkbox" checked={selectedNode.props.required === true} onChange={(event) => updateProp("required", event.currentTarget.checked)} /><span><strong>Required field</strong><small>Validate before the form submits</small></span></label>
          </>
        )}
        {selectedNode.type === "Textarea" && (
          <>
            <div className="inspector-group-label">Form field</div>
            <Field label="Label" value={typeof selectedNode.props.label === "string" ? selectedNode.props.label : ""} placeholder="Field label" onChange={(value) => updateProp("label", value)} />
            <Field label="Field name" value={typeof selectedNode.props.name === "string" ? selectedNode.props.name : ""} placeholder="unique_field_name" onChange={(value) => updateProp("name", value)} />
            <Field label="Placeholder" value={typeof selectedNode.props.placeholder === "string" ? selectedNode.props.placeholder : ""} onChange={(value) => updateProp("placeholder", value)} />
            <Field label="Default value" value={typeof selectedNode.props.value === "string" ? selectedNode.props.value : ""} onChange={(value) => updateProp("value", value)} />
            <Field label="Visible rows" type="number" min={2} max={20} value={typeof selectedNode.props.rows === "number" ? selectedNode.props.rows : 4} onChange={(value) => updateProp("rows", Math.max(2, Math.min(20, Number(value) || 4)))} />
            <label className="binding-toggle"><input type="checkbox" checked={selectedNode.props.required === true} onChange={(event) => updateProp("required", event.currentTarget.checked)} /><span><strong>Required field</strong><small>Validate before the form submits</small></span></label>
          </>
        )}
        {selectedNode.type === "Button" && (
          <>
            <div className="inspector-group-label">Button</div>
            <Field label="Button text" value={typeof selectedNode.props.text === "string" ? selectedNode.props.text : "Continue"} onChange={(value) => updateProp("text", value)} />
            <SelectField label="Action" value={typeof selectedNode.props.buttonType === "string" ? selectedNode.props.buttonType : "button"} options={[{ value: "button", label: "Button" }, { value: "submit", label: "Submit form" }, { value: "reset", label: "Reset form" }]} onChange={(value) => updateProp("buttonType", value)} />
            <SelectField label="Style" value={typeof selectedNode.props.variant === "string" ? selectedNode.props.variant : "primary"} options={[{ value: "primary", label: "Primary" }, { value: "secondary", label: "Secondary" }, { value: "quiet", label: "Quiet" }]} onChange={(value) => updateProp("variant", value)} />
          </>
        )}
        {selectedNode.type === "Hero" && (
          <>
            <div className="inspector-group-label">Hero design</div>
            <SelectField label="Layout style" value={typeof selectedNode.props.design === "string" ? selectedNode.props.design : "aurora"} options={[{ value: "aurora", label: "Aurora glow" }, { value: "centered", label: "Centered" }, { value: "split", label: "Split with media" }, { value: "banner", label: "Compact banner" }, { value: "minimal", label: "Minimal" }]} onChange={(value) => updateProp("design", value)} />
            <Field label="Eyebrow" value={typeof selectedNode.props.eyebrow === "string" ? selectedNode.props.eyebrow : "A better way to build"} onChange={(value) => updateProp("eyebrow", value)} />
            <Field label="Headline" value={typeof selectedNode.props.title === "string" ? selectedNode.props.title : "Make your next idea real."} onChange={(value) => updateProp("title", value)} />
            <TextAreaField label="Description" value={typeof selectedNode.props.description === "string" ? selectedNode.props.description : "Bring your best ideas to life with a page that is clear, confident, and unmistakably yours."} onChange={(value) => updateProp("description", value)} />
            <Field label="Button text" value={typeof selectedNode.props.actionText === "string" ? selectedNode.props.actionText : "Explore features"} onChange={(value) => updateProp("actionText", value)} />
            <Field label="Button link" value={typeof selectedNode.props.actionHref === "string" ? selectedNode.props.actionHref : "#features"} placeholder="https:// or #section" onChange={(value) => updateProp("actionHref", value)} />
            <p className="inspector-hint">Add an Image or other component inside a split hero to fill its media column.</p>
          </>
        )}
        {selectedNode.type === "Accordion" && (
          <>
            <div className="inspector-group-label">Accordion</div>
            <Field label="Trigger title" value={typeof selectedNode.props.title === "string" ? selectedNode.props.title : "More details"} onChange={(value) => updateProp("title", value)} />
            <label className="binding-toggle"><input type="checkbox" checked={selectedNode.props.defaultOpen === true} onChange={(event) => updateProp("defaultOpen", event.currentTarget.checked)} /><span><strong>Open by default</strong><small>Show the content when the page loads</small></span></label>
          </>
        )}
        {selectedNode.type === "Quote" && (
          <>
            <div className="inspector-group-label">Quote</div>
            <TextAreaField label="Quote text" value={typeof selectedNode.props.text === "string" ? selectedNode.props.text : ""} onChange={(value) => updateProp("text", value)} />
            <Field label="Attribution" value={typeof selectedNode.props.attribution === "string" ? selectedNode.props.attribution : ""} onChange={(value) => updateProp("attribution", value)} />
            <Field label="Role or company" value={typeof selectedNode.props.role === "string" ? selectedNode.props.role : ""} onChange={(value) => updateProp("role", value)} />
          </>
        )}
        {selectedNode.type === "Stat" && (
          <>
            <div className="inspector-group-label">Statistic</div>
            <Field label="Value" value={typeof selectedNode.props.value === "string" || typeof selectedNode.props.value === "number" ? selectedNode.props.value : ""} onChange={(value) => updateProp("value", value)} />
            <Field label="Label" value={typeof selectedNode.props.label === "string" ? selectedNode.props.label : ""} onChange={(value) => updateProp("label", value)} />
            <Field label="Caption" value={typeof selectedNode.props.caption === "string" ? selectedNode.props.caption : ""} onChange={(value) => updateProp("caption", value)} />
          </>
        )}
        {selectedNode.type === "Callout" && (
          <>
            <div className="inspector-group-label">Callout</div>
            <SelectField label="Tone" value={typeof selectedNode.props.variant === "string" ? selectedNode.props.variant : "info"} options={[{ value: "info", label: "Information" }, { value: "success", label: "Success" }, { value: "warning", label: "Warning" }]} onChange={(value) => updateProp("variant", value)} />
            <Field label="Title" value={typeof selectedNode.props.title === "string" ? selectedNode.props.title : ""} onChange={(value) => updateProp("title", value)} />
            <TextAreaField label="Message" value={typeof selectedNode.props.message === "string" ? selectedNode.props.message : ""} onChange={(value) => updateProp("message", value)} />
          </>
        )}
        {selectedNode.type === "Chart" && (
          <>
            <div className="inspector-group-label">Chart</div>
            <Field label="Title" value={typeof selectedNode.props.title === "string" ? selectedNode.props.title : ""} onChange={(value) => updateProp("title", value)} />
            <SelectField label="Chart type" value={typeof selectedNode.props.chartType === "string" ? selectedNode.props.chartType : "bar"} options={[{ value: "bar", label: "Bar" }, { value: "line", label: "Line" }, { value: "area", label: "Area" }, { value: "donut", label: "Donut" }]} onChange={(value) => updateProp("chartType", value)} />
            {!selectedNode.dataBinding?.groupBy && <>
              <TextAreaField label="Chart data" value={typeof selectedNode.props.data === "string" ? selectedNode.props.data : ""} placeholder={"One label, value per line\nJan, 32\nFeb, 48"} onChange={(value) => updateProp("data", value)} />
              <Field label="Record label field" value={typeof selectedNode.props.labelField === "string" ? selectedNode.props.labelField : "label"} placeholder="month" onChange={(value) => updateProp("labelField", value)} />
              <p className="inspector-hint">Use “Label, value” rows for manual data, or connect a backend entity in the Data tab to count records by a property.</p>
            </>}
            {selectedNode.dataBinding?.groupBy && <p className="inspector-hint">This chart counts matching backend records grouped by the selected property.</p>}
          </>
        )}
        {selectedNode.type === "Image" && (
          <>
            <div className="inspector-group-label">Image</div>
            <Field label="Source URL" value={typeof selectedNode.props.src === "string" ? selectedNode.props.src : ""} placeholder="https://example.com/photo.jpg" onChange={(value) => updateProp("src", value)} />
            <Field label="Alt text" value={typeof selectedNode.props.alt === "string" ? selectedNode.props.alt : ""} placeholder="Describe the image" onChange={(value) => updateProp("alt", value)} />
            <label className="asset-upload-control">
              <span>{imageUploading ? "Uploading image…" : "Upload an image"}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={imageUploading} onChange={(event) => void handleImageUpload(event)} />
            </label>
            <p className="inspector-hint">JPEG, PNG, WebP, GIF, or AVIF · maximum 5 MB</p>
            {imageUploadError && <p className="image-upload-error" role="alert">{imageUploadError}</p>}
          </>
        )}
        {selectedNode.type === "Link" && (
          <>
            <div className="inspector-group-label">Link</div>
            <Field label="Destination URL" value={typeof selectedNode.props.href === "string" ? selectedNode.props.href : ""} placeholder="https://example.com" onChange={(value) => updateProp("href", value)} />
            <SelectField label="Open link" value={selectedNode.props.target === "_blank" ? "_blank" : "_self"} options={[{ value: "_self", label: "In this tab" }, { value: "_blank", label: "In a new tab" }]} onChange={(value) => updateProp("target", value)} />
          </>
        )}
        <div className="inspector-group-label">Size</div>
        <Field label="Width" value={selectedNode.style?.width ?? ""} placeholder="auto or 100%" onChange={(value) => updateStyleValue("width", value)} />
        <Field label="Height" value={selectedNode.style?.height ?? ""} placeholder="auto, 320px, 40vh" onChange={(value) => updateStyleValue("height", value)} />
        <Field label="Min height" value={selectedNode.style?.minHeight ?? ""} placeholder="e.g. 180px or 30vh" onChange={(value) => updateStyleValue("minHeight", value)} />
        <Field label="Max height" value={selectedNode.style?.maxHeight ?? ""} placeholder="e.g. 640px" onChange={(value) => updateStyleValue("maxHeight", value)} />
        <p className="inspector-hint">Use px, %, vh, or auto. Leave blank to size naturally to the content.</p>
        <Field label="Max width" value={selectedNode.style?.maxWidth ?? ""} placeholder="e.g. 720px" onChange={(value) => updateStyleValue("maxWidth", value)} />
        <Field label="Padding" value={selectedNode.style?.padding ?? ""} placeholder="e.g. 24px" onChange={(value) => updateStyleValue("padding", value)} />
      </div>
    );
  };

  const renderStyle = () => {
    if (!selectedNode) return <p className="inspector-empty">Select a component to edit its appearance.</p>;
    return (
      <div className="inspector-controls">
        <div className="inspector-group-label">Color</div>
        <ColorField label="Text color" value={String(selectedNode.style?.color ?? "")} fallback="#F4F5FB" onChange={(value) => updateStyleValue("color", value)} />
        <ColorField label="Background" value={String(selectedNode.style?.backgroundColor ?? "")} fallback="#6366F1" onChange={(value) => updateStyleValue("backgroundColor", value)} />
        <div className="inspector-group-label">Type & shape</div>
        <Field label="Font size" value={selectedNode.style?.fontSize ?? ""} placeholder="e.g. 18px" onChange={(value) => updateStyleValue("fontSize", value)} />
        <Field label="Font weight" type="number" min={100} max={900} step={100} value={selectedNode.style?.fontWeight ?? ""} placeholder="Theme default" onChange={(value) => updateStyleValue("fontWeight", value)} />
        <Field label="Corner radius" value={selectedNode.style?.borderRadius ?? ""} placeholder="Theme default" onChange={(value) => updateStyleValue("borderRadius", value)} />
        <SelectField label="Text align" value={String(selectedNode.style?.textAlign ?? "left")} options={[{ value: "left", label: "Left" }, { value: "center", label: "Center" }, { value: "right", label: "Right" }]} onChange={(value) => updateStyleValue("textAlign", value)} />
      </div>
    );
  };

  const renderAnimation = () => {
    if (!selectedNode) return <p className="inspector-empty">Select a component to add motion.</p>;
    return (
      <div className="inspector-controls">
        <SelectField
          label="Entrance"
          value={selectedNode.animation?.entrance ?? "none"}
          options={entranceAnimationPresets.map((preset) => ({ value: preset, label: preset === "none" ? "None" : preset }))}
          onChange={(value) => onUpdateNode((node) => updateAnimation(node, "entrance", value as AnimationConfiguration["entrance"]))}
        />
        <SelectField
          label="Hover"
          value={selectedNode.animation?.hover ?? "none"}
          options={hoverAnimationPresets.map((preset) => ({ value: preset, label: preset === "none" ? "None" : preset }))}
          onChange={(value) => onUpdateNode((node) => updateAnimation(node, "hover", value as AnimationConfiguration["hover"]))}
        />
        <div className="inspector-group-label">Timing</div>
        <Field label="Duration (ms)" type="number" min={0} max={10_000} value={selectedNode.animation?.durationMs ?? ""} placeholder="420" onChange={(value) => onUpdateNode((node) => updateAnimation(node, "durationMs", value === "" ? undefined : Math.max(0, Math.min(10_000, Number(value) || 0))))} />
        <Field label="Delay (ms)" type="number" min={0} max={60_000} value={selectedNode.animation?.delayMs ?? ""} placeholder="0" onChange={(value) => onUpdateNode((node) => updateAnimation(node, "delayMs", value === "" ? undefined : Math.max(0, Math.min(60_000, Number(value) || 0))))} />
        <Field label="Stagger (ms)" type="number" min={0} max={5_000} value={selectedNode.animation?.staggerMs ?? ""} placeholder="80" onChange={(value) => onUpdateNode((node) => updateAnimation(node, "staggerMs", value === "" ? undefined : Math.max(0, Math.min(5_000, Number(value) || 0))))} />
        <p className="inspector-hint">Entrance and hover presets are rendered directly from the component AST.</p>
      </div>
    );
  };

  const renderData = () => {
    if (!selectedNode) return <p className="inspector-empty">Select a component to connect live app data.</p>;
    if (selectedNode.type === "Carousel") return <p className="inspector-hint">Carousel slides and images are managed directly in the frontend. Add or edit Image components inside the Carousel to change its slides.</p>;
    const binding = selectedNode.dataBinding;
    const action = selectedNode.dataAction;
    const boundEntity = binding?.entityName ? entities.find((entity) => entity.slug === binding.entityName || entity.name.toLowerCase() === binding.entityName?.toLowerCase()) : undefined;
    const availableTableFields = boundEntity?.fields ?? [];
    const storedTableFields = Array.isArray(selectedNode.props.visibleFields)
      ? selectedNode.props.visibleFields.filter((field): field is string => typeof field === "string" && availableTableFields.some((item) => item.name === field))
      : availableTableFields.map((field) => field.name);
    const chartGroupFields = boundEntity?.fields.filter((field) => ["String", "Email", "Number", "Boolean", "Date", "Relation"].includes(field.type)) ?? [];
    const componentBindingTypes: Partial<Record<ComponentType, string[]>> = {
      Image: ["File/Image", "Attachment", "String"],
      MapCard: ["Location"],
    };
    const componentBindingFields = componentBindingTypes[selectedNode.type]
      ? boundEntity?.fields.filter((field) => componentBindingTypes[selectedNode.type]?.includes(field.type)) ?? []
      : [];
    const actionEntity = action ? entities.find((entity) => entity.slug === action.entityName || entity.name.toLowerCase() === action.entityName.toLowerCase()) : undefined;
    const setBinding = (next: DataBindingConfiguration | undefined): void => {
      onUpdateNode((node) => {
        if (!next) {
          const { dataBinding: _dataBinding, ...rest } = node;
          return rest;
        }
        return { ...node, dataBinding: next };
      });
    };
    const setAction = (next: DataActionConfiguration | undefined): void => {
      onUpdateNode((node) => {
        if (!next) {
          const { dataAction: _dataAction, ...rest } = node;
          return rest;
        }
        return { ...node, dataAction: next };
      });
    };
    const updateFilters = (value: string): void => {
      setFilterDraft(value);
      try {
        const parsed: unknown = JSON.parse(value);
        if (!Array.isArray(parsed)) throw new Error("Filters must be a JSON array.");
        const result = entityQueryInputSchema.safeParse({ filters: parsed, sortOrder: "desc", page: 1, pageSize: 25, includeRelations: true });
        if (!result.success) throw new Error(result.error.issues[0]?.message ?? "The filters are invalid.");
        setFilterError("");
        if (!binding) return;
        const filters = result.data.filters as EntityQueryFilter[];
        if (JSON.stringify(filters) !== JSON.stringify(binding.filters ?? [])) {
          filterInputEdit.current = true;
          setBinding({ ...binding, filters });
        }
      } catch (error) {
        setFilterError(error instanceof Error ? error.message : "Enter a valid filter array.");
      }
    };

    return (
      <div className="inspector-controls">
        <label className="binding-toggle">
          <input type="checkbox" checked={Boolean(binding)} onChange={(event) => {
            if (!event.currentTarget.checked) { setBinding(undefined); return; }
            const chartEntity = selectedNode.type === "Chart" ? entities[0] : undefined;
            setBinding(chartEntity
              ? { entityName: chartEntity.slug, mode: "collection", includeRelations: false }
              : { collectionName: "records", mode: "collection", ...(selectedNode.type === "Chart" ? { field: "value" } : {}) });
          }} />
          <span><strong>Connect runtime data</strong><small>Query an entity or legacy collection for this component</small></span>
        </label>
        {binding && (
          <>
            <SelectField label="Data source" value={binding.entityName ? "entity" : "collection"} options={[{ value: "entity", label: "Backend entity" }, { value: "collection", label: "Legacy collection" }]} onChange={(source) => {
              if (source === "entity") {
                const currentEntity = boundEntity ?? entities[0];
                if (currentEntity) setBinding({ ...binding, entityName: currentEntity.slug, collectionName: undefined, mode: selectedNode.type === "Chart" ? "collection" : binding.mode, filters: [], sortBy: undefined, groupBy: undefined, field: selectedNode.type === "Chart" ? undefined : binding.field, targetProp: undefined });
                else setBinding(undefined);
              } else setBinding({ collectionName: binding.collectionName ?? "records", mode: binding.mode, field: binding.field, groupBy: undefined });
            }} />
            {binding.entityName
              ? <SelectField label="Backend entity" value={boundEntity?.slug ?? binding.entityName} options={[...(boundEntity ? [] : [{ value: binding.entityName, label: `Unavailable entity: ${binding.entityName}` }]), ...entities.map((entity) => ({ value: entity.slug, label: entity.name }))]} onChange={(entityName) => {
                const entity = entities.find((item) => item.slug === entityName);
                setBinding(entity ? { ...binding, entityName: entity.slug, filters: [], sortBy: undefined, field: undefined, groupBy: undefined } : undefined);
                if (entity && selectedNode.type === "Table") updateProp("visibleFields", entity.fields.map((field) => field.name));
              }} />
              : <Field label="Collection" value={binding.collectionName ?? ""} placeholder="records" onChange={(collectionName) => setBinding({ ...binding, collectionName })} />}
            {selectedNode.type === "Table" && binding.entityName && binding.mode === "collection" && boundEntity && <div className="table-column-picker">
              <div className="inspector-group-label">Visible table fields</div>
              <p className="inspector-hint">Choose which backend fields appear and arrange them in the order users will see.</p>
              <label className="inspector-field"><span>Add a field</span><select value="" onChange={(event) => {
                const fieldName = event.currentTarget.value;
                if (fieldName) updateProp("visibleFields", [...storedTableFields, fieldName]);
              }}><option value="">Choose a field…</option>{availableTableFields.filter((field) => !storedTableFields.includes(field.name)).map((field) => <option key={field.id} value={field.name}>{field.label}</option>)}</select></label>
              {storedTableFields.length ? <ol className="table-column-list">{storedTableFields.map((name, index) => {
                const field = availableTableFields.find((item) => item.name === name);
                if (!field) return null;
                return <li key={field.id}><span><strong>{field.label}</strong><small>{field.name}</small></span><div><button type="button" title={`Move ${field.label} up`} aria-label={`Move ${field.label} up`} disabled={index === 0} onClick={() => { const next = [...storedTableFields]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; updateProp("visibleFields", next); }}>↑</button><button type="button" title={`Move ${field.label} down`} aria-label={`Move ${field.label} down`} disabled={index === storedTableFields.length - 1} onClick={() => { const next = [...storedTableFields]; [next[index], next[index + 1]] = [next[index + 1]!, next[index]!]; updateProp("visibleFields", next); }}>↓</button><button type="button" className="is-remove" aria-label={`Remove ${field.label}`} title={`Remove ${field.label}`} onClick={() => updateProp("visibleFields", storedTableFields.filter((item) => item !== name))}>×</button></div></li>;
              })}</ol> : <p className="inspector-hint">No fields selected. The runtime table will show a record details action for each row.</p>}
            </div>}
            {(selectedNode.type !== "Chart" || !binding.entityName || binding.mode === "record") && <SelectField label="Query mode" value={binding.mode} options={[{ value: "collection", label: "Collection" }, { value: "record", label: "Single record" }]} onChange={(mode) => setBinding({ ...binding, mode: mode as "collection" | "record", groupBy: mode === "collection" ? binding.groupBy : undefined })} />}
            {selectedNode.type === "Chart" && binding.entityName && binding.mode === "collection"
              ? <>
                <SelectField label="Group and count by" value={binding.groupBy ?? ""} options={[{ value: "", label: "Choose a property" }, ...(binding.groupBy && !chartGroupFields.some((field) => field.name === binding.groupBy) ? [{ value: binding.groupBy, label: `Unavailable property: ${binding.groupBy}` }] : []), ...chartGroupFields.map((field) => ({ value: field.name, label: field.label }))]} onChange={(groupBy) => setBinding({ ...binding, groupBy: groupBy || undefined, field: groupBy ? undefined : binding.field, targetProp: undefined })} />
                <p className="inspector-hint">Counts matching records for each value (for example, users per department) and shows the 12 most common values.</p>
              </>
              : componentBindingTypes[selectedNode.type]
                ? <SelectField label={selectedNode.type === "MapCard" ? "Location property" : "Image property"} value={binding.field ?? ""} options={[{ value: "", label: "Choose a property" }, ...(binding.field && !componentBindingFields.some((field) => field.name === binding.field) ? [{ value: binding.field, label: `Unavailable property: ${binding.field}` }] : []), ...componentBindingFields.map((field) => ({ value: field.name, label: `${field.label} · ${field.type === "Attachment" ? "File/Image" : field.type}` }))]} onChange={(field) => setBinding({ ...binding, field: field || undefined })} />
                : <Field label={selectedNode.type === "Chart" ? "Numeric value field" : "Field path"} value={binding.field ?? ""} placeholder={selectedNode.type === "Chart" ? "value" : "customer.name"} onChange={(field) => setBinding({ ...binding, field: field || undefined })} />}
            {binding.mode === "record" && <Field label="Record id" value={binding.recordId ?? ""} placeholder="24-character record id" onChange={(recordId) => setBinding({ ...binding, recordId: recordId || undefined })} />}
            {binding.entityName && binding.mode === "collection" && <>
              <TextAreaField label="Query filters (JSON)" value={filterDraft} placeholder={'[{"field":"status","operator":"eq","value":"active"}]'} onChange={updateFilters} />
              {filterError && <p className="inspector-error" role="alert">{filterError}</p>}
              {!binding.groupBy && <>
                <Field label="Sort by field" value={binding.sortBy ?? ""} placeholder="createdAt" onChange={(sortBy) => setBinding({ ...binding, sortBy: sortBy || undefined })} />
                <SelectField label="Sort order" value={binding.sortOrder ?? "desc"} options={[{ value: "asc", label: "Ascending" }, { value: "desc", label: "Descending" }]} onChange={(sortOrder) => setBinding({ ...binding, sortOrder: sortOrder as "asc" | "desc" })} />
                <Field label="Page size" type="number" min={1} max={100} value={binding.pageSize ?? 25} onChange={(value) => setBinding({ ...binding, pageSize: Math.max(1, Math.min(100, Number(value) || 25)) })} />
                <label className="binding-toggle"><input type="checkbox" checked={binding.includeRelations ?? true} onChange={(event) => setBinding({ ...binding, includeRelations: event.currentTarget.checked })} /><span><strong>Include related records</strong><small>Resolve this entity’s relationships in the query result</small></span></label>
              </>}
            </>}
            {selectedNode.type !== "Chart" && <Field label="Target component property" value={binding.targetProp ?? ""} placeholder="Use the component default" onChange={(targetProp) => setBinding({ ...binding, targetProp: targetProp || undefined })} />}
            {selectedNode.type === "Stat" && binding.mode === "collection" && <p className="inspector-hint">Leave Field path empty to display the live total count of matching backend records.</p>}
            {selectedNode.type === "Form" && <p className="inspector-hint">Each successful submission creates one record in this collection. Give every field a unique name to keep its value in the saved data.</p>}
            <p className="inspector-hint">Text values can reference data with <code>{"{{field.path}}"}</code>. A collection-bound Repeater renders one copy of its children per record.</p>
          </>
        )}
        {componentRegistry[selectedNode.type].supportsDataAction && <>
          <label className="binding-toggle">
            <input type="checkbox" checked={Boolean(action)} disabled={!action && entities.length === 0} onChange={(event) => { const checked = event.currentTarget.checked; const firstEntity = entities[0]; setAction(checked && firstEntity ? { entityName: firstEntity.slug, action: selectedNode.type === "Form" ? "create" : "update" } : undefined); }} />
            <span><strong>{selectedNode.type === "Form" ? "Submit to entity" : "Run an entity action"}</strong><small>{selectedNode.type === "Form" ? "Create, update, or delete a record when submitted" : "Run an action when this button is clicked"}</small></span>
          </label>
          {action && <>
            <SelectField label="Backend entity" value={actionEntity?.slug ?? action.entityName} options={[...(actionEntity ? [] : [{ value: action.entityName, label: `Unavailable entity: ${action.entityName}` }]), ...entities.map((entity) => ({ value: entity.slug, label: entity.name }))]} onChange={(entityName) => setAction({ ...action, entityName })} />
            <SelectField label="Action" value={action.action} options={[{ value: "create", label: "Create record" }, { value: "update", label: "Update record" }, { value: "delete", label: "Delete record" }]} onChange={(nextAction) => setAction({ ...action, action: nextAction as "create" | "update" | "delete" })} />
            {action.action !== "create" && <Field label="Record id" value={action.recordId ?? ""} placeholder="{{recordId}} or a record id" onChange={(recordId) => setAction({ ...action, recordId: recordId || undefined })} />}
            <p className="inspector-hint">A button reads fields from its nearest form. Update and delete can use the current Repeater record id with <code>{"{{recordId}}"}</code>.</p>
          </>}{!entities.length && <p className="inspector-hint">Create a backend entity before adding a data action.</p>}
        </>}
      </div>
    );
  };

  const content = tab === "layout" ? renderLayout()
    : tab === "style" ? renderStyle()
      : tab === "animation" ? renderAnimation()
        : tab === "data" ? renderData()
          : <div className="inspector-theme"><p className="theme-panel-note">One click updates the whole preview.</p><ThemePicker compact selectedTheme={activeTheme} onSelect={onThemeChange} /></div>;

  return (
    <aside className="inspector-panel" aria-label="Component inspector">
      <div className="inspector-titlebar"><div><p className="panel-kicker">INSPECT</p><h2>{selectedNode ? selectedNode.type : "App settings"}</h2></div><span className="inspector-node-state">{selectedNode ? "Selected" : "Global"}</span></div>
      <div className="inspector-tabs" role="tablist" aria-label="Inspector sections">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "is-active" : ""} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="inspector-content" role="tabpanel">
        {content}
      </div>
      {tab === "theme" && <span className="sr-only">Current theme: {activeTheme}</span>}
      <div className="inspector-footer"><span className="inspector-footer-check" aria-hidden="true">✓</span> Changes save automatically</div>
    </aside>
  );
}
