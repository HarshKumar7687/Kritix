import assert from "node:assert/strict";
import test from "node:test";
import { buildSeoPayload, DEFAULT_SEO_DESCRIPTION, DEFAULT_SEO_TITLE } from "../src/seo/documentMeta.ts";

test("buildSeoPayload applies defaults and canonicalizes relative paths", () => {
  const payload = buildSeoPayload({ title: "", description: "", canonicalPath: "live/animevault" }, "https://kritix.app/");

  assert.equal(payload.title, DEFAULT_SEO_TITLE);
  assert.equal(payload.description, DEFAULT_SEO_DESCRIPTION);
  assert.equal(payload.canonicalUrl, "https://kritix.app/live/animevault");
  assert.equal(payload.robots, "index, follow");
  assert.equal(payload.ogType, "website");
});

test("buildSeoPayload supports private noindex studio metadata", () => {
  const payload = buildSeoPayload({
    title: "Backend Studio — AnimeVault | Kritix Studio",
    description: "Manage entities and Value Help.",
    robots: "noindex, nofollow",
    canonicalPath: "/backend/123",
  }, "https://kritix.app");

  assert.equal(payload.title, "Backend Studio — AnimeVault | Kritix Studio");
  assert.equal(payload.robots, "noindex, nofollow");
  assert.equal(payload.canonicalUrl, "https://kritix.app/backend/123");
});
