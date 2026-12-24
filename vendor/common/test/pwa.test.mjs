import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { webManifest, serviceWorkerSource } from "../src/pwa/index.ts";

const icons = [
  { src: "/app/i-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/app/i-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/app/m-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];
const base = { name: "N", shortName: "n", description: "d", startUrl: "/app/", themeColor: "#000", backgroundColor: "#fff", icons };

test("manifest: installable defaults, scope and id follow the start url", () => {
  const m = webManifest(base);
  assert.equal(m.start_url, "/app/");
  assert.equal(m.scope, "/app/");
  assert.equal(m.id, "/app/");
  assert.equal(m.display, "standalone");
  assert.equal(m.lang, "it");
  assert.equal(m.icons.length, 3);
});

test("manifest refuses what would make the app silently uninstallable", () => {
  assert.throws(() => webManifest({ ...base, scope: "/other/" }), /outside scope/);
  assert.throws(() => webManifest({ ...base, icons: icons.filter((i) => i.sizes !== "192x192") }), /192x192/);
  assert.throws(() => webManifest({ ...base, icons: icons.filter((i) => i.sizes !== "512x512" || i.purpose === "maskable") }), /512x512/);
  assert.throws(() => webManifest({ ...base, icons: icons.filter((i) => i.purpose !== "maskable") }), /maskable/);
});

/** Runs the generated worker against a fake browser and reports what it did for each request. */
function harness({ network = () => ({ status: 200, type: "basic", clone() { return this; }, body: "net" }), online = true, timer = () => {} } = {}) {
  const stored = new Map();
  const handlers = {};
  const fetched = [];
  const responses = [];
  const self = {
    location: { origin: "https://x.test" },
    addEventListener: (t, h) => (handlers[t] = h),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const caches = {
    open: async () => ({
      put: async (r, res) => stored.set(typeof r === "string" ? r : r.url, res),
      add: async (u) => stored.set(new URL(u, "https://x.test").href, { status: 200, type: "basic", body: "pre", clone() { return this; } }),
    }),
    match: async (r, opts) => {
      const url = typeof r === "string" ? new URL(r, "https://x.test").href : r.url;
      if (stored.has(url)) return stored.get(url);
      if (opts?.ignoreSearch) { const bare = url.split("?")[0]; for (const [k, v] of stored) if (k.split("?")[0] === bare) return v; }
      return undefined;
    },
    keys: async () => ["app-v0", "other-v1"],
    delete: async (k) => stored.set(`deleted:${k}`, true),
  };
  const ctx = vm.createContext({
    self, caches, URL, Response: { error: () => ({ error: true }) },
    fetch: async (r) => { fetched.push(r.url); if (!online) throw new Error("offline"); return network(r); },
    Promise, JSON,
    setTimeout: timer, // never fires unless a test says so
  });
  return { ctx, stored, handlers, fetched, responses, self };
}

const SW = (extra = {}) => serviceWorkerSource({ cachePrefix: "app", version: "v1", scope: "/app/", precache: ["/app/"], bypass: ["/__mock/", "/rest/v1/"], ...extra });

async function fire(h, url, { method = "GET", mode = "cors" } = {}) {
  let answered; let pending = [];
  const event = { request: { url: url.startsWith("http") ? url : `https://x.test${url}`, method, mode }, respondWith: (p) => (answered = p), waitUntil: (p) => pending.push(p) };
  h.handlers.fetch(event);
  const res = answered ? await answered : undefined;
  await Promise.all(pending);
  return { answered: answered !== undefined, res };
}

test("worker source is valid JavaScript", () => {
  new vm.Script(SW());
});

test("worker: never touches writes, other origins, the data API, or anything outside its scope", async () => {
  const h = harness();
  vm.runInContext(SW(), h.ctx);
  for (const [url, opts] of [
    ["/app/__mock/rpc/getDog", {}], // data (bypass)
    ["/app/rest/v1/dogs", {}],
    ["/app/x", { method: "POST" }],
    ["https://api.other.test/app/rest/data", {}], // another origin with a path inside our scope
    ["https://api.other.test/app/", { mode: "navigate" }],
    ["/public-site/", { mode: "navigate" }], // outside scope
    ["/app/__mock/rpc/listInbox", { mode: "navigate" }],
  ]) {
    const { answered } = await fire(h, url, opts);
    assert.equal(answered, false, `${url} ${JSON.stringify(opts)} must be left to the browser`);
  }
  assert.equal(h.fetched.length, 0);
  assert.equal([...h.stored.keys()].filter((k) => k.includes("__mock") || k.includes("rest/v1")).length, 0, "nothing private stored");
});

test("worker: a page is fetched from the network first and its last copy is served offline (query ignored)", async () => {
  const h = harness();
  vm.runInContext(SW(), h.ctx);
  const online = await fire(h, "/app/cani/scheda/?id=1", { mode: "navigate" });
  assert.equal(online.res.body, "net");
  assert.ok(h.stored.has("https://x.test/app/cani/scheda/?id=1"));
  const off = harness({ online: false });
  vm.runInContext(SW(), off.ctx);
  off.stored.set("https://x.test/app/cani/scheda/", { body: "old" });
  assert.equal((await fire(off, "/app/cani/scheda/?id=2", { mode: "navigate" })).res.body, "old");
  assert.equal((await fire(off, "/app/mai-vista/", { mode: "navigate" })).res.error, true, "unknown page + empty cache = a plain network error");
});

test("worker: offline falls back to the precached start page for a page never visited", async () => {
  const h = harness({ online: false });
  vm.runInContext(SW(), h.ctx);
  await h.handlers.install({ waitUntil: (p) => p });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await fire(h, "/app/orari/", { mode: "navigate" })).res.body, "pre");
});

test("worker: only successful same-origin responses are stored", async () => {
  const h = harness({ network: () => ({ status: 500, type: "basic", clone() { return this; }, body: "boom" }) });
  vm.runInContext(SW(), h.ctx);
  await fire(h, "/app/orari/", { mode: "navigate" });
  assert.equal(h.stored.size, 0, "a 500 page must not become the offline page");
});

test("worker: hashed assets are cache-first (second request never reaches the network)", async () => {
  const h = harness();
  vm.runInContext(SW(), h.ctx);
  await fire(h, "/app/_astro/a.123.js");
  await fire(h, "/app/_astro/a.123.js");
  assert.equal(h.fetched.filter((u) => u.includes("a.123")).length, 1);
});

test("worker: activate deletes only its own old caches", async () => {
  const h = harness();
  vm.runInContext(SW(), h.ctx);
  let done; await h.handlers.activate({ waitUntil: (p) => (done = p) });
  await done;
  assert.ok(h.stored.has("deleted:app-v0"));
  assert.ok(!h.stored.has("deleted:other-v1"));
});

test("worker: assetPaths outside the scope are cache-first; other outside paths stay untouched", async () => {
  const h = harness();
  vm.runInContext(SW({ assetPaths: ["/_astro/"] }), h.ctx);
  await fire(h, "/_astro/b.456.css");
  const again = await fire(h, "/_astro/b.456.css");
  assert.equal(again.answered, true);
  assert.equal(h.fetched.filter((u) => u.includes("b.456")).length, 1);
  assert.equal((await fire(h, "/altro/pagina/", { mode: "navigate" })).answered, false);
  assert.equal((await fire(h, "/_astro/../rest/v1/x")).answered, false, "a bypassed path is never served");
});

test("worker: precacheAssets stores what the precached pages link, in scope or in assetPaths only", async () => {
  const h = harness();
  const html = '<link href="/_astro/s.1.css" rel="stylesheet"><img src="/_astro/i.2.avif" srcset="/_astro/i.2.avif 1x, /_astro/i.3.avif 2x"><a href="/elsewhere/">x</a><img src="https://cdn.test/_astro/z.png"><link rel="manifest" href="/app/manifest.webmanifest">';
  h.ctx.caches.open = (open => async () => {
    const c = await open();
    return { ...c, match: async (u) => (u === "/app/" ? { clone: () => ({ text: async () => html }) } : undefined) };
  })(h.ctx.caches.open);
  vm.runInContext(SW({ assetPaths: ["/_astro/"], precacheAssets: true }), h.ctx);
  let done; await h.handlers.install({ waitUntil: (p) => (done = p) });
  await done;
  const keys = [...h.stored.keys()];
  for (const want of ["/_astro/s.1.css", "/_astro/i.2.avif", "/_astro/i.3.avif", "/app/manifest.webmanifest"]) {
    assert.ok(keys.includes(`https://x.test${want}`), `${want} precached`);
  }
  assert.ok(!keys.some((k) => k.includes("elsewhere") || k.includes("cdn.test")), "nothing outside scope/assets, nothing cross-origin");
});

test("worker: on a signal too weak to answer, a stored page is shown after the timeout", async () => {
  let release;
  const slow = new Promise((r) => (release = r));
  const h = harness({ network: () => slow, timer: (done) => done() });
  vm.runInContext(SW(), h.ctx);
  h.stored.set("https://x.test/app/", { body: "old" });
  let answered; const pending = [];
  h.handlers.fetch({ request: { url: "https://x.test/app/", method: "GET", mode: "navigate" }, respondWith: (p) => (answered = p), waitUntil: (p) => pending.push(p) });
  assert.equal((await answered).body, "old", "no waiting for the network");
  release({ status: 200, type: "basic", body: "new", clone() { return this; } });
  await Promise.all(pending);
  assert.equal(h.stored.get("https://x.test/app/").body, "new", "the late page is still stored for next time");
});

test("worker: a slow page with no stored copy waits for the network", async () => {
  const h = harness({ timer: (done) => done(), network: () => new Promise((r) => setImmediate(() => r({ status: 200, type: "basic", body: "late", clone() { return this; } }))) });
  vm.runInContext(SW(), h.ctx);
  assert.equal((await fire(h, "/app/", { mode: "navigate" })).res.body, "late");
});

test("worker: precacheAssets also stores what scripts import and stylesheets load", async () => {
  const h = harness();
  const files = {
    "/app/": '<script type="module" src="/_astro/page.1.js"></script><link href="/_astro/s.1.css" rel="stylesheet">',
    "/_astro/page.1.js": 'import{a as t}from"./shared.2.js";import("./lazy.3.js");const s="/elsewhere.js";',
    "/_astro/shared.2.js": 'import"./deep.4.js";',
    "/_astro/s.1.css": '@font-face{src:url(/_astro/font.5.woff2)}.a{background:url("./bg.6.svg")}.b{background:url(data:image/png;base64,AA)}',
  };
  h.ctx.caches.open = (open => async () => {
    const c = await open();
    return { ...c, match: async (u) => (files[u] ? { clone: () => ({ text: async () => files[u] }) } : undefined) };
  })(h.ctx.caches.open);
  vm.runInContext(SW({ assetPaths: ["/_astro/"], precacheAssets: true }), h.ctx);
  let done; await h.handlers.install({ waitUntil: (p) => (done = p) });
  await done;
  const keys = [...h.stored.keys()].map((k) => k.replace("https://x.test", "")).sort();
  assert.deepEqual(keys, ["/_astro/bg.6.svg", "/_astro/deep.4.js", "/_astro/font.5.woff2", "/_astro/lazy.3.js", "/_astro/page.1.js", "/_astro/s.1.css", "/_astro/shared.2.js", "/app/"]);
});
