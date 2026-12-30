import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFiles, wholeAppWorkerSource } from "../src/pwa/offline.ts";

test("offline: every built file is listed at its address, and any change is a new version", () => {
  const dir = mkdtempSync(join(tmpdir(), "off-"));
  try {
    mkdirSync(join(dir, "cani")); writeFileSync(join(dir, "index.html"), "a"); writeFileSync(join(dir, "cani", "index.html"), "b"); writeFileSync(join(dir, "x.js"), "c"); writeFileSync(join(dir, "sw.js"), "old"); writeFileSync(join(dir, ".DS_Store"), "");
    const one = buildFiles(dir, "/app/");
    assert.deepEqual(one.urls, ["/app/cani/", "/app/", "/app/x.js"]);
    writeFileSync(join(dir, "sw.js"), "new"); assert.equal(buildFiles(dir, "/app/").hash, one.hash);
    writeFileSync(join(dir, "x.js"), "d"); assert.notEqual(buildFiles(dir, "/app/").hash, one.hash);
  } finally { rmSync(dir, { recursive: true }); }
});

function worker({ online = true } = {}) {
  const on = {}, deleted = [], asked = [], state = { skipped: 0 };
  const stored = { "/app/": "home", "/app/cani/": "cani" };
  const cache = { addAll: async (l) => { asked.push(...l.map((r) => r.url)); }, match: async (r) => stored[new URL(typeof r === "string" ? r : r.url, "https://x.test").pathname] };
  vm.runInNewContext(wholeAppWorkerSource({ base: "/app/", prefix: "a-", cache: "a-2", urls: ["/app/", "/app/cani/"] }), {
    URL, location: { origin: "https://x.test" }, Response: { error: () => "error" }, Request: class { constructor(url, o) { this.url = url; this.cache = o.cache; } },
    self: { addEventListener: (t, h) => { on[t] = h; }, skipWaiting: () => { state.skipped++; }, clients: { claim: async () => {} } },
    caches: { open: async () => cache, keys: async () => ["a-1", "a-2", "other-1"], delete: async (k) => deleted.push(k) },
    fetch: async () => { if (!online) throw new Error("offline"); return "net"; },
  });
  const get = async (url, { method = "GET", mode = "navigate" } = {}) => { let a; on.fetch({ request: { url, method, mode }, respondWith: (p) => { a = p; } }); return a === undefined ? "untouched" : a; };
  return { on, deleted, asked, state, get };
}

test("offline: installs every file, waits for take-over, deletes only its own old copies", async () => {
  const w = worker(); let p;
  w.on.install({ waitUntil: (x) => { p = x; } }); await p; assert.deepEqual(w.asked, ["/app/", "/app/cani/"]); assert.equal(w.state.skipped, 0);
  w.on.message({ data: "take-over" }); assert.equal(w.state.skipped, 1);
  w.on.activate({ waitUntil: (x) => { p = x; } }); await p; assert.deepEqual(w.deleted, ["a-1"]);
});
test("offline: its own pages come from the copy, the rest is left alone, an unknown page is the start page", async () => {
  const w = worker({ online: false });
  assert.equal(await w.get("https://x.test/app/cani/?id=1"), "cani");
  assert.equal(await w.get("https://x.test/app/nope/"), "home");
  await assert.rejects(w.get("https://x.test/app/nope.js", { mode: "cors" }));
  for (const [u, o] of [["https://db.test/app/x"], ["https://x.test/other/"], ["https://x.test/app/", { method: "POST" }]]) assert.equal(await w.get(u, o), "untouched");
});
