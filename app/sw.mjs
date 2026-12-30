/**
 * The service worker, written after the build from the list of files the build produced. The whole app
 * is copied at install, all or nothing, and always opened from that copy: the network is never waited
 * for, so no connection and a bad one feel the same. A new version is downloaded beside the old one
 * and takes over when the app is next opened (or on Oggi, where nothing is being typed).
 * Only the app's own files are here: her data is in IndexedDB (src/lib/store.ts).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const offline = () => {
  let base = "/";
  return {
    name: "baubau-offline",
    hooks: {
      "astro:config:done": ({ config }) => { base = config.base.replace(/\/?$/, "/"); },
      "astro:build:done": ({ dir }) => {
        const root = fileURLToPath(dir);
        const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== "sw.js" && f.name !== ".DS_Store")
          .map((f) => join(f.parentPath, f.name)).sort();
        const hash = createHash("sha256");
        for (const f of files) hash.update(relative(root, f)).update(readFileSync(f));
        const urls = files.map((f) => base + relative(root, f).split(sep).join("/").replace(/(^|\/)index\.html$/, "$1"));
        writeFileSync(join(root, "sw.js"), source({ base, cache: `annina-app-${hash.digest("hex").slice(0, 12)}`, urls }));
      },
    },
  };
};

const source = (cfg) => `const CFG = ${JSON.stringify(cfg)};
self.addEventListener("install", (e) => e.waitUntil(caches.open(CFG.cache).then((c) => c.addAll(CFG.urls.map((u) => new Request(u, { cache: "reload" }))))));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("annina-app-") && k !== CFG.cache) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("message", (e) => { if (e.data === "take-over") self.skipWaiting(); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(CFG.base)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CFG.cache);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(e.request); }
    catch (err) { if (e.request.mode === "navigate") return (await cache.match(CFG.base)) ?? Response.error(); throw err; }
  })());
});
`;
