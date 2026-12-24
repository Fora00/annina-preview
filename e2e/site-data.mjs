// Prices and contacts, end to end (2026-12-24): Annina edits them in the app (Altro → Prezzi,
// Contatti), the site is rebuilt reading this demo server as if it were Supabase, and the new
// values are on the pages and in llms.txt. Then everything is emptied: a production build shows
// no price, no contact and no invented data.
// SITE_DIR: the site to build (default site/). It is built into a temporary folder.
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, startDemo } from "./lib/index.mjs";

const root = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "");
const siteDir = process.env.SITE_DIR ?? `${root}/site`;
const PORT = 4620;
const B = `http://localhost:${PORT}`;
const server = await startDemo(PORT);

const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const browser = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const shots = process.env.SHOTS;

const rpc = async (method, ...args) => (await (await fetch(`${B}/__mock/rpc/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) })).json()).result;
const status = (t) => page.waitForFunction((t) => document.querySelector("#status").textContent.includes(t), { timeout: 5000 }, t);
const press = (scope, label) => page.evaluate((scope, label) => {
  const b = [...document.querySelectorAll(`${scope} button`)].find((x) => x.textContent.trim() === label && x.checkVisibility());
  if (!b) throw new Error(`no button ${label}`); b.click();
}, scope, label);
const set = (sel, v) => page.$eval(sel, (e, v) => { e.value = v; }, v);
const names = () => page.$$eval("#items > li strong:first-child", (l) => l.map((x) => x.textContent));
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

const temp = [];
function build(env) {
  const out = mkdtempSync(join(tmpdir(), "annina-site-")); temp.push(out);
  execFileSync("pnpm", ["exec", "astro", "build", "--outDir", out], { cwd: siteDir, stdio: "pipe",
    env: { ...process.env, PUBLIC_SUPABASE_URL: B, PUBLIC_SUPABASE_ANON_KEY: "demo", REQUIRE_PUBLIC_DATA: "1", ...env } });
  return (file) => readFileSync(join(out, file), "utf8");
}

try {
  /* prices */
  await page.goto(`${B}/app/impostazioni/`);
  check("Altro links to both pages", await page.evaluate(() => ["/app/prezzi/", "/app/contatti/"].every((h) => document.querySelector(`main a[href="${h}"]`))));
  await page.goto(`${B}/app/prezzi/`);
  await page.waitForSelector("#items li strong");
  check("the page says when the site changes, next to the button", (await page.$eval("#add", (e) => e.innerText)).includes("entro domani mattina"));
  await press("#items li:nth-child(1)", "Modifica");
  await set('#items li:nth-child(1) [name="prezzo"]', "trenta");
  await press("#items li:nth-child(1)", "Salva");
  await status("Il prezzo non sembra giusto");
  check("a price in words is refused and nothing changes", (await rpc("listListino"))[0].prezzo_cents === 3000);
  await set('#items li:nth-child(1) [name="prezzo"]', "37,50");
  await press("#items li:nth-child(1)", "Salva");
  await status("salvato");
  check("the new price is shown", (await page.$eval("#items li:nth-child(1)", (e) => e.innerText)).includes("da 37,50 €"));
  await set("#nuovo-taglia", "Cuccioli <b>"); await set("#nuovo-prezzo", "");
  await press("#add", "Aggiungi");
  await status("aggiunto");
  await press("#items li:nth-child(4)", "Sposta su");
  await status("spostato su");
  check("a new row can be moved up", (await names()).join() === "Taglia piccola,Taglia media,Cuccioli <b>,Taglia grande", (await names()).join());
  await press("#items li:nth-child(4)", "Modifica");
  await page.$eval('#items li:nth-child(4) [name="visibile"]', (e) => { e.checked = false; });
  await press("#items li:nth-child(4)", "Salva");
  await status("salvato");
  check("a hidden row says so", (await page.$eval("#items li:nth-child(4)", (e) => e.innerText)).includes("Nascosto"));
  check("Prezzi: no sideways scrolling at 390 px", await fits());
  if (shots) await page.screenshot({ path: `${shots}/app-prezzi.png`, fullPage: true });

  /* contacts */
  await page.goto(`${B}/app/contatti/`);
  await page.waitForSelector("#f-whatsapp");
  await set("#f-whatsapp", "333 123 4567"); await set("#f-maps", "https://evil.example/");
  await press("#contacts", "Salva i contatti");
  await status("Google Maps non sembra giusto");
  check("a wrong link is refused, the field is marked and focused", await page.evaluate(() => document.activeElement.id === "f-maps" && document.activeElement.getAttribute("aria-invalid") === "true"));
  check("what she typed is still there and nothing was saved", (await page.$eval("#f-whatsapp", (e) => e.value)) === "333 123 4567" && (await rpc("getContatti")).whatsapp === null);
  await set("#f-maps", "https://maps.app.goo.gl/AbC123"); await set("#f-indirizzo", "Via di Prova 1, Trento"); await set("#f-instagram", "@prova.bau");
  await press("#contacts", "Salva i contatti");
  await status("Contatti salvati");
  check("the number is stored for wa.me and shown readable", (await rpc("getContatti")).whatsapp === "393331234567" && (await page.$eval("#f-whatsapp", (e) => e.value)) === "+39 333 1234567");
  check("Contatti: no sideways scrolling at 390 px", await fits());
  if (shots) await page.screenshot({ path: `${shots}/app-contatti.png`, fullPage: true });

  /* the site, rebuilt */
  const site = build({ PUBLIC_DEMO: "1" });
  const home = site("index.html"), llms = site("llms.txt");
  check("home: new price, its order, the unpriced row, not the hidden one", home.includes("da 37,50 €") && home.includes("su richiesta") && !home.includes("Taglia grande") && home.indexOf("Taglia media") < home.indexOf("Cuccioli"));
  check("home: what she types is text, never markup", home.includes("Cuccioli &lt;b&gt;"));
  check("home: her contacts, no placeholder and no 'example' note", ["https://wa.me/393331234567", "https://maps.app.goo.gl/AbC123", "https://www.instagram.com/prova.bau/", "Via di Prova 1, Trento"].every((x) => home.includes(x)) && !/wa\.me\/\?text|query=Trento|Email: presto attiva|ciao@baubaubarber|Prezzi di esempio/.test(home));
  check("an empty field (email) is not shown", !home.includes("mailto:"));
  check("/prenota/ and /scheda/ use her WhatsApp", ["prenota/index.html", "scheda/index.html"].every((f) => site(f).includes("https://wa.me/393331234567")));
  check("llms.txt: price and contacts, not marked as examples", llms.includes("da 37,50 €") && llms.includes("Via di Prova 1, Trento") && llms.includes("https://wa.me/393331234567") && !llms.includes("esempio, da confermare"));

  // Structured data only from real facts: her address in production, nothing on the preview (examples).
  const real = build({ PUBLIC_DEMO: "" });
  check("production with her address: LocalBusiness in the structured data", /"@type":\s*"LocalBusiness"/.test(real("index.html")) && /"addressLocality":\s*"Trento"/.test(real("index.html")));
  check("the preview has no LocalBusiness", !home.includes("LocalBusiness"));
  check("production 404 page exists and is not indexed", /<meta[^>]+noindex/.test(real("404.html")));
  check("the home does not say 'ricorrente'", !/ricorrente/i.test(real("index.html")));

  /* nothing saved: production shows nothing, a preview shows marked examples */
  for (const r of await rpc("listListino")) await rpc("deleteListino", r.id);
  await rpc("saveContatti", {});
  const prod = build({ PUBLIC_DEMO: "" });
  const all = ["index.html", "prenota/index.html", "scheda/index.html", "llms.txt"].map(prod).join("\n");
  check("empty tables, production: no price, contact or placeholder anywhere", !/da \d+ €|wa\.me|mailto:|baubaubarber\.example\/baubau|id="prezzi"|#prezzi|Via dell.Esempio|\(esempio\)|scrivici su WhatsApp/i.test(all), (all.match(/da \d+ €|wa\.me|mailto:|#prezzi|scrivici su WhatsApp/gi) ?? []).join());
  check("empty tables, production: no LocalBusiness", !all.includes("LocalBusiness"));
  const preview = build({ PUBLIC_DEMO: "1" })("index.html");
  check("empty tables, preview: examples, marked as such", preview.includes("da 30 €") && preview.includes("Prezzi di esempio, da confermare"));
  check("no page errors", errors.length === 0, errors.join(" | "));
} catch (error) {
  check(`the test ran to the end`, false, String(error?.stderr ?? error));
} finally {
  await browser.close();
  server.kill();
  for (const dir of temp) rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
