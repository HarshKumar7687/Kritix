import type { AppPage } from "@kritix/shared";

export function LivePageNavigation({ appName, appSlug, pages, activePageId }: {
  appName: string;
  appSlug: string;
  pages: Pick<AppPage, "id" | "name" | "slug">[];
  activePageId: string;
}) {
  if (pages.length < 2) return null;

  return (
    <nav className="live-app-page-nav" aria-label={`${appName} pages`}>
      {pages.map((page) => <a
        key={page.id}
        className={page.id === activePageId ? "is-active" : ""}
        aria-current={page.id === activePageId ? "page" : undefined}
        href={`/live/${encodeURIComponent(appSlug)}${page.slug === "home" ? "" : `/${encodeURIComponent(page.slug)}`}`}
      >{page.name}</a>)}
    </nav>
  );
}
