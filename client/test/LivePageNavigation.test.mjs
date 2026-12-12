import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LivePageNavigation } from "../src/LivePageNavigation.tsx";
import { PreviewPageNavigation } from "../src/studio/PreviewPageNavigation.tsx";

const appPages = [
  { id: "home", name: "Home", slug: "home" },
  { id: "design", name: "design", slug: "design" },
  { id: "restricted", name: "Restricted", slug: "restricted" },
];

test("renders page names and links for every accessible page in a multi-page app", () => {
  const markup = renderToStaticMarkup(createElement(LivePageNavigation, {
    appName: "Example",
    appSlug: "example",
    pages: appPages.slice(0, 2),
    activePageId: "home",
  }));

  assert.match(markup, /aria-label="Example pages"/);
  assert.match(markup, /href="\/live\/example">Home<\/a>/);
  assert.match(markup, /href="\/live\/example\/design">design<\/a>/);
  assert.match(markup, /aria-current="page"/);
  assert.doesNotMatch(markup, /Restricted/);
});

test("does not render navigation when role filtering leaves only one accessible page", () => {
  const markup = renderToStaticMarkup(createElement(LivePageNavigation, {
    appName: "Example",
    appSlug: "example",
    pages: appPages.slice(0, 1),
    activePageId: "home",
  }));

  assert.equal(markup, "");
});

test("PreviewPageNavigation renders inline page links without a hamburger menu", () => {
  const markup = renderToStaticMarkup(createElement(PreviewPageNavigation, {
    appId: "6b1d32ed0d5bd50fe136b2c6",
    appName: "AnimeVault",
    pages: appPages.slice(0, 2),
    activePageId: "home",
  }));

  assert.match(markup, /class="project-page-nav"/);
  assert.match(markup, /href="\/open\/6b1d32ed0d5bd50fe136b2c6">Home<\/a>/);
  assert.match(markup, /href="\/open\/6b1d32ed0d5bd50fe136b2c6\/design">design<\/a>/);
  assert.doesNotMatch(markup, /hamburger|app-page-menu-toggle/);
});
