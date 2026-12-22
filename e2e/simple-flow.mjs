// Annina's simplified daily flow (2026-12-17, plan/FEEDBACK-MANUEL.md Phase 2):
//   a request is two buttons (Accetta / Rifiuta…) with the details folded away;
//   after Accetta she stays on the list and gets the WhatsApp confirmation already written;
//   Oggi shows "Da sapere" on today's dogs; "Fatto" asks one line, which becomes the "Ultima volta" note;
//   four tabs, Orari reached from Altro.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const PORT = 4600; // its own: 4520 is breeds.mjs
const B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));

const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.bringToFront();
await page.setViewport({ width: 420, height: 900 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && errors.push(m.text()));

const body = () => page.evaluate(() => document.body.innerText);
/** Click the first VISIBLE element whose text starts with `text` (folded <details> content does not count). */
const click = (sel, text) => page.evaluate((sel, text) => {
  const e = [...document.querySelectorAll(sel)].find((n) => n.textContent.trim().startsWith(text) && n.checkVisibility());
  if (!e) return false; e.click(); return true;
}, sel, text);
const visible = (sel, text) => page.evaluate((sel, text) =>
  [...document.querySelectorAll(sel)].some((n) => n.textContent.trim().startsWith(text) && n.checkVisibility()), sel, text);
const rpc = (method, ...args) => page.evaluate(async (method, args) => {
  const r = await fetch(`/__mock/rpc/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) });
  return (await r.json()).result;
}, method, args);
const todayAt = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
const localInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

try {
  /* 1. a client books from the calendar */
  await page.goto(`${B}/prenota/`);
  await page.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });
  await page.type("#nome", "Giulia Rossi");
  await page.type("#telefono", "333 123 4567");
  await page.type("#cane", "Pluto");
  await page.type("#email", "giulia@example.com");
  await page.evaluate(() => document.querySelector("#booking-calendar button[data-date]").click());
  await page.waitForSelector('input[name="slot-choice"]');
  await page.evaluate(() => document.querySelector('input[name="slot-choice"]').click());
  await Promise.all([page.waitForNavigation(), page.click("button[type=submit]")]);
  check("booking sent", new URL(page.url()).pathname === "/grazie/", page.url());

  /* 2. the request is a sentence and two buttons */
  await page.goto(`${B}/app/richieste/`);
  await page.waitForFunction(() => document.body.innerText.includes("Prenotazione · Pluto"), { timeout: 5000 });
  check("'Accetta' is visible", await visible("button", "Accetta"));
  check("'Rifiuta…' is visible", await visible("button", "Rifiuta…"));
  check("the day/time field is folded away when the client picked a slot", !(await page.evaluate(() => [...document.querySelectorAll("input[type=datetime-local]")].some((n) => n.checkVisibility()))));
  check("'Ho già risposto in un altro modo' is not up front", !(await visible("button", "Ho già risposto")));
  const summary = await body();
  check("the summary says it will be a new record", summary.includes("nuova scheda"));
  check("the old 'Conferma e crea scheda' is gone", !summary.includes("Conferma e crea scheda"));

  /* 3. she moves it to today (to see it on Oggi) and accepts */
  await click("summary", "Cambia");
  const at = todayAt(12);
  await page.evaluate((v) => { const e = document.querySelector("input[type=datetime-local]"); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, localInput(at));
  check("the summary follows the change", (await body()).includes("alle 12:00"));
  await click("button", "Accetta");
  await page.waitForFunction(() => document.body.innerText.includes("Manca solo l'avviso al cliente"), { timeout: 5000 });
  check("after Accetta she stays on Richieste", new URL(page.url()).pathname === "/app/richieste/");
  const wa = await page.evaluate(() => [...document.querySelectorAll("a")].find((a) => a.textContent.trim() === "Avvisa su WhatsApp")?.href ?? "");
  const waText = decodeURIComponent(wa.split("text=")[1] ?? "");
  check("WhatsApp goes to the client's number", wa.startsWith("https://wa.me/393331234567"), wa.slice(0, 40));
  check("the message confirms dog, day and time", waText.includes("confermato") && waText.includes("Pluto") && waText.includes("12:00"), waText);
  check("a dog without consent gets the link to /scheda/", waText.includes(`${B}/scheda/`), waText);
  check("'Apri la scheda' is offered", await visible("a", "Apri la scheda"));

  /* 4. Oggi: "Da sapere", then "Fatto" with a note */
  await page.goto(`${B}/app/`);
  await page.waitForFunction(() => document.body.innerText.includes("Pluto"), { timeout: 5000 });
  check("Da sapere on today's dog says the consent is missing", (await body()).includes("Manca il consenso firmato"));
  await page.evaluate(() => {
    const card = [...document.querySelectorAll("#today li")].find((li) => li.innerText.includes("Pluto"));
    [...card.querySelectorAll("button")].find((b) => b.textContent === "Fatto").click();
  });
  await page.waitForFunction(() => [...document.querySelectorAll("#today textarea")].some((t) => t.checkVisibility()), { timeout: 3000 });
  await page.type("#today textarea:not([hidden])", "shampoo dermatologico, agitato col phon");
  await click("button", "Segna come fatto");
  await page.waitForFunction(() => document.querySelector("#status")?.textContent.includes("nota salvata"), { timeout: 5000 });
  check("Fatto with a note says the note is saved", true);
  const appts = await rpc("listAppointments", todayAt(0).toISOString(), new Date(todayAt(0).getTime() + 86_400_000).toISOString());
  const pluto = appts.find((a) => a.dog_name === "Pluto");
  check("the appointment is done", pluto?.status === "done", pluto?.status);

  /* 5. the next appointment shows the note as "Ultima volta" */
  await rpc("createAppointment", pluto.dog_id, todayAt(16).toISOString(), 60, null);
  await page.reload();
  await page.waitForFunction(() => document.body.innerText.includes("Ultima volta"), { timeout: 5000 }).catch(() => {});
  const oggi = await body();
  check("next time, 'Ultima volta' shows the note", oggi.includes("Ultima volta") && oggi.includes("shampoo dermatologico"));

  /* 6. Fatto without a note writes no visit */
  const before = (await rpc("getDog", pluto.dog_id)).visits.length;
  await page.evaluate(() => {
    const card = [...document.querySelectorAll("#today li")].find((li) => li.innerText.includes("Pluto") && [...li.querySelectorAll("button")].some((b) => b.textContent === "Fatto"));
    [...card.querySelectorAll("button")].find((b) => b.textContent === "Fatto").click();
  });
  await click("button", "Segna come fatto");
  await page.waitForFunction(() => /Pluto: fatto\.$/.test(document.querySelector("#status")?.textContent ?? ""), { timeout: 5000 });
  check("Fatto with no note adds no visit", (await rpc("getDog", pluto.dog_id)).visits.length === before);

  /* 7. four tabs; Orari from Altro */
  const tabs = await page.evaluate(() => [...document.querySelectorAll("nav a")].map((a) => a.textContent.trim()).filter(Boolean));
  check("no Orari tab", !tabs.some((t) => t.includes("Orari")), tabs.join(", "));
  await page.goto(`${B}/app/impostazioni/`);
  check("Altro links to Orari", await visible("a", "Apri gli orari"));

  /* 8. new dog: the long fields are folded */
  await page.goto(`${B}/app/cani/nuovo/`);
  check("new dog: email folded away", !(await page.$eval("#f-owner_email", (e) => e.checkVisibility())));
  check("new dog: paper consent folded away", !(await page.$eval("#f-paper", (e) => e.checkVisibility())));
  check("new dog: name, breed, owner, phone up front", await page.evaluate(() => ["#f-name", "#f-breed", "#f-owner_name", "#f-owner_phone"].every((s) => document.querySelector(s).checkVisibility())));

  check("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  check("test ran to the end", false, String(e));
} finally {
  await browser.close();
  server.kill();
}
const passed = results.filter(Boolean).length;
console.log(`${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
