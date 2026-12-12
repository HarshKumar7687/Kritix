import { useEffect, useId, useState } from "react";
import type { AppPage } from "@kritix/shared";

export function PageNavigationSidebar({ pages, activePageId, appName, hrefForPage }: {
  pages: Pick<AppPage, "id" | "name" | "slug">[];
  activePageId: string;
  appName: string;
  hrefForPage: (page: Pick<AppPage, "id" | "name" | "slug">) => string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (pages.length < 2) return null;
  return <>
    <button type="button" className="app-page-menu-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((current) => !current)}>
      <span className="app-page-hamburger" aria-hidden="true"><i /><i /><i /></span><span>Pages</span>
    </button>
    {open && <div className="app-page-sidebar-layer">
      <button className="app-page-sidebar-backdrop" type="button" aria-label="Close page navigation" onClick={() => setOpen(false)} />
      <aside id={panelId} className="app-page-sidebar" aria-label={`${appName} pages`}>
        <header><div><small>APP PAGES</small><strong>{appName}</strong></div><button type="button" aria-label="Close page navigation" onClick={() => setOpen(false)}>×</button></header>
        <nav>{pages.map((page) => <a key={page.id} className={page.id === activePageId ? "is-active" : ""} aria-current={page.id === activePageId ? "page" : undefined} href={hrefForPage(page)} onClick={() => setOpen(false)}><span aria-hidden="true">◫</span>{page.name}{page.id === activePageId && <i aria-hidden="true">●</i>}</a>)}</nav>
      </aside>
    </div>}
  </>;
}
