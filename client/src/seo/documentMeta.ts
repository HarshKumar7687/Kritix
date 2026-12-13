export interface DocumentSeoOptions {
  title: string;
  description: string;
  keywords?: string;
  robots?: string;
  canonicalPath?: string;
  ogType?: "website" | "article";
}

export const DEFAULT_SEO_TITLE = "Kritix Studio — Visual No-Code & AI Full-Stack Web App Builder";
export const DEFAULT_SEO_DESCRIPTION =
  "Build full-stack web apps visually with Kritix Studio: AI blueprint & app generation, drag-and-drop UI builder, custom databases, role-based access, workflows, and Value Help.";
export const DEFAULT_SEO_KEYWORDS =
  "Kritix Studio, no-code app builder, visual web app builder, AI app generator, full-stack builder, blueprint generator, custom database, role-based access control, workflow automation, Value Help, SaaS builder";

function upsertMeta(selector: string, attributeName: "name" | "property", attributeValue: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attributeName, attributeValue);
    document.head.appendChild(element);
  }
  element.content = content;
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }
  link.href = href;
}

/** Formats consistent page titles and canonical URLs for browser tabs, crawlers, and link previews. */
export function buildSeoPayload(options: DocumentSeoOptions, origin = ""): {
  title: string;
  description: string;
  keywords: string;
  robots: string;
  canonicalUrl: string;
  ogType: "website" | "article";
} {
  const title = options.title.trim() || DEFAULT_SEO_TITLE;
  const description = options.description.trim() || DEFAULT_SEO_DESCRIPTION;
  const keywords = options.keywords?.trim() || DEFAULT_SEO_KEYWORDS;
  const robots = options.robots?.trim() || "index, follow";
  const path = options.canonicalPath ? (options.canonicalPath.startsWith("/") ? options.canonicalPath : `/${options.canonicalPath}`) : "/";
  const canonicalUrl = origin ? `${origin.replace(/\/$/, "")}${path}` : path;
  return {
    title,
    description,
    keywords,
    robots,
    canonicalUrl,
    ogType: options.ogType ?? "website",
  };
}

/** Updates document head metadata dynamically when navigating between Studio, Auth, and Live Apps. */
export function applyDocumentSeo(options: DocumentSeoOptions): void {
  if (typeof document === "undefined") return;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const seo = buildSeoPayload(options, origin);

  document.title = seo.title;
  upsertMeta('meta[name="description"]', "name", "description", seo.description);
  upsertMeta('meta[name="keywords"]', "name", "keywords", seo.keywords);
  upsertMeta('meta[name="robots"]', "name", "robots", seo.robots);
  upsertMeta('meta[property="og:type"]', "property", "og:type", seo.ogType);
  upsertMeta('meta[property="og:title"]', "property", "og:title", seo.title);
  upsertMeta('meta[property="og:description"]', "property", "og:description", seo.description);
  upsertMeta('meta[property="og:url"]', "property", "og:url", seo.canonicalUrl);
  upsertMeta('meta[name="twitter:title"]', "name", "twitter:title", seo.title);
  upsertMeta('meta[name="twitter:description"]', "name", "twitter:description", seo.description);
  upsertCanonical(seo.canonicalUrl);
}
