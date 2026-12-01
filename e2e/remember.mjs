import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4530, B = `http://localhost:${PORT}`, KEY = "bbb:profile:v1";
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => (log += d)); server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes(`localhost:${PORT}`); i++) await new Promise((r) => setTimeout(r, 300));
const out = []; const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
// every test gets its own browser context, so storage never leaks between them
const ctxPage = async (setup) => { const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 420, height: 900 });
  p.on("pageerror", (e) => errors.push(String(e))); p.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url()));
  p.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to load resource") && errors.push(m.text()));
  if (setup) await p.evaluateOnNewDocument(setup); return p; };
const store = (p) => p.evaluate((k) => { try { return localStorage.getItem(k); } catch { return "UNAVAILABLE"; } }, KEY);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ready = (p) => p.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });
const val = (p, sel) => p.$eval(sel, (e) => e.value);
try {
  /* 1. opt-in: typing alone stores nothing */
  let p = await ctxPage(); await p.goto(`${B}/prenota/`); await ready(p);
  check("the box is offered, unticked, with an explanation", (await p.$("#remember-prenota input[type=checkbox]")) !== null && !(await p.$eval("#remember-prenota input", (e) => e.checked)) && (await p.$eval("#remember-prenota", (e) => e.innerText)).includes("solo nel tuo browser"));
  check("the 'forget' button is hidden when nothing is saved", await p.$eval("#remember-prenota button", (b) => b.hidden));
  await p.type("#nome", "Giulia Verdi"); await p.type("#telefono", "333 555 6666"); await p.type("#email", "giulia@example.com"); await p.type("#cane", "Rex"); await wait(600);
  check("typing without ticking stores NOTHING", (await store(p)) === null);

  /* 2. ticking stores the basics only */
  await p.select("#razza-scelta", "chihuahua"); await wait(500);
  await p.click("#remember-prenota input[type=checkbox]"); await wait(300);
  const saved = JSON.parse(await store(p));
  check("ticking saves the owner's and dog's basics", saved.owner_name === "Giulia Verdi" && saved.owner_phone === "333 555 6666" && saved.owner_email === "giulia@example.com" && saved.dog_name === "Rex" && saved.breed === "Chihuahua", JSON.stringify(saved));
  check("only known basic keys are stored", Object.keys(saved).every((k) => ["owner_name", "owner_phone", "owner_email", "dog_name", "breed", "birth_year", "weight_kg", "coat"].includes(k)));
  await p.type("#messaggio", "Messaggio privato"); await wait(500);
  check("a message is never stored", !(await store(p)).includes("Messaggio privato"));

  /* 3. a returning visitor */
  await p.reload(); await ready(p);
  check("fields come back filled", (await val(p, "#nome")) === "Giulia Verdi" && (await val(p, "#telefono")) === "333 555 6666" && (await val(p, "#email")) === "giulia@example.com" && (await val(p, "#cane")) === "Rex");
  check("the remembered breed is preselected and the calendar already uses its time", (await val(p, "#razza-scelta")) === "chihuahua" && (await p.$eval("#booking-calendar", (e) => e.innerText)).includes("Durata prevista: 30 min"));
  check("the box is ticked and 'forget' is visible", await p.$eval("#remember-prenota input", (e) => e.checked) && !(await p.$eval("#remember-prenota button", (b) => b.hidden)));
  check("a message is NOT restored", (await val(p, "#messaggio")) === "");

  /* 4. the first-visit form shares the basics, never the health data */
  await p.goto(`${B}/scheda/`);
  check("/scheda/ is prefilled from the same profile", (await val(p, "#owner_name")) === "Giulia Verdi" && (await val(p, "#dog_name")) === "Rex" && (await val(p, "#breed")) === "Chihuahua");
  await p.type("#health_notes", "Pelle sensibile segreta"); await p.type("#allergies", "pollo segreto"); await p.type("#behaviour", "paura segreta"); await p.type("#signed_name", "Firma Segreta"); await p.click('input[name="consent"]');
  await p.type("#birth_year", "2019"); await p.type("#weight_kg", "3.5"); await p.type("#coat", "corto"); await wait(600);
  const afterScheda = JSON.parse(await store(p)); const raw = JSON.stringify(afterScheda);
  check("year, weight and coat (basics) are remembered", afterScheda.birth_year === "2019" && afterScheda.weight_kg === "3.5" && afterScheda.coat === "corto");
  check("health, allergies, behaviour, signature and consent are NEVER stored", !/segret|consent|signed|health|allerg/i.test(raw), raw);
  await Promise.all([p.waitForNavigation(), p.click("button[type=submit]")]);
  check("the form still submits normally", new URL(p.url()).pathname === "/grazie/" && !/segret/i.test(await store(p)));

  /* 5. forgetting */
  await p.goto(`${B}/prenota/`); await ready(p);
  await p.click("#remember-prenota button"); await wait(200);
  check("'Dimentica' empties the storage, unticks the box and says so", (await store(p)) === null && !(await p.$eval("#remember-prenota input", (e) => e.checked)) && (await p.$eval("#remember-prenota", (e) => e.innerText)).includes("sono stati cancellati"));
  await p.reload(); await ready(p);
  check("after forgetting, the form is empty again", (await val(p, "#nome")) === "" && (await val(p, "#cane")) === "");

  /* 6. unticking removes at once */
  await p.type("#nome", "Anna"); await p.click("#remember-prenota input[type=checkbox]"); await wait(300);
  check("ticked: saved", (await store(p)) !== null && JSON.parse(await store(p)).owner_name === "Anna");
  await p.click("#remember-prenota input[type=checkbox]"); await wait(100);
  check("unticked: removed at once", (await store(p)) === null);

  /* 7. never overwrite what is already in the field (e.g. browser autofill) */
  p = await ctxPage(() => {
    localStorage.setItem("bbb:profile:v1", JSON.stringify({ owner_name: "Memorizzata", owner_phone: "111" }));
    document.addEventListener("readystatechange", () => { if (document.readyState === "interactive") { const n = document.querySelector("#nome"); if (n) n.value = "Già presente"; } });
  });
  await p.goto(`${B}/prenota/`); await ready(p);
  check("an already-filled field is left alone, an empty one is filled", (await val(p, "#nome")) === "Già presente" && (await val(p, "#telefono")) === "111");

  /* 8. storage blocked (private window): no box, form works */
  p = await ctxPage(() => { Storage.prototype.setItem = () => { throw new DOMException("blocked", "SecurityError"); }; });
  await p.goto(`${B}/prenota/`); await ready(p);
  check("storage blocked → the box simply does not appear", (await p.$("#remember-prenota input")) === null);
  await p.type("#nome", "Privato"); await p.type("#telefono", "1"); await p.type("#email", "privato@example.com"); await p.type("#cane", "X");
  await p.evaluate(async () => { document.querySelector("#booking-calendar button[data-date]").click(); await new Promise((r) => setTimeout(r, 100)); document.querySelector('input[name="slot-choice"]').click(); });
  await Promise.all([p.waitForNavigation(), p.click("button[type=submit]")]);
  check("…and the request still goes through", new URL(p.url()).pathname === "/grazie/");

  /* 9. corrupt or hostile stored data */
  p = await ctxPage(() => localStorage.setItem("bbb:profile:v1", "{not json"));
  await p.goto(`${B}/prenota/`); await ready(p);
  check("corrupt JSON is ignored: no crash, box offered, nothing filled", (await p.$("#remember-prenota input")) !== null && (await val(p, "#nome")) === "");
  let xss = false;
  p = await ctxPage(() => { window.__xss = () => { document.title = "XSS"; };
    localStorage.setItem("bbb:profile:v1", JSON.stringify({ owner_name: "<img src=x onerror=__xss()>Mallory", owner_phone: "9".repeat(500), health_notes: "iniettata", consent: "on", __proto__: { admin: true }, dog_name: "Rex" })); });
  await p.goto(`${B}/prenota/`); await ready(p); await wait(300);
  check("a hostile name is put in as TEXT, never run", (await val(p, "#nome")).includes("<img") && (await p.$$("img")).length <= 1 && (await p.title()) !== "XSS");
  check("an over-long value is ignored, unknown keys are ignored", (await val(p, "#telefono")) === "" && (await val(p, "#messaggio")) === "");
  check("the good field of a mixed profile is still used", (await val(p, "#cane")) === "Rex");
} catch (e) { check("script completed without exception", false, String(e).slice(0, 500)); }
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close(); server.kill(); console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
