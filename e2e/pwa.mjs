// The app as an installable, offline-tolerant PWA: a valid manifest with real icons, a service worker
// that controls ONLY /app/, a last-seen copy of pages when the phone has no signal, and — the point of
// the "never cache" list — none of her data ever stored by the worker. Also the unread badge.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4590, B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes(`localhost:${PORT}`); i++) await new Promise((r) => setTimeout(r, 300));

const out = [];
const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 900 });
page.on("pageerror", (e) => errors.push(String(e)));
// While the test has switched the network off, the app logs the failed data calls (that is its job).
let offlineNow = false;
page.on("console", (m) => {
  if (m.type() !== "error" || m.text().includes("Failed to load resource")) return;
  if (offlineNow && /Failed to fetch/.test(m.text())) return;
  errors.push(m.text());
});
const body = () => page.evaluate(() => document.body.innerText);

try {
  /* the manifest and its icons */
  await page.goto(`${B}/app/`);
  await page.waitForFunction(() => document.body.innerText.includes("Nessuna richiesta in attesa"), { timeout: 8000 });
  const head = await page.evaluate(() => ({
    manifest: document.querySelector("link[rel=manifest]")?.getAttribute("href"),
    themes: [...document.querySelectorAll("meta[name=theme-color]")].map((m) => m.content),
    viewport: document.querySelector("meta[name=viewport]")?.content,
    apple: document.querySelector("link[rel=apple-touch-icon]")?.getAttribute("href"),
    robots: document.querySelector("meta[name=robots]")?.content,
  }));
  check("the page links the manifest and keeps noindex", head.manifest === "/app/manifest.webmanifest" && /noindex/.test(head.robots), JSON.stringify(head));
  check("one theme colour, light by default, and the full-screen viewport", head.themes.join() === "#f4fcfd" && /viewport-fit=cover/.test(head.viewport), head.themes.join());
  const dark = await page.evaluate(async () => { document.querySelector("[data-theme-toggle]").click(); await new Promise((r) => setTimeout(r, 50)); return [document.documentElement.dataset.theme, document.querySelector("meta[name=theme-color]").content, localStorage.getItem("baubau-theme")].join(); });
  check("the toggle turns the page and the status bar dark, and is remembered", dark === "dark,#001f2d,dark", dark);
  await page.evaluate(() => document.querySelector("[data-theme-toggle]").click());
  const res = await fetch(`${B}${head.manifest}`);
  const m = await res.json();
  check("manifest: standalone app that owns /app/", /manifest/.test(res.headers.get("content-type")) && m.start_url === "/app/" && m.scope === "/app/" && m.display === "standalone" && m.id === "/app/", JSON.stringify({ s: m.start_url, sc: m.scope, d: m.display }));
  check("manifest: names, language, colours", m.name.includes("Annina") && m.short_name === "BauBau" && m.lang === "it" && /^#/.test(m.theme_color) && /^#/.test(m.background_color));
  check("manifest: shortcuts point inside the app", m.shortcuts.length >= 2 && m.shortcuts.every((s) => s.url.startsWith("/app/")));
  const sizes = [];
  let iconsOk = true;
  for (const icon of m.icons) {
    const r = await fetch(`${B}${icon.src}`);
    const dim = await page.evaluate(async (u) => { const b = await (await fetch(u)).blob(); const bmp = await createImageBitmap(b); return [bmp.width, bmp.height]; }, icon.src);
    sizes.push(`${icon.purpose}:${dim.join("x")}:${r.status}:${r.headers.get("content-type")}`);
    if (r.status !== 200 || r.headers.get("content-type") !== "image/png" || `${dim[0]}x${dim[1]}` !== icon.sizes) iconsOk = false;
  }
  check("every icon declared exists, is a PNG and has the size it claims", m.icons.length === 3 && iconsOk, sizes.join(" | "));
  check("there is a maskable icon", m.icons.some((i) => i.purpose === "maskable"));
  check("the iPhone touch icon exists", (await fetch(`${B}${head.apple}`)).status === 200);

  /* the service worker */
  const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, state: r.active?.state }; });
  check("a service worker is registered, scoped to /app/ only", reg.scope === `${B}/app/`, JSON.stringify(reg));
  const sw = await fetch(`${B}/app/sw.js`);
  check("sw.js is served as JavaScript from inside /app/ (so its scope is /app/ without any special header)", sw.status === 200 && /javascript/.test(sw.headers.get("content-type")));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 5000 });
  check("after a reload the worker controls the page", true);

  /* visit a page so it is stored; then lose the connection */
  await page.goto(`${B}/app/richieste/`);
  await page.waitForFunction(() => document.querySelector("#inbox")?.innerText.length > 0, { timeout: 8000 }).catch(() => {});
  await wait(800);
  const online = await page.evaluate(() => document.getElementById("offline").hidden);
  check("the offline pill is hidden while online", online === true);
  await page.setOfflineMode(true);
  offlineNow = true;
  await page.goto(`${B}/app/richieste/`);
  check("offline: a page seen before still opens", (await page.title()).startsWith("Richieste"), await page.title());
  check("offline: the pill says there is no connection", await page.evaluate(() => !document.getElementById("offline").hidden && document.getElementById("offline").innerText.includes("Senza connessione")));
  check("offline: the section links are there", (await page.$$(".app-nav a")).length === 4);
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.length > 0, { timeout: 5000 });
  const offlineStatus = await page.$eval("#status", (e) => e.innerText);
  check("offline: the page says so in Italian, not 'Failed to fetch'", /connessione/.test(offlineStatus) && !/fetch/i.test(offlineStatus), offlineStatus);
  await page.goto(`${B}/app/orari/`);
  check("offline: a page never opened still comes from the install-time copy", (await page.title()).startsWith("Orari"), await page.title());
  await page.goto(`${B}/app/cani/scheda/?id=mai-visto`).catch(() => {});
  check("offline: a page that was never stored falls back to the start page, not a browser error", !(await body()).includes("ERR_") && (await page.$(".app-nav")) !== null);
  let publicSiteFailed = false;
  await page.goto(`${B}/`).catch(() => { publicSiteFailed = true; });
  check("offline: the PUBLIC site is not touched by the worker (it fails like any site)", publicSiteFailed);
  await page.setOfflineMode(false);
  offlineNow = false;

  /* her data is never stored */
  await page.goto(`${B}/app/cani/`);
  await page.waitForFunction(() => document.querySelectorAll("#dogs li").length >= 2, { timeout: 5000 });
  const stored = await page.evaluate(async () => {
    const urls = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(r.url);
    return urls;
  });
  check("the worker stored pages and assets", stored.some((u) => u.endsWith("/app/richieste/")) && stored.length >= 5, `${stored.length} entries`);
  check("…and NOTHING from the data API, the mock server or the public functions", !stored.some((u) => /__mock|functions\/v1|rest\/v1|auth\/v1/.test(u)), stored.filter((u) => /__mock|functions|rest\/v1/.test(u)).join(","));
  check("…and nothing outside /app/", stored.every((u) => new URL(u).pathname.startsWith("/app/")));

  /* the install section */
  await page.goto(`${B}/app/impostazioni/`);
  await page.waitForFunction(() => !document.querySelector("#install-text").innerText.includes("Controllo"), { timeout: 5000 });
  const generic = await page.$eval("#install-text", (e) => e.innerText);
  check("install help in a normal browser", /Installa|Aggiungi|installata|schermata Home/.test(generic), generic.slice(0, 60));
  const iphone = await browser.newPage();
  await iphone.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
  await iphone.goto(`${B}/app/impostazioni/`);
  await iphone.waitForFunction(() => !document.querySelector("#install-text").innerText.includes("Controllo"), { timeout: 5000 });
  const ios = await iphone.$eval("#install-text", (e) => e.innerText);
  check("on an iPhone the page explains Condividi → Aggiungi a Home (there is no install button there)", /Condividi/.test(ios) && /Aggiungi a Home/.test(ios) && (await iphone.$eval("#install-btn", (b) => b.hidden)), ios.slice(0, 70));
  await iphone.close();

  /* the badge: a client sends a request; the tab shows 1 */
  const sent = await fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ nome: "Test Badge", telefono: "333 000 0000", email: "badge@example.com", cane: "Spillo" }) });
  check("a client request is accepted (303 to the thank-you page)", sent.status === 303, String(sent.status));
  await page.goto(`${B}/app/`);
  await page.waitForFunction(() => !document.querySelector('[data-badge-for="richieste"]').hidden, { timeout: 5000 });
  check("the Richieste tab shows the number waiting", (await page.$eval('[data-badge-for="richieste"]', (b) => b.innerText)) === "1");
  check("other tabs show no badge", await page.$$eval('[data-badge-for]:not([data-badge-for="richieste"])', (bs) => bs.every((b) => b.hidden)));
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 400));
  console.log("  at:", page.url().replace(B, ""), "| page:", JSON.stringify((await body().catch(() => "")).slice(0, 300)));
}
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server.kill();
console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
