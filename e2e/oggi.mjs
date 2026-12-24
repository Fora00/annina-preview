// Oggi is the one page to start from (2026-12-23, plan/FEEDBACK-MANUEL.md Phase 2, points 3 and 6):
//   the waiting requests are answered there, the oldest three first; the client's message is in view;
//   an answered one stays until she leaves, with the WhatsApp text; the agenda below follows.
//   Orari: rules folded under "Avanzate"; "Aggiungi le feste" closes the national holidays once.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const PORT = 4610;
const B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));

const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && errors.push(m.text()));

const rpc = async (method, ...args) => (await (await fetch(`${B}/__mock/rpc/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) })).json()).result;
const book = (cane, extra = {}) => fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual",
  body: new URLSearchParams({ nome: "Giulia Rossi", telefono: "333 123 4567", email: "giulia@example.com", cane, giorni: "sabato", ...extra }) });
const waitText = (t) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 5000 }, t);
const cards = () => page.$$eval("#open-requests li", (l) => l.map((x) => x.querySelector("strong").textContent));
const inCard = (dog, label) => page.evaluate((dog, label) => {
  const li = [...document.querySelectorAll("#open-requests li")].find((x) => x.querySelector("strong").textContent.includes(dog));
  const b = [...li.querySelectorAll("button, summary")].find((x) => x.textContent.trim().startsWith(label) && x.checkVisibility());
  if (!b) return false; b.click(); return true;
}, dog, label);
const badge = () => page.$eval('[data-badge-for="richieste"]', (e) => (e.hidden ? "" : e.textContent));
const shots = process.env.SHOTS;

try {
  for (const [dog, extra] of [["Uno", { messaggio: "Ha paura del phon" }], ["Due", {}], ["Tre", {}], ["Quattro", {}]]) { await book(dog, extra); await new Promise((r) => setTimeout(r, 15)); }
  check("four requests are waiting", (await rpc("countOpenInbox")) === 4);

  await page.goto(`${B}/app/`);
  await waitText("Da rispondere (4)");
  check("the oldest three are shown, in order", (await cards()).join() === "Prenotazione · Uno,Prenotazione · Due,Prenotazione · Tre", (await cards()).join());
  check("the rest is one tap away", (await page.evaluate(() => document.body.innerText)).includes("Vedi tutte le 4 richieste"));
  check("the client's message is in view, the other details are folded", await page.evaluate(() => {
    const li = document.querySelector("#open-requests li");
    return li.innerText.includes("Ha paura del phon") && ![...li.querySelectorAll("dt")].some((x) => x.checkVisibility());
  }));
  check("requests come before today's agenda", await page.evaluate(() => document.querySelector("#open-requests").getBoundingClientRect().top < document.querySelector("#today").getBoundingClientRect().top));
  check("no sideways scrolling at 390 px", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (shots) await page.screenshot({ path: `${shots}/oggi.png`, fullPage: true });

  check("no day chosen: the preferred days are in view and the form is folded", await page.evaluate(() => {
    const li = document.querySelector("#open-requests li");
    return li.innerText.includes("Giorni preferiti: sabato") && !li.querySelector("input[type=datetime-local]").checkVisibility();
  }));
  await inCard("Uno", "Accetta");
  check("then Accetta asks for the day before accepting anything", (await rpc("countOpenInbox")) === 4 && await page.evaluate(() => document.activeElement?.type === "datetime-local"));

  /* accept for today: the message is ready and the agenda below shows it */
  const at = new Date(); at.setHours(12, 0, 0, 0);
  await page.evaluate((v) => { const e = document.querySelector("#open-requests li input[type=datetime-local]"); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); },
    `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}T12:00`);
  check("Accetta is there", await inCard("Uno", "Accetta"));
  await waitText("Da rispondere (3)");
  check("she is still on Oggi", new URL(page.url()).pathname === "/app/");
  check("the accepted one stays, with the message ready", (await cards())[0].includes("Uno") && await page.evaluate(() => [...document.querySelectorAll("#open-requests a")].some((a) => a.textContent === "Avvisa su WhatsApp" && decodeURIComponent(a.href).includes("Uno"))));
  await page.waitForFunction(() => document.querySelector("#today").innerText.includes("Uno"), { timeout: 5000 });
  check("today's agenda follows", true);
  check("the number on Richieste follows", (await badge()) === "3", await badge());

  /* a second answer must not lose the first message */
  await inCard("Due", "Rifiuta…"); await inCard("Due", "Rifiuta la richiesta");
  await waitText("Da rispondere (2)");
  const ready = await page.$$eval("#open-requests a", (l) => l.filter((a) => a.textContent === "Avvisa su WhatsApp").map((a) => decodeURIComponent(a.href)));
  check("both clients can still be told", ready.length === 2 && ready.some((t) => t.includes("confermato")) && ready.some((t) => t.includes("purtroppo")), String(ready.length));
  await page.reload(); await waitText("Da rispondere (2)");
  check("next time, only the waiting ones", (await cards()).length === 2, (await cards()).join());

  /* Orari */
  await page.goto(`${B}/app/orari/`);
  await page.waitForSelector("#closures li");
  check("the rules are folded; each day is one readable line", await page.evaluate(() => !document.querySelector("#bufferMin").checkVisibility() && document.querySelector("[data-day=\"2\"] .peek").checkVisibility() && document.querySelector("[data-day=\"2\"] .peek").textContent.includes("09:00")));
  await page.evaluate(() => { document.querySelector("#capacity").value = "0"; document.querySelector("#settings button[type=submit]").click(); });
  check("a wrong rule opens its section instead of failing silently", await page.$eval("#bufferMin", (e) => e.checkVisibility()));
  const closures = await rpc("listClosures");
  check("the demo starts with the 13 holidays closed", closures.length === 13 && closures.some((c) => c.note === "Natale"), String(closures.length));
  await page.click("#add-holidays"); await waitText("ci sono già");
  check("a second time adds nothing", (await rpc("listClosures")).length === 13);
  for (const c of closures) await rpc("deleteClosure", c.id);
  await page.click("#add-holidays"); await waitText("Aggiunte 13 feste");
  check("from none, one tap adds them all", (await rpc("listClosures")).length === 13);
  const from = new Date().toISOString().slice(0, 10), to = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  const days = Object.keys((await (await fetch(`${B}/functions/v1/availability?from=${from}&to=${to}`)).json()).days);
  check("the public calendar offers none of them", days.length > 0 && !closures.some((c) => days.includes(c.starts_on)), `${days.length} days`);
  if (shots) await page.screenshot({ path: `${shots}/orari.png`, fullPage: true });
  check("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  check("test ran to the end", false, String(e));
} finally {
  await browser.close();
  server.kill();
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
