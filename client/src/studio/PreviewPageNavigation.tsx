import type { AppPage } from "@kritix/shared";

export function PreviewPageNavigation({
  appId,
  appName,
  pages,
  activePageId,
}: {
  appId: string;
  appName: string;
  pages: Pick<AppPage, "id" | "name" | "slug">[];
  activePageId: string;
}) {
  if (pages.length < 2) return null;

  return (
    <nav className="project-page-nav" aria-label={`${appName} pages`}>
      {pages.map((page) => (
        <a
          key={page.id}
          className={page.id === activePageId ? "is-active" : ""}
          aria-current={page.id === activePageId ? "page" : undefined}
          href={`/open/${encodeURIComponent(appId)}${page.slug === "home" ? "" : `/${encodeURIComponent(page.slug)}`}`}
        >
          {page.name}
        </a>
      ))}
    </nav>
  );
}
