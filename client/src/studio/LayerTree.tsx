import { useState } from "react";
import type { ComponentNode } from "@kritix/shared";

function LayerItem({
  node,
  depth,
  selectedNodeId,
  onSelect,
  onRemove,
}: {
  node: ComponentNode;
  depth: number;
  selectedNodeId: string | null;
  onSelect: (nodeId: string) => void;
  onRemove: (nodeId: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = Boolean(node.children?.length);
  const selected = selectedNodeId === node.id;
  const props = node.props ?? {};
  const label = typeof props.text === "string"
    ? props.text
    : typeof props.title === "string"
      ? props.title
      : typeof props.label === "string"
        ? props.label
        : node.type;
  const compactLabel = label.length > 22 ? `${label.slice(0, 20)}…` : label;

  return (
    <li className={`layer-item${selected ? " is-selected" : ""}`} role="treeitem" aria-selected={selected} aria-expanded={hasChildren ? expanded : undefined}>
      <div className="layer-row" style={{ paddingLeft: `${10 + depth * 14}px` }}>
        <button
          className="layer-expand"
          type="button"
          aria-label={`${expanded ? "Collapse" : "Expand"} ${node.type} children`}
          disabled={!hasChildren}
          onClick={() => setExpanded((current) => !current)}
        >
          {hasChildren
            ? <svg className="layer-expand-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={expanded ? "m6 9 6 6 6-6" : "m9 6 6 6-6 6"} /></svg>
            : <span className="layer-expand-placeholder" aria-hidden="true">·</span>}
        </button>
        <button className="layer-select" type="button" onClick={() => onSelect(node.id)} title={`${node.type}: ${label}`}>
          <span className="layer-type">{node.type}</span>
          {label !== node.type && <span className="layer-label">{compactLabel}</span>}
        </button>
        <button className="layer-remove" type="button" aria-label={`Remove ${node.type}`} title="Remove component" onClick={() => onRemove(node.id)}>×</button>
      </div>
      {hasChildren && expanded && (
        <ul role="group">
          {node.children?.map((child) => (
            <LayerItem key={child.id} node={child} depth={depth + 1} selectedNodeId={selectedNodeId} onSelect={onSelect} onRemove={onRemove} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function LayerTree({
  nodes,
  selectedNodeId,
  onSelect,
  onRemove,
}: {
  nodes: ComponentNode[];
  selectedNodeId: string | null;
  onSelect: (nodeId: string) => void;
  onRemove: (nodeId: string) => void;
}) {
  return (
    <section className="layers-section" aria-labelledby="layers-heading">
      <div className="panel-heading layers-heading">
        <div>
          <p className="panel-kicker">STRUCTURE</p>
          <h2 id="layers-heading">Layers</h2>
        </div>
        <span className="panel-count">{nodes.length}</span>
      </div>
      {nodes.length === 0
        ? <p className="layers-empty">Your canvas is clear. Add a component to start.</p>
        : <ul className="layer-tree" role="tree" aria-label="App layers">{nodes.map((node) => <LayerItem key={node.id} node={node} depth={0} selectedNodeId={selectedNodeId} onSelect={onSelect} onRemove={onRemove} />)}</ul>}
    </section>
  );
}
