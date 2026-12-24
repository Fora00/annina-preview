import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const shots = process.argv[2];
const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const B = "http://localhost:4470";
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", "4470"], { stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => (log += d)); server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes("localhost:4470"); i++) await new Promise((r) => setTimeout(r, 300));
const results = [];
const check = (n, ok, x = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
const newPage = async () => { const p = await browser.newPage(); await p.setViewport({ width: 420, height: 900 }); await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]); /* a click during smooth scrolling misses its field */
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url()));
  p.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to load resource") && errors.push(m.text())); return p; };
const body = (p) => p.evaluate(() => document.body.innerText);
const display = (p, sel) => p.$eval(sel, (e) => getComputedStyle(e).display);
const rpc = (p, m, ...a) => p.evaluate(async (m, a) => (await (await fetch(`/__mock/rpc/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args: a }) })).json()).result, m, a);
const fill = async (p, id, v) => { await p.click(id); await p.keyboard.type(v); };

try {
  /* 1. discoverability */
  let p = await newPage();
  await p.goto(`${B}/`);
  check("home: step 2 'Compila la scheda' links to /scheda/", await p.$eval('#come-funziona a[href="/scheda/"]', (a) => a.textContent.includes("Compila la scheda")));
  await p.goto(`${B}/prenota/`);
  check("/prenota/ points first-timers to the form", await p.$('a[href="/scheda/"]') !== null);
  check("error banner hidden on a normal visit", (await display(p, "#errore")) === "none");

  /* 2. the form itself */
  await p.goto(`${B}/scheda/`);
  check("page has the four groups", (await p.$$eval("fieldset > legend", (l) => l.map((x) => x.textContent))).length === 4);
  check("draft consent is loudly marked as an example", (await body(p)).includes("Testo di esempio: da far rivedere prima della pubblicazione"));
  check("every visible control has a label", await p.$$eval("input:not([type=hidden]):not([tabindex='-1']), textarea", (xs) => xs.every((x) => x.labels && x.labels.length > 0)));
  check("hints are tied to their control", await p.$$eval("[aria-describedby]", (xs) => xs.length >= 5 && xs.every((x) => document.getElementById(x.getAttribute("aria-describedby")))));
  check("exactly one script: the optional 'remember' box (the form itself needs none)", await p.$$eval("script[src]", (s) => s.length) === 1);
  if (shots) await p.screenshot({ path: `${shots}/s1-scheda.png`, fullPage: true });

  /* 3. native validation stops an out-of-range year */
  await fill(p, "#owner_name", "Giulia Verdi"); await fill(p, "#owner_phone", "333 555 6666"); await fill(p, "#dog_name", "Rex");
  await fill(p, "#birth_year", "1850"); await p.click("button[type=submit]"); await new Promise((r) => setTimeout(r, 300));
  check("year 1850 is refused by the browser, not sent", new URL(p.url()).pathname === "/scheda/" && !(await p.$eval("#birth_year", (e) => e.validity.valid)));
  await p.$eval("#birth_year", (e) => (e.value = ""));

  /* 4. a complete submission */
  await fill(p, "#owner_email", "giulia@example.com"); await fill(p, "#breed", "Pastore tedesco"); await fill(p, "#birth_year", "2018");
  await fill(p, "#weight_kg", "32,5").catch(() => {}); await p.$eval("#weight_kg", (e) => (e.value = "32.5"));
  await fill(p, "#coat", "lungo, perde molto"); await fill(p, "#health_notes", "Pelle sensibile.\nSoffio al cuore lieve.");
  await fill(p, "#allergies", "pollo"); await fill(p, "#behaviour", "Non ama il phon");
  await p.click('input[name="consent"]'); await fill(p, "#signed_name", "Giulia Verdi");
  await Promise.all([p.waitForNavigation(), p.click("button[type=submit]")]);
  check("submit lands on /grazie/", new URL(p.url()).pathname === "/grazie/");

  /* 5. Annina sees it and builds the file */
  const app = await newPage(); await app.bringToFront(); await app.goto(`${B}/app/richieste/`);
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Scheda cane"), { timeout: 5000 });
  const inbox = await body(app);
  check("inbox shows the dog and the health notes", inbox.includes("Scheda cane · Rex") && inbox.includes("Soffio al cuore lieve") && inbox.includes("Pastore tedesco"));
  check("inbox shows who signed and under which wording", inbox.includes("Giulia Verdi") && inbox.includes("bozza-2026-11-05"));
  await app.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Crea scheda con consenso")).click());
  await app.waitForFunction(() => location.pathname.endsWith("/cani/scheda/"), { timeout: 5000 });
  await app.waitForFunction(() => document.querySelector("h1")?.textContent === "Rex", { timeout: 5000 });
  await app.waitForSelector("#f-health_notes");
  const txt = await body(app);
  check("dog page: signed consent listed, no missing-consent warning", txt.includes("Giulia Verdi") && txt.includes("dal modulo online") && !txt.includes("Nessun consenso firmato"));
  check("dog page: fields prefilled from the form", (await app.$eval("#f-breed", (e) => e.value)) === "Pastore tedesco" && (await app.$eval("#f-birth_year", (e) => e.value)) === "2018" && (await app.$eval("#f-weight_kg", (e) => e.value)) === "32.5" && (await app.$eval("#f-health_notes", (e) => e.value)).includes("Soffio al cuore"));
  const id = new URL(app.url()).searchParams.get("id");
  const detail = await rpc(app, "getDog", id);
  check("consent stored with the draft version", detail.consents[0].text_version === "bozza-2026-11-05" && detail.consents[0].source === "form", detail.consents[0].text_version);
  check("owner contact stored", detail.owner.phone === "333 555 6666" && detail.owner.email === "giulia@example.com");
  if (shots) await app.screenshot({ path: `${shots}/s2-dog.png`, fullPage: true });

  /* 6. the server refuses → the visitor SEES it (no JS) */
  const q = await newPage(); await q.goto(`${B}/scheda/`);
  await q.$$eval("[required]", (xs) => xs.forEach((x) => x.removeAttribute("required"))); // skip the browser, test the server
  await fill(q, "#owner_name", "Senza consenso"); await fill(q, "#owner_phone", "1"); await fill(q, "#dog_name", "Max"); await fill(q, "#signed_name", "X");
  await Promise.all([q.waitForNavigation(), q.click("button[type=submit]")]);
  check("no ticked consent → back on /scheda/#errore", new URL(q.url()).pathname === "/scheda/" && new URL(q.url()).hash === "#errore", q.url().replace(B, ""));
  check("the error banner is now visible and readable", (await display(q, "#errore")) === "block" && (await body(q)).includes("Non siamo riusciti a inviare i dati"));
  if (shots) await q.screenshot({ path: `${shots}/s3-error.png` });
  check("and no row was stored for it", (await rpc(app, "countOpenInbox")) === 0);

  /* 7. same on /prenota/ (calendar active, slot chosen, server refuses a missing dog name) */
  const r = await newPage(); await r.goto(`${B}/prenota/`); await r.waitForSelector("#booking-calendar[data-ready=true]");
  await r.evaluate(() => document.querySelector("#booking-calendar button[data-date]").click());
  await r.waitForSelector('input[name="slot-choice"]'); await r.evaluate(() => document.querySelector('input[name="slot-choice"]').click());
  await r.$$eval("[required]", (xs) => xs.forEach((x) => x.removeAttribute("required")));
  await fill(r, "#nome", "Solo nome");
  await Promise.all([r.waitForNavigation(), r.click("button[type=submit]")]);
  check("/prenota/: a rejected request comes back to #errore with the banner", new URL(r.url()).hash === "#errore" && (await display(r, "#errore")) === "block");

  /* 7b. with JavaScript off the whole first-visit form still works */
  const nj = await newPage(); await nj.setJavaScriptEnabled(false); await nj.goto(`${B}/scheda/`);
  check("no JS: the 'remember' box is simply absent", (await nj.$("#remember-scheda input")) === null);
  await nj.type("#owner_name", "Senza Js"); await nj.type("#owner_phone", "1"); await nj.type("#owner_email", "senzajs@example.com"); await nj.type("#dog_name", "Rex"); await nj.type("#signed_name", "Senza Js"); await nj.click('input[name="consent"]');
  await Promise.all([nj.waitForNavigation(), nj.click("button[type=submit]")]);
  check("no JS: the form submits and lands on /grazie/", new URL(nj.url()).pathname === "/grazie/");
  check("no JS: the signed consent reached her inbox", (await rpc(app, "listInbox")).some((r) => r.kind === "intake" && r.payload.dog_name === "Rex" && r.payload.consent_version === "bozza-2026-11-05"));

  /* 8. nothing broke: the thank-you wording is generic now */
  await p.goto(`${B}/grazie/`);
  check("thank-you page wording fits both forms", (await body(p)).includes("Abbiamo ricevuto quello che ci hai inviato"));
} catch (e) { check("script completed without exception", false, String(e).slice(0, 400)); }
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close(); server.kill();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
