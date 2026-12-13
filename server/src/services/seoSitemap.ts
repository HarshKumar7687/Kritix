function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  return trimmed || "http://localhost";
}

export function buildRobotsTxt(siteUrl: string): string {
  const baseUrl = normalizeBaseUrl(siteUrl);
  return [
    "User-agent: *",
    "Allow: /",
    "Allow: /live/",
    "Disallow: /api/",
    "Disallow: /edit/",
    "Disallow: /backend/",
    "Disallow: /frontend/",
    "Disallow: /open/",
    "",
    `Sitemap: ${baseUrl}/sitemap.xml`,
    "",
  ].join("\n");
}

export interface PublishedSitemapEntry {
  slug: string;
  updatedAt?: Date | string | undefined;
}

export function buildSitemapXml(siteUrl: string, publishedApps: PublishedSitemapEntry[]): string {
  const baseUrl = normalizeBaseUrl(siteUrl);
  const urls = [
    { loc: `${baseUrl}/`, changefreq: "weekly", priority: "1.0" },
    ...publishedApps.map((app) => {
      const updated = app.updatedAt ? new Date(app.updatedAt) : null;
      const lastmod = updated && !Number.isNaN(updated.getTime()) ? updated.toISOString() : undefined;
      return {
        loc: `${baseUrl}/live/${encodeURIComponent(app.slug)}`,
        ...(lastmod ? { lastmod } : {}),
        changefreq: "daily",
        priority: "0.8",
      };
    }),
  ];

  const items = urls.map((entry) => [
    "  <url>",
    `    <loc>${escapeXml(entry.loc)}</loc>`,
    ...(entry.lastmod ? [`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`] : []),
    `    <changefreq>${entry.changefreq}</changefreq>`,
    `    <priority>${entry.priority}</priority>`,
    "  </url>",
  ].join("\n")).join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    items,
    "</urlset>",
    "",
  ].join("\n");
}
