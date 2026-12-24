import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4520, B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => (log += d)); server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes(`localhost:${PORT}`); i++) await new Promise((r) => setTimeout(r, 300));
const out = []; const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
const page = async () => { const p = await browser.newPage(); await p.setViewport({ width: 420, height: 900 });
  p.on("pageerror", (e) => errors.push(String(e))); p.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url()));
  p.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to load resource") && errors.push(m.text())); return p; };
const rpc = (p, m, ...a) => p.evaluate(async (m, a) => (await (await fetch(`/__mock/rpc/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args: a }) })).json()).result, m, a);
const ready = (p) => p.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });
const calText = (p) => p.$eval("#booking-calendar", (e) => e.innerText);
const enabled = (p) => p.$$eval("#booking-calendar button[data-date]", (b) => b.map((x) => x.dataset.date));
const chooseBreed = async (p, value) => { await p.bringToFront(); await p.select("#razza-scelta", value); await new Promise((r) => setTimeout(r, 700)); };
const timesOn = async (p, date) => { await p.evaluate((d) => document.querySelector(`#booking-calendar button[data-date="${d}"]`)?.click(), date);
  await new Promise((r) => setTimeout(r, 150)); return p.$$eval('input[name="slot-choice"]', (r) => r.map((x) => x.value)); };
const fillBasics = async (p, who) => { await p.bringToFront(); await p.type("#nome", who); await p.type("#telefono", "333"); await p.type("#email", `${who.toLowerCase().replace(/\W/g, "")}@example.com`); await p.type("#cane", "Fido"); };
const send = async (p) => { await Promise.all([p.waitForNavigation(), p.click("button[type=submit]")]); };
try {
  /* ---- 1. Annina's list: the three examples she gave, editable ---- */
  const app = await page(); await app.bringToFront(); await app.goto(`${B}/app/orari/`); await app.waitForSelector("#breeds > fieldset"); await app.evaluate(() => { document.querySelector("#breeds-fold").open = true; });
  const rows = await app.$$eval("#breeds > fieldset", (fs) => fs.map((f) => [f.querySelector('[id$="-name"]').value, Number(f.querySelector('[id$="-min"]').value)]));
  const find = (n) => rows.find((r) => r[0] === n)?.[1];
  check("her examples are there: labrador 1h30, shiba 2h, chihuahua 30m", find("Labrador Retriever") === 90 && find("Shiba Inu") === 120 && find("Chihuahua") === 30, JSON.stringify(rows.slice(0, 3)));
  check("the time is also shown the way she says it", (await app.$eval("#breeds", (e) => e.innerText)).includes("= 1 h 30") && (await app.$eval("#breeds", (e) => e.innerText)).includes("= 30 min"));
  check("the preview says how long the chosen breed takes", await (async () => { await app.select("#pv-breed", "shiba-inu"); await app.waitForFunction(() => document.querySelector("#preview")?.innerText.includes("2 h"), { timeout: 5000 }); return true; })());
  await app.click("#add-breed"); await app.keyboard.type("Jack Russell Terrier");
  await app.evaluate(() => { const f = [...document.querySelectorAll("#breeds > fieldset")].at(-1); const m = f.querySelector('[id$="-min"]'); m.value = "45"; m.dispatchEvent(new Event("input")); });
  await app.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Salva gli orari")).click());
  await app.waitForFunction(() => document.body.innerText.includes("Orari salvati"), { timeout: 5000 });
  const saved = await rpc(app, "getAvailabilitySettings");
  check("a new breed is saved with its own id and time", saved.breeds.some((b) => b.id === "jack-russell-terrier" && b.minutes === 45));
  check("the list is kept sorted by name", saved.breeds.map((b) => b.name).join("|") === [...saved.breeds.map((b) => b.name)].sort((a, b) => a.localeCompare(b, "it")).join("|"));
  await app.evaluate(() => { const f = [...document.querySelectorAll("#breeds > fieldset")].find((x) => x.querySelector('[id$="-name"]').value === "Jack Russell Terrier"); f.querySelector('[id$="-min"]').value = "3"; });
  await app.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Salva gli orari")).click());
  await app.waitForFunction(() => document.querySelector("#status")?.innerText.length > 0, { timeout: 5000 }).catch(() => {});
  check("a time under 5 minutes is refused (by the browser or the server), nothing saved", (await rpc(app, "getAvailabilitySettings")).breeds.find((b) => b.id === "jack-russell-terrier").minutes === 45);
  await app.reload(); await app.waitForSelector("#breeds > fieldset"); await app.evaluate(() => { document.querySelector("#breeds-fold").open = true; });

  /* ---- 2. the client chooses one of those ---- */
  const a = await page(); await a.goto(`${B}/prenota/`); await ready(a);
  const options = await a.$$eval("#razza-scelta option", (o) => o.map((x) => [x.value, x.textContent]));
  check("the client sees HER breeds, and 'other'", options.some((o) => o[1] === "Shiba Inu") && options.some((o) => o[1] === "Chihuahua") && options.some((o) => o[1] === "Jack Russell Terrier") && options.at(-1)[0] === "__altra", options.length + " options");
  check("the text box for the breed is hidden until 'other'", await a.$eval("#razza-field", (e) => e.hidden));
  check("without a choice the base duration applies", (await calText(a)).includes("Durata prevista: 1 h 30 min"));
  const dates = await enabled(a); const day = dates[Math.min(3, dates.length - 1)]; // near the end of a month fewer days are left in the first month shown
  await chooseBreed(a, "chihuahua"); const tChi = await timesOn(a, day);
  check("chihuahua → 30 min, and the page says so", (await calText(a)).includes("Durata prevista: 30 min"));
  await chooseBreed(a, "shiba-inu"); const tShi = await timesOn(a, day);
  check("shiba → 2 h", (await calText(a)).includes("Durata prevista: 2 h"));
  check("a short breed gets more times than a long one on the same day", tChi.length > tShi.length && tShi.length > 0, `chihuahua ${tChi.length} vs shiba ${tShi.length}`);
  check("breed id and name are written into the form", (await a.$eval('input[name="razza_id"]', (e) => e.value)) === "shiba-inu" && (await a.$eval("#razza", (e) => e.value)) === "Shiba Inu");
  await a.evaluate(() => document.querySelectorAll('input[name="slot-choice"]')[1].click());
  const slot = await a.$eval('input[name="slot"]', (e) => e.value);
  await chooseBreed(a, "chihuahua");
  check("changing the breed keeps the time if it still fits", (await a.$eval('input[name="slot"]', (e) => e.value)) === slot);
  await chooseBreed(a, "shiba-inu");

  /* ---- 3. send it; Annina sees the breed and the right length ---- */
  await fillBasics(a, "Cliente Shiba"); await send(a);
  check("the request goes through", new URL(a.url()).pathname === "/grazie/");
  const inbox = await rpc(app, "listInbox"); const req = inbox.find((r) => r.payload.nome === "Cliente Shiba");
  check("stored with the breed name and id", req.payload.razza === "Shiba Inu" && req.payload.razza_id === "shiba-inu", `${req.payload.razza} / ${req.payload.razza_id}`);
  await app.bringToFront(); await app.goto(`${B}/app/richieste/`); await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Cliente Shiba"), { timeout: 5000 });
  const preset = await app.$eval('#inbox select[id^="dur-"]', (s) => [s.value, s.options[s.selectedIndex].text]);
  check("her confirm form is prefilled with the breed's time", preset[0] === "120" && preset[1].includes("il tempo per questa razza"), preset.join(" | "));

  /* ---- 4. the hold lasts as long as that breed ---- */
  const c = await page(); await c.goto(`${B}/prenota/`); await ready(c); await chooseBreed(c, "chihuahua");
  const held = new Date(slot).getTime(), heldEnd = held + 120 * 60000;
  const offered = await c.evaluate(async (d) => { const r = await (await fetch(`/functions/v1/availability?from=${d}&to=${d}&breed=chihuahua`)).json(); return (r.days[d] ?? []).map((s) => s.s); }, day);
  const overlaps = offered.filter((s) => { const st = Date.parse(s), en = st + 30 * 60000; return st < heldEnd + 15 * 60000 && en + 15 * 60000 > held; });
  check("another visitor is offered nothing that overlaps the held Shiba time (2 h + pause)", overlaps.length === 0, `${offered.length} offered, ${overlaps.length} overlapping`);

  /* ---- 5. 'other breed' ---- */
  const o = await page(); await o.goto(`${B}/prenota/`); await ready(o); await chooseBreed(o, "__altra");
  check("'other' shows the text box and uses the base time", !(await o.$eval("#razza-field", (e) => e.hidden)) && (await calText(o)).includes("Durata prevista: 1 h 30 min"));
  await o.type("#razza", "Meticcio"); const open = await enabled(o), d2 = open[Math.min(5, open.length - 1)]; await timesOn(o, d2); await o.evaluate(() => document.querySelectorAll('input[name="slot-choice"]')[0].click());
  await fillBasics(o, "Cliente Altro"); await send(o);
  const other = (await rpc(app, "listInbox")).find((r) => r.payload.nome === "Cliente Altro");
  check("stored as typed, with no breed id", other.payload.razza === "Meticcio" && other.payload.razza_id === "");

  /* ---- 6. without JavaScript the breed is just a text box ---- */
  const nj = await page(); await nj.setJavaScriptEnabled(false); await nj.goto(`${B}/prenota/`);
  check("no JS: a plain text box with suggestions, no select", (await nj.$("#razza-scelta")) === null && await nj.$eval("#razza-field", (e) => !e.hidden) && (await nj.$$("#razze-comuni option")).length > 60);
  await nj.type("#nome", "Senza JS"); await nj.type("#telefono", "1"); await nj.type("#email", "nojs@example.com"); await nj.type("#cane", "Rex"); await nj.type("#razza", "Cirneco"); await nj.type("#giorni", "sabato");
  await Promise.all([nj.waitForNavigation(), nj.click("button[type=submit]")]);
  const njReq = (await rpc(app, "listInbox")).find((r) => r.payload.nome === "Senza JS");
  check("no-JS request stored, breed as text, default duration", njReq.payload.razza === "Cirneco" && njReq.payload.razza_id === "");

  /* ---- 7. a forged breed id cannot break anything (read the redirect from the SERVER side: a browser hides it) ---- */
  const post = async (razza_id, who) => (await fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual",
    body: new URLSearchParams({ nome: who, telefono: "1", email: `${who}@example.com`, cane: "X", slot, razza_id }) })).headers.get("location");
  check("a malformed breed id is refused", String(await post("../../etc", "Forged")).endsWith("/prenota/#errore"));
  const unknown = String(await post("razza-inventata", "Unknown"));
  check("an unknown breed id is handled as 'other' (base duration), never a crash", /\/prenota\/#orario$|\/grazie\/$/.test(unknown), unknown);
} catch (e) { check("script completed without exception", false, String(e).slice(0, 500)); }
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close(); server.kill(); console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
