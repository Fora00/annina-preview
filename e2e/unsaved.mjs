// Saving one thing never throws away what she typed somewhere else and has not saved yet.
import { launch, startDemo } from "./lib/index.mjs";

const PORT = 4672;
const B = `http://localhost:${PORT}`;
const server = await startDemo(PORT);
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra ? "  — " + extra : ""}`); };
const browser = await launch();
const rpc = async (method, ...args) => (await (await fetch(`${B}/__mock/rpc/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) })).json()).result;
const send = (nome, extra = {}) => fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual", body: new URLSearchParams({ nome, telefono: "333 123 4567", email: "g@example.com", cane: "Pepe", giorni: "sabato", ...extra }) });

try {
  const dog = (await rpc("listDogs", ""))[0];
  const page = await browser.newPage();
  await page.setViewport({ width: 360, height: 740 });
  const openAll = () => page.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
  const value = (sel) => page.$eval(sel, (e) => e.value);
  const press = (label, scope = "main") => page.evaluate((l, s) => [...document.querySelectorAll(`${s} button`)].find((b) => b.textContent === l).click(), label, scope);
  const status = (text) => page.waitForFunction((t) => document.querySelector("#status")?.textContent.includes(t), { timeout: 5000 }, text);

  await page.goto(`${B}/app/cani/scheda/?id=${dog.id}`); await page.waitForSelector("[data-fold=visit]"); await openAll();
  check("dog record: every id is used once", await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return new Set(ids).size === ids.length; }));
  await page.type("#f-health_notes", " NUOVA ALLERGIA");
  await page.type("#f-service", "Bagno");
  await page.type("#f-visit_notes", "agitato col phon");
  await press("Aggiungi visita"); await status("Visita aggiunta");
  check("adding a visit keeps the unsaved changes to the record", (await value("#f-health_notes")).includes("NUOVA ALLERGIA"));
  check("and the save button is still there", await page.$eval(".save-bar", (e) => !e.hidden));
  const after = await rpc("getDog", dog.id);
  check("visit notes go to the visit, not to the dog's notes", after.visits.some((v) => v.notes === "agitato col phon") && !(after.dog.notes ?? "").includes("phon"));
  check("the form just saved is empty again", (await value("#f-service")) === "");
  await openAll(); await page.type("#f-service", "Taglio");
  await page.$eval(".save-bar button", (b) => b.click()); await status("Scheda salvata");
  await page.waitForFunction(() => document.querySelector(".save-bar").hidden, { timeout: 5000 });
  check("saving the record keeps the visit she was writing", (await value("#f-service")) === "Taglio");

  await send("Giulia Rossi"); await send("Marco Bianchi");
  await page.goto(`${B}/app/richieste/`); await page.waitForSelector("#inbox li"); await openAll();
  const [id] = await page.evaluate(() => [...document.querySelectorAll("#inbox li")].filter((l) => l.querySelector("[id^=when-]")).map((l) => l.id.slice(4)));
  await page.$eval(`#when-${id}`, (e) => { e.value = "2027-01-09T10:00"; e.dispatchEvent(new Event("change")); });
  await page.$eval(`#fix-phone-${id}`, (e) => { e.value = "333 999 8888"; });
  await press("Salva contatti", `#req-${id}`); await status("Contatti corretti");
  check("correcting a phone keeps the day she had chosen", (await value(`#when-${id}`)) === "2027-01-09T10:00");

  // Two requests for the same time: the second one asks first.
  await press("Accetta", `#req-${id}`); await status("Accettata");
  await openAll();
  const second = await page.evaluate(() => document.querySelector("#inbox [id^=when-]").id.slice(5));
  await page.$eval(`#when-${second}`, (e) => { e.value = "2027-01-09T10:30"; e.dispatchEvent(new Event("change")); });
  await press("Accetta", `#req-${second}`);
  await page.waitForSelector("dialog[open]", { timeout: 5000 });
  check("accepting over another appointment asks first", await page.$eval("dialog", (d) => d.textContent.includes("si sovrappone")));
} catch (e) { check("script completed without exception", false, String(e)); }
finally { await browser.close(); server.kill(); }
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
