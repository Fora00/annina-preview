import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const shots = process.argv[2];
const B = "http://localhost:4410";
const server = spawn("node", [`${root}/scripts/demo.mjs`, "annina", "--no-build", "--reset", "--port", "4410"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));

const results = [];
const favicon404 = (t) => t.includes("404") ;
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 900 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url()));
page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && errors.push(m.text()));
page.on("dialog", (d) => d.dismiss());
let xssFired = false;
await page.exposeFunction("__xss", () => { xssFired = true; });

const clickText = (sel, text) => page.evaluate((sel, text) => {
  const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().startsWith(text));
  if (!el) return false; el.click(); return true;
}, sel, text);
const setVal = (sel, v) => page.evaluate((sel, v) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, sel, v);
const body = () => page.evaluate(() => document.body.innerText);

try {
  // 1. a client books on the public site (zero-JS form)
  await page.goto(`${B}/prenota/`);
  await page.type("#nome", "Giulia <img src=x onerror=__xss()> Rossi");
  await page.type("#telefono", "333 123 4567");
  await page.type("#email", "giulia@example.com");
  await page.type("#cane", "Fido");
  await page.click('input[name="servizio"][value^="Bagno"]');
  // With JS the calendar is the way to say when. Wait for it BEFORE touching the breed: once it is
  // ready it replaces the breed text box with Annina's list, and typing into a hidden box would land
  // in whatever field was focused last (this test once made a dog called "FidoMeticcio").
  await page.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });
  await page.select("#razza-scelta", "__altra"); // a mixed breed is not in her list: "other", then type it
  await page.type("#razza", "Meticcio");
  await page.evaluate(() => document.querySelector("#booking-calendar button[data-date]").click());
  await page.waitForSelector('input[name="slot-choice"]');
  await page.evaluate(() => document.querySelector('input[name="slot-choice"]').click());
  if (shots) await page.screenshot({ path: `${shots}/1-prenota.png` });
  await Promise.all([page.waitForNavigation(), page.click("button[type=submit]")]);
  check("form submit lands on /grazie/", new URL(page.url()).pathname === "/grazie/", page.url());
  check("thank-you text shown", (await body()).includes("Grazie"));

  // 2. Annina sees it
  await page.goto(`${B}/app/richieste/`);
  await page.waitForFunction(() => document.body.innerText.includes("Prenotazione"), { timeout: 5000 });
  check("demo banner visible", (await body()).includes("Modalità demo"));
  check("booking appears in inbox", (await body()).includes("Prenotazione · Fido"));
  check("untrusted name rendered as TEXT (no <img> injected)", (await page.$$("#inbox img")).length === 0 && !xssFired && (await body()).includes("<img src=x"));
  if (shots) await page.screenshot({ path: `${shots}/2-richieste.png`, fullPage: true });

  // 3. confirm: create dog + appointment
  // Always in the future: the record lists upcoming appointments, so a fixed date expires.
  const soon = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  await setVal('input[type=datetime-local]', `${soon}T09:00`);
  // Accetta keeps her on the list with the WhatsApp message ready; the record is one tap away.
  await clickText("button", "Accetta");
  await page.waitForFunction(() => document.body.innerText.includes("Manca solo l'avviso al cliente"), { timeout: 5000 });
  check("after Accetta the WhatsApp message is ready", (await body()).includes("confermato"));
  await clickText("a", "Apri la scheda");
  await page.waitForFunction(() => location.pathname.endsWith("/cani/scheda/"), { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Fido", { timeout: 5000 });
  check("lands on the new dog's record", (await page.$eval("h1", (e) => e.textContent)) === "Fido");
  check("missing consent warning shown", (await body()).includes("Nessun consenso firmato"));
  check("appointment listed on the dog", (await body()).includes("1 h 30"));

  // 4. consent, health notes, visit
  await page.type("#paper-name", "Giulia Rossi");
  await clickText("button", "Registra consenso");
  await page.waitForFunction(() => !document.body.innerText.includes("Nessun consenso firmato"), { timeout: 5000 });
  check("consent registered, warning gone", true);
  check("the record is folded and nothing asks to be saved", await page.evaluate(() => [...document.querySelectorAll("[data-fold]")].every((d) => !d.open) && document.querySelector(".save-bar").hidden));
  await page.evaluate(() => document.querySelectorAll("[data-fold]").forEach((d) => { d.open = true; }));
  await page.type("#f-health_notes", "Pelle sensibile, shampoo dermatologico");
  await page.type("#f-products", "Shampoo dermatologico X");
  await page.evaluate(() => { window.__beforeSave = document.querySelector("#f-service"); });
  await clickText("button", "Salva scheda");
  await page.waitForFunction(() => document.body.innerText.includes("Scheda salvata"), { timeout: 5000 });
  await page.waitForFunction(() => !window.__beforeSave.isConnected, { timeout: 5000 }); // the page redraws after saving: typing before that is lost
  check("after saving, the folds she opened are still open and the summary shows the notes", await page.evaluate(() => document.querySelector('[data-fold=health]').open && document.querySelector('[data-fold=health] .peek').textContent.includes('Pelle sensibile')));
  await page.evaluate(() => { document.querySelector('[data-fold=visit]').open = true; });
  await page.type('#f-service', "Bagno completo");
  await clickText("button", "Aggiungi visita");
  await page.waitForFunction(() => document.body.innerText.includes("Bagno completo"), { timeout: 5000 });
  check("visit added to history", true);
  if (shots) await page.screenshot({ path: `${shots}/3-scheda.png`, fullPage: true });

  // 5. persisted: reload from scratch
  await page.reload();
  await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Fido", { timeout: 5000 });
  await page.waitForSelector("#f-health_notes");
  check("health notes persisted after reload", (await page.$eval("#f-health_notes", (e) => e.value)).includes("shampoo dermatologico"));
  check("product persisted", (await page.$eval("#f-products", (e) => e.value)) === "Shampoo dermatologico X");

  // 6. agenda, dog list, inbox now empty
  await page.goto(`${B}/app/`);
  await page.waitForFunction(() => document.body.innerText.includes("Nessuna richiesta in attesa"), { timeout: 5000 });
  check("today page: no open requests left", true);
  await page.goto(`${B}/app/cani/`);
  await page.waitForFunction(() => document.querySelectorAll("#dogs li").length >= 3, { timeout: 5000 });
  check("dog list shows seeded + new dog", (await body()).includes("Fido"));
  await setVal("#q", "luna");
  await page.waitForFunction(() => document.querySelectorAll("#dogs li").length === 1, { timeout: 5000 });
  check("search filters by name", (await body()).includes("Luna"));
  if (shots) await page.screenshot({ path: `${shots}/4-cani.png`, fullPage: true });
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 300));
  // Where was it, and what did the page say? (the first thing to read when this fails)
  console.log("  at:", page.url().replace(B, ""), "| status:", JSON.stringify(await page.$eval("#status", (x) => x.innerText).catch(() => "-")), "| page text:", JSON.stringify((await body()).slice(0, 500)));
  if (shots) await page.screenshot({ path: `${shots}/error.png`, fullPage: true });
}
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close(); server.kill();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
