import { canContainComponent as canContainChild, componentChildRules, componentTypes, normalizeAppAstHierarchy, type AppAst, type ComponentNode, type ComponentType, type JsonObject } from "@kritix/shared";

export const componentGroups: Array<{ label: string; types: ComponentType[] }> = [
  { label: "Structure", types: ["Container", "Section", "Hero", "Navbar", "Footer"] },
  { label: "Layout", types: ["Grid", "Stack", "Box", "Card", "FeatureList", "MetricGrid"] },
  { label: "Content", types: ["Heading", "Text", "Quote", "Stat", "Callout", "Badge", "List", "Logo", "Avatar", "Icon", "Breadcrumbs", "Timeline", "Progress", "Rating", "Announcement", "CodeBlock", "MapCard", "ProductCard", "PricingCard", "Table"] },
  { label: "Actions", types: ["Button", "Link", "SocialLinks"] },
  { label: "Media", types: ["Image", "Carousel", "Video"] },
  { label: "Interactive", types: ["Accordion", "SearchField"] },
  { label: "Forms", types: ["Form", "Input", "Textarea", "Select", "Checkbox", "Toggle", "RadioGroup"] },
  { label: "Charts", types: ["Chart"] },
  { label: "Data", types: ["Repeater"] },
  { label: "Utilities", types: ["Divider", "Spacer"] },
];

export function canContainChildren(type: ComponentType): boolean {
  return componentChildRules[type].length > 0;
}

export function canContainComponent(parentType: ComponentType, childType: ComponentType): boolean {
  return canContainChild(parentType, childType);
}

const defaultProps: Record<ComponentType, JsonObject> = {
  Box: {},
  Section: {},
  Container: {},
  Hero: { design: "aurora", eyebrow: "A better way to build", title: "Make your next idea real.", description: "Bring your best ideas to life with a page that is clear, confident, and unmistakably yours.", actionText: "Explore features", actionHref: "#features" },
  Stack: { direction: "column", gap: 16 },
  Grid: { columns: 2, gap: 16, items: [] },
  Heading: { text: "New heading", level: 2 },
  Text: { text: "Add descriptive text here." },
  Button: { text: "Continue", buttonType: "button", variant: "primary" },
  Link: { text: "Link text", href: "#" },
  Image: { src: "", alt: "" },
  Carousel: { label: "Image carousel", showArrows: true, showDots: true, autoPlay: false, intervalMs: 5_000 },
  Accordion: { title: "More details", defaultOpen: false },
  Card: {},
  Badge: { text: "New badge" },
  Quote: { text: "Add a customer quote here.", attribution: "Customer name", role: "Customer" },
  Stat: { value: "2.4M", label: "Monthly users", caption: "Across all workspaces" },
  Callout: { title: "Good to know", message: "Add a helpful note for your visitors.", variant: "info" },
  Divider: {},
  Spacer: { size: 24 },
  List: { items: ["First item", "Second item"], listType: "unordered" },
  Input: { label: "New field", name: "field", inputType: "text", placeholder: "Enter a value" },
  Textarea: { label: "Message", name: "message", placeholder: "Write a message", rows: 4, required: false },
  Form: { columns: 1, gap: 16, successMessage: "Your response was saved." },
  Chart: { title: "Quarterly progress", chartType: "bar", data: "Jan, 32\nFeb, 48\nMar, 40\nApr, 72\nMay, 58", labelField: "label" },
  Repeater: { emptyText: "No records yet" },
  Navbar: { brand: "Kritix", brandHref: "#", sticky: true, linksText: "Features | #features\nPricing | #pricing\nAbout | #about" },
  Footer: { brand: "Kritix", copyright: "© 2026 Kritix. All rights reserved.", linksText: "Privacy | #privacy\nTerms | #terms" },
  Logo: { text: "Kritix", href: "#" },
  Avatar: { name: "Alex Morgan", src: "", size: 48 },
  Icon: { name: "home" },
  Video: { src: "", poster: "", title: "Product video" },
  SocialLinks: { linksText: "Instagram | https://instagram.com\nLinkedIn | https://linkedin.com\nGitHub | https://github.com" },
  Breadcrumbs: { itemsText: "Home | #\nProducts | #products\nDetails | #" },
  SearchField: { name: "site_search", placeholder: "Search…", buttonText: "Search" },
  Select: { label: "Choose a plan", name: "plan", placeholder: "Select a plan", optionsText: "starter | Starter\npro | Pro" },
  Checkbox: { label: "I agree to the terms", name: "terms", optionValue: "yes", checked: false, required: false },
  Toggle: { label: "Email updates", name: "email_updates", optionValue: "yes", checked: true, required: false },
  RadioGroup: { label: "Choose an option", name: "choice", optionsText: "basic | Basic\npro | Pro" },
  Progress: { label: "Project progress", value: 72, max: 100 },
  Rating: { label: "Customer rating", value: 5, max: 5 },
  Table: { title: "Plan comparison", rowsText: "Plan,Price,Users\nStarter,$9,3\nGrowth,$29,10" },
  Timeline: { title: "Our journey", itemsText: "2022 | Founded | The idea began\n2024 | Expanded | New markets" },
  FeatureList: { title: "Everything you need", itemsText: "Fast setup\nClear analytics\nHelpful support" },
  PricingCard: { title: "Pro", price: "$29", period: "per month", featuresText: "Unlimited projects\nTeam collaboration\nPriority support", buttonText: "Choose Pro", href: "#" },
  ProductCard: { title: "Studio headphones", price: "$149", description: "Rich, balanced audio for every day.", imageUrl: "", buttonText: "View product", href: "#" },
  Announcement: { label: "New", text: "A better way to build has arrived.", href: "#" },
  MetricGrid: { title: "By the numbers", metricsText: "Projects|1.2k|Built this year\nTeams|420|Across the world" },
  CodeBlock: { language: "typescript", code: "const idea = 'build something great';" },
  MapCard: { title: "Visit us", address: "San Francisco, CA", buttonText: "Get directions" },
};

export function createComponentNode(type: ComponentType): ComponentNode {
  const id = crypto.randomUUID();
  const props = { ...defaultProps[type] };
  if (type === "Input" || type === "Textarea") props.name = `${type.toLowerCase()}_${id.replaceAll("-", "").slice(0, 8)}`;
  const node: ComponentNode = {
    id,
    type,
    props,
  };
  if (canContainChildren(type)) node.children = [];
  return node;
}

export function cloneComponentNode(node: ComponentNode): ComponentNode {
  return {
    ...node,
    id: crypto.randomUUID(),
    props: structuredClone(node.props),
    ...(node.children ? { children: node.children.map(cloneComponentNode) } : {}),
  };
}

export function isComponentType(value: unknown): value is ComponentType {
  return typeof value === "string" && (componentTypes as readonly string[]).includes(value);
}

export function updateNode(ast: AppAst, nodeId: string, updater: (node: ComponentNode) => ComponentNode): AppAst {
  const updateChildren = (nodes: ComponentNode[]): ComponentNode[] => {
    let changed = false;
    const result = nodes.map((node) => {
      if (node.id === nodeId) {
        changed = true;
        return updater(node);
      }
      if (!node.children) return node;
      const children = updateChildren(node.children);
      if (children === node.children) return node;
      changed = true;
      return { ...node, children };
    });
    return changed ? result : nodes;
  };
  const root = updateChildren(ast.root);
  return root === ast.root ? ast : { ...ast, root };
}

export function appendChildNode(ast: AppAst, parentNodeId: string, child: ComponentNode): AppAst {
  const parent = findNode(ast, parentNodeId);
  if (!parent || !canContainChild(parent.type, child.type)) return ast;
  return updateNode(ast, parentNodeId, (node) => ({ ...node, children: [...(node.children ?? []), child] }));
}

/** Lift legacy children that violate the hierarchy rules to the canvas root without dropping them. */
export function normalizeComponentHierarchy(ast: AppAst): AppAst {
  return normalizeAppAstHierarchy(ast);
}

export function removeNode(ast: AppAst, nodeId: string): AppAst {
  const removeChildren = (nodes: ComponentNode[]): ComponentNode[] => {
    let changed = false;
    const kept = nodes.filter((node) => {
      if (node.id === nodeId) {
        changed = true;
        return false;
      }
      return true;
    });
    const result = kept.map((node) => {
      if (!node.children) return node;
      const children = removeChildren(node.children);
      if (children === node.children) return node;
      changed = true;
      return { ...node, children };
    });
    return changed ? result : nodes;
  };
  return { ...ast, root: removeChildren(ast.root) };
}

export function findNode(ast: AppAst, nodeId: string | null): ComponentNode | null {
  if (!nodeId) return null;
  const pending = [...ast.root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node) continue;
    if (node.id === nodeId) return node;
    if (node.children) pending.push(...node.children);
  }
  return null;
}

