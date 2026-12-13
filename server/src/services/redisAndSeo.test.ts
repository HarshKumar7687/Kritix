import assert from "node:assert/strict";
import test from "node:test";
import { OptionalRedisRateLimitStore } from "./redisRateLimitStore.js";
import { getRedisHealth, runtimeAppCacheKey } from "./redisClient.js";
import { buildRobotsTxt, buildSitemapXml } from "./seoSitemap.js";

test("OptionalRedisRateLimitStore falls back to in-memory counting when Redis is not connected", async () => {
  const store = new OptionalRedisRateLimitStore("unit-test");
  store.init({ windowMs: 60_000 } as never);

  const first = await store.increment("client-1");
  assert.equal(first.totalHits, 1);
  const second = await store.increment("client-1");
  assert.equal(second.totalHits, 2);

  await store.decrement("client-1");
  const third = await store.increment("client-1");
  assert.equal(third.totalHits, 2);

  await store.resetKey("client-1");
  const reset = await store.increment("client-1");
  assert.equal(reset.totalHits, 1);
  await store.shutdown();
});

test("runtimeAppCacheKey normalizes slugs and reports redis health cleanly", () => {
  assert.equal(runtimeAppCacheKey("AnimeVault-3DFA"), "kritix:runtime:app:animevault-3dfa");
  assert.ok(["disabled", "connected", "disconnected"].includes(getRedisHealth()));
});

test("buildRobotsTxt and buildSitemapXml include public studio and published /live routes", () => {
  const robots = buildRobotsTxt("https://kritix.example.com/");
  assert.match(robots, /Allow: \//);
  assert.match(robots, /Allow: \/live\//);
  assert.match(robots, /Disallow: \/api\//);
  assert.match(robots, /Sitemap: https:\/\/kritix\.example\.com\/sitemap\.xml/);

  const xml = buildSitemapXml("https://kritix.example.com", [
    { slug: "animevault-3dfa", updatedAt: "2026-12-13T09:00:00.000Z" },
  ]);
  assert.match(xml, /<loc>https:\/\/kritix\.example\.com\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/kritix\.example\.com\/live\/animevault-3dfa<\/loc>/);
  assert.match(xml, /<lastmod>2026-12-13T09:00:00\.000Z<\/lastmod>/);
});
