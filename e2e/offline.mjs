// The network goes away for good after the first visit (the server is killed too): everything still works and lasts.
import { appTest } from "./lib/app.mjs";
await appTest(4430, async ({ B, check, page, browser, server, go, at, see, set, press, client, code, text }) => {
  await go("/"); await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await page.reload();
  const m = await (await fetch(`${B}/app/manifest.webmanifest`)).json();
  check("installable: standalone, any orientation, owns /app/", m.display === "standalone" && m.orientation === "any" && m.scope === "/app/");
  server.kill(); await page.setOfflineMode(true);
  for (const p of ["/cani/", "/cani/nuovo/", "/cani/scheda/", "/appuntamenti/nuovo/", "/tempi/", "/impostazioni/", "/cliente/", "/"]) {
    const res = await go(p); const styled = await page.evaluate(() => getComputedStyle(document.querySelector(".app-header")).position === "sticky" && [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    if (!res?.ok() || !styled) check(`offline: ${p} opens whole`, false);
  }
  check("offline: every page opens whole, never visited before", true);
  await go("/cliente/"); await see("Prima volta"); await set("#new-pin", "1111"); await press("Salva e continua"); await client("Birillo"); await code("1111");
  await at("/cani/scheda/"); await see("Ada Prova");
  await page.evaluate(() => { URL.createObjectURL = (f) => { window.made = f.type; return "#"; }; });
  await press("PDF"); await page.waitForFunction(() => window.made === "application/pdf"); check("offline: the PDF is made too", true);
  await press("Fissa appuntamento"); await at("/appuntamenti/nuovo/"); await page.waitForFunction(() => document.querySelector("#n-dog")?.value?.includes("Birillo"));
  await press("Aggiungi all'agenda"); await at("/"); await see("Birillo"); check("offline: form, record and appointment are saved", true);
  await go("/pagina-che-non-esiste/"); check("offline: an unknown page falls back to Oggi", (await page.title()).startsWith("Oggi"));
  const again = await browser.newPage(); await again.setOfflineMode(true); await again.goto(`${B}/app/cani/`); await again.waitForFunction(() => document.body.innerText.includes("Birillo"));
  check("another window finds the same data", true);
  const n = await page.evaluate(async () => { const { databases } = indexedDB; const db = await new Promise((r) => { const q = indexedDB.open("baubau-barber"); q.onsuccess = () => r(q.result); });
    return new Promise((r) => { const q = db.transaction("kv").objectStore("kv").getAllKeys(); q.onsuccess = () => r(q.result); }); });
  check("today's earlier copy is kept", n.some((k) => k.startsWith("day-")), n.join());
  const urls = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
  check("the worker holds only the app's own files", urls.length > 10 && urls.every((u) => u.startsWith(`${B}/app/`)), `${urls.length} files`);
});
