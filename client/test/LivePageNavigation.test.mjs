import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LivePageNavigation } from "../src/LivePageNavigation.tsx";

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
