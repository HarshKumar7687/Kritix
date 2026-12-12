import assert from "node:assert/strict";
import test from "node:test";
import { setRuntimePageCachePolicy } from "./runtimePageCache.js";

test("prevents cached published page snapshots from surviving an update", () => {
  const headers = new Map<string, string>();
  setRuntimePageCachePolicy({
    setHeader(name, value) {
      headers.set(name, String(value));
    },
  });

  assert.equal(headers.get("Cache-Control"), "no-store");
});
