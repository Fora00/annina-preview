// Annina's daily work in the app, on a phone-sized screen: add a dog by hand, book it, get warned about
// overlaps, move and cancel appointments (with confirmation), and use Impostazioni (calendar feed, its
// privacy, changing the link, the backup). Everything is checked in the data too, not only on screen.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4580, B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes(`localhost:${PORT}`); i++) await new Promise((r) => setTimeout(r, 300));

const out = [];
const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
// 400s the test provokes ON PURPOSE are announced first; any other 4xx/5xx is an error.
let refusals = 0;
const expectRefusal = () => { refusals++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 900 });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => {
  if (r.status() < 400) return;
  if (r.status() === 400 && r.url().includes("/__mock/rpc/") && refusals > 0) { refusals--; return; }
  errors.push(`${r.status()} ${r.url()}`);
});
// The app logs a failed action to the console as well as on the page; the one this test provokes is announced.
let consoleExpected = 0;
const expectConsoleError = () => { consoleExpected++; };
page.on("console", (m) => {
  if (m.type() !== "error" || m.text().includes("Failed to load resource")) return;
  if (consoleExpected > 0 && m.text().includes("Scrivi anche il nome del proprietario")) { consoleExpected--; return; }
  errors.push(m.text());
});
const dl = mkdtempSync(join(tmpdir(), "annina-dl-"));
await (await page.createCDPSession()).send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dl });

const rpc = (m, ...a) => page.evaluate(async (m, a) => {
  const res = await fetch(`/__mock/rpc/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args: a }) });
  const body = await res.json();
  return res.ok ? body.result : { __error: body.error };
}, m, a);
const body = () => page.evaluate(() => document.body.innerText);
const status = () => page.$eval("#status", (e) => e.innerText).catch(() => "");
const setVal = (sel, v) => page.evaluate((sel, v) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, sel, v);
const clickIn = (scope, label) => page.evaluate((scope, label) => {
  const root = document.querySelector(scope) ?? document;
  const el = [...root.querySelectorAll("button, a")].find((e) => e.textContent.trim().startsWith(label) && !e.closest("[hidden]"));
  if (!el) return false; el.click(); return true;
}, scope, label);
const clickCard = (who, label) => page.evaluate((who, label) => {
  const li = [...document.querySelectorAll("li.appt")].find((x) => x.textContent.includes(who));
  const el = li && [...li.querySelectorAll("button, a")].find((e) => e.textContent.trim().startsWith(label));
  if (!el) return false; el.click(); return true;
}, who, label);
const cardText = (who) => page.evaluate((who) => [...document.querySelectorAll("li.appt")].find((x) => x.textContent.includes(who))?.innerText ?? null, who);
const dialogOpen = () => page.$eval("dialog.sheet[open]", (d) => d.innerText).catch(() => null);
const answer = async (value) => { await page.evaluate((v) => document.querySelector(`dialog.sheet[open] button[value=${v}]`).click(), value); await wait(300); };
const tomorrowAt = (h, m = 0) => { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(h, m, 0, 0); return t; };
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const appts = async () => (await rpc("listAppointments", new Date(Date.now() - 864e5).toISOString(), new Date(Date.now() + 30 * 864e5).toISOString()));

try {
  /* 1 — the shell */
  await page.goto(`${B}/app/`);
  await page.waitForFunction(() => document.body.innerText.includes("Nessuna richiesta in attesa"), { timeout: 8000 });
  const tabs = await page.$$eval(".app-nav a .label", (a) => a.map((x) => x.textContent.trim()));
  check("four sections: Oggi, Cani, Richieste, Altro (Orari is inside Altro)", tabs.join(",") === "Oggi,Cani,Richieste,Altro", tabs.join(","));
  const bar = await page.evaluate(() => { scrollTo(0, 600); const h = document.querySelector(".app-header"); const a = document.querySelector(".app-nav").getBoundingClientRect(); const o = { pos: getComputedStyle(h).position, scrolled: scrollY > 0, top: Math.round(h.getBoundingClientRect().top), navBottom: Math.round(a.bottom) }; scrollTo(0, 0); return o; });
  check("on a phone the site-like header stays at the top with the sections in it", bar.pos === "sticky" && bar.top === 0 && bar.navBottom < 130 && (await page.$(".tabbar")) === null, JSON.stringify(bar));
  const target = await page.$$eval(".app-nav a", (a) => Math.min(...a.map((x) => x.getBoundingClientRect().height)));
  check("section links are at least 44 px tall", target >= 44, String(target));
  check("no sideways scrolling at 420 px", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check("the date is shown above the title", /\d/.test(await page.$eval("#eyebrow", (e) => e.innerText)));
  check("the seeded appointment is in the next days", (await body()).includes("Birillo (prova)"));
  await page.setViewport({ width: 1100, height: 800 });
  const wide = await page.evaluate(() => { const t = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return Math.round(r.top + r.height / 2); }; return { brand: t(".app-brand"), nav: t(".app-nav") }; });
  check("on a wide screen logo and sections share one row", Math.abs(wide.brand - wide.nav) <= 2, JSON.stringify(wide));
  await page.setViewport({ width: 420, height: 900 });

  /* 2 — a new dog by hand */
  const dogsBefore = (await rpc("listDogs", "")).length;
  await page.goto(`${B}/app/cani/nuovo/?next=appuntamento`);
  await page.waitForSelector("#breeds option", { timeout: 5000 });
  await page.type("#f-name", "Pallina");
  await page.type("#f-breed", "Chihuahua");
  await page.type("#f-owner_phone", "333 777 8888");
  expectRefusal();
  expectConsoleError();
  await clickIn("#new-dog", "Crea cane");
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.includes("nome del proprietario"), { timeout: 5000 });
  check("a phone number without the owner's name is refused, in Italian", (await status()).includes("Scrivi anche il nome del proprietario"));
  check("and nothing was created", (await rpc("listDogs", "")).length === dogsBefore);
  await page.type("#f-owner_name", "Rita Bianchi");
  await page.click("#new-dog details > summary"); // the paper consent is among the folded extra details
  await page.type("#f-paper", "Rita Bianchi");
  await Promise.all([page.waitForFunction(() => location.pathname.endsWith("/appuntamenti/nuovo/"), { timeout: 5000 }), clickIn("#new-dog", "Crea cane")]);
  const created = (await rpc("listDogs", "")).find((d) => d.name === "Pallina");
  check("the dog exists with owner and a paper consent", !!created && created.owner_name === "Rita Bianchi" && created.has_consent === true);
  const full = await rpc("getDog", created.id);
  check("owner phone saved; consent is marked as paper", full.owner.phone === "333 777 8888" && full.consents[0].source === "paper");
  check("back at 'new appointment' with the dog already chosen", new URL(page.url()).searchParams.get("dog") === created.id);

  /* 3 — a new appointment, with the overlap warning */
  await page.waitForFunction(() => document.querySelector("#n-dog").value.includes("Pallina"), { timeout: 5000 });
  check("her time for a Chihuahua (30 min) is pre-selected and explained", (await page.$eval("#n-dur", (e) => e.value)) === "30" && (await page.$eval("#dur-hint", (e) => e.innerText)).includes("30 min"));
  await setVal("#n-when", local(tomorrowAt(10, 30))); // Birillo is 10:00–11:30 tomorrow
  await page.waitForFunction(() => !document.querySelector("#conflict").hidden, { timeout: 5000 });
  check("an overlap is announced before saving", (await page.$eval("#conflict", (e) => e.innerText)).includes("Birillo (prova)"));
  const n0 = (await appts()).length;
  await clickIn("#new-appt", "Aggiungi all'agenda");
  await wait(500);
  const dlg = await dialogOpen();
  check("saving it anyway asks first", !!dlg && dlg.includes("si sovrappone"), String(dlg).slice(0, 80));
  await answer("no");
  check("'Torna indietro' stores nothing", (await appts()).length === n0 && new URL(page.url()).pathname.endsWith("/appuntamenti/nuovo/"));
  await setVal("#n-when", local(tomorrowAt(14)));
  await page.waitForFunction(() => document.querySelector("#conflict").hidden, { timeout: 5000 });
  check("a free time clears the warning", true);
  await Promise.all([page.waitForFunction(() => location.pathname === "/app/", { timeout: 5000 }), clickIn("#new-appt", "Aggiungi all'agenda")]);
  await page.waitForFunction(() => document.body.innerText.includes("Pallina"), { timeout: 5000 });
  check("lands on Oggi with a confirmation", (await status()).includes("Appuntamento aggiunto"));
  const pallina = (await appts()).find((a) => a.dog_name === "Pallina");
  check("stored: 30 minutes, 14:00 tomorrow", pallina?.duration_min === 30 && new Date(pallina.starts_at).getHours() === 14);
  check("the card shows the time and the length", /14:00/.test((await cardText("Pallina")) ?? "") && /30 min/.test((await cardText("Pallina")) ?? ""));

  /* a dog already on file is one tap away; a new one keeps the name already typed */
  const agenda = page.url();
  await page.goto(`${B}/app/appuntamenti/nuovo/`); await page.waitForSelector("#dog-picks button");
  await page.type("#n-dog", "palli");
  check("typing part of a name leaves the matching dog to tap", (await page.$$eval("#dog-picks button", (l) => l.map((x) => x.textContent))).join().startsWith("Pallina (Rita Bianchi)"));
  await page.click("#dog-picks button");
  check("one tap chooses it, with its usual time, and closes the list", (await page.$eval("#n-dog", (e) => e.value)).startsWith("Pallina") && (await page.$eval("#n-dur", (e) => e.value)) === "30" && (await page.$$("#dog-picks button")).length === 0);
  await page.$eval("#n-dog", (e) => { e.value = ""; }); await page.type("#n-dog", "Zorro");
  await Promise.all([page.waitForNavigation(), page.click("#new-dog-link")]);
  await page.waitForFunction(() => document.querySelector("#f-name").value === "Zorro", { timeout: 5000 });
  check("a dog that is not there: the new record starts with the typed name", true);
  await page.goto(agenda); await page.waitForFunction(() => document.body.innerText.includes("Pallina"), { timeout: 5000 });

  /* 4 — move it */
  check("a call link and a WhatsApp link are on the card", await page.evaluate(() => { const li = [...document.querySelectorAll("li.appt")].find((x) => x.textContent.includes("Pallina")); return !!li.querySelector('a[href="tel:3337778888"]') && !!li.querySelector('a[href^="https://wa.me/393337778888"]'); }));
  await clickCard("Pallina", "Sposta");
  await page.waitForSelector("li.appt form:not([hidden])", { timeout: 3000 });
  const whenSel = "li.appt form:not([hidden]) input[type=datetime-local]";
  await setVal(whenSel, local(tomorrowAt(10, 30)));
  await page.evaluate(() => [...document.querySelectorAll("li.appt form:not([hidden]) button")].find((b) => b.textContent === "Salva").click());
  await wait(500);
  check("moving onto another dog warns first", ((await dialogOpen()) ?? "").includes("si sovrappone"));
  await answer("no");
  check("declining the warning changes nothing", new Date((await appts()).find((a) => a.dog_name === "Pallina").starts_at).getHours() === 14);
  await setVal(whenSel, local(tomorrowAt(16)));
  await page.evaluate(() => [...document.querySelectorAll("li.appt form:not([hidden]) button")].find((b) => b.textContent === "Salva").click());
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.includes("spostato"), { timeout: 5000 });
  check("moved to 16:00, with a reminder to tell the client", new Date((await appts()).find((a) => a.dog_name === "Pallina").starts_at).getHours() === 16 && (await status()).includes("avvisare il cliente"));
  check("the move did not move the OTHER dog", new Date((await appts()).find((a) => a.dog_name === "Birillo (prova)").starts_at).getHours() === 10);

  /* 5 — cancel it */
  await clickCard("Pallina", "Annulla");
  await wait(400);
  check("cancelling asks, and says the client is not notified", ((await dialogOpen()) ?? "").includes("non riceve nessun avviso"));
  await answer("no");
  check("'No, tienilo' keeps it", (await appts()).some((a) => a.dog_name === "Pallina"));
  await clickCard("Pallina", "Annulla");
  await wait(400);
  await answer("yes");
  await page.waitForFunction(() => ![...document.querySelectorAll("li.appt")].some((x) => x.textContent.includes("Pallina")), { timeout: 5000 });
  check("confirmed: it leaves the agenda, and the data says cancelled", !(await appts()).some((a) => a.dog_name === "Pallina") && (await rpc("getDog", created.id)).appointments[0].status === "cancelled");

  /* 5b — what the server refuses, whatever the page does */
  expectRefusal(); expectRefusal(); expectRefusal(); expectRefusal();
  const soon = tomorrowAt(18).toISOString();
  check("a cancelled appointment cannot be moved", /già concluso/.test((await rpc("rescheduleAppointment", pallina.id, soon, 30, null)).__error ?? ""));
  const live = (await appts()).find((a) => a.dog_name === "Birillo (prova)");
  check("a nonsense date is refused", /giorno e l'ora/.test((await rpc("rescheduleAppointment", live.id, "boh", 30, null)).__error ?? ""));
  check("a 2-minute or 20-hour length is refused", /durata/.test((await rpc("rescheduleAppointment", live.id, soon, 2, null)).__error ?? "") && /durata/.test((await rpc("rescheduleAppointment", live.id, soon, 1200, null)).__error ?? ""));
  check("and none of that moved the real appointment", (await appts()).find((a) => a.id === live.id).starts_at === live.starts_at);

  /* 6 — the dog page */
  const birillo = (await rpc("listDogs", "birillo"))[0];
  await page.goto(`${B}/app/cani/scheda/?id=${birillo.id}`);
  await page.waitForSelector("li.appt", { timeout: 5000 });
  check("the dog page has 'Fissa appuntamento' for this dog", await page.evaluate((id) => !!document.querySelector(`a[href*="appuntamenti/nuovo/?dog=${id}"]`), birillo.id));
  check("and the owner can be called from it", await page.evaluate(() => !!document.querySelector('a[href="tel:3400000001"]')));
  check("its appointment can be moved or cancelled from here too", await page.evaluate(() => { const li = document.querySelector("li.appt"); const t = [...li.querySelectorAll("button")].map((b) => b.textContent); return t.includes("Sposta") && t.includes("Annulla"); }));

  /* 7 — Impostazioni */
  await page.goto(`${B}/app/impostazioni/`);
  await page.waitForFunction(() => document.querySelector("#ics-url").value.includes("token="), { timeout: 5000 });
  const url1 = await page.$eval("#ics-url", (e) => e.value);
  check("the feed address is on this server, with a token", url1.startsWith(`${B}/functions/v1/ics?token=`) && /token=[0-9a-f]{48}$/.test(url1), url1);
  check("'Aggiungi al calendario' uses webcal://", (await page.$eval("#ics-open", (a) => a.href)).startsWith("webcal:"));
  check("the install section says something useful", !(await page.$eval("#install-text", (e) => e.innerText)).includes("Controllo"));
  const feed = await fetch(url1);
  const ics = await feed.text();
  check("the feed is text/calendar", feed.status === 200 && (feed.headers.get("content-type") ?? "").startsWith("text/calendar"));
  check("it lists the dog with its owner", ics.includes("SUMMARY:Birillo (prova) (Famiglia Esempio)"));
  check("it holds NO health notes and no phone numbers", !/Pelle sensibile|soffio|340 000|Shampoo/.test(ics));
  check("a cancelled appointment is not in it", !ics.includes("Pallina"));
  check("a wrong or missing token is a 404, not a hint", (await fetch(`${B}/functions/v1/ics?token=nope`)).status === 404 && (await fetch(`${B}/functions/v1/ics`)).status === 404);
  await clickIn("body", "Cambia indirizzo");
  await wait(400);
  check("changing the address asks first and says what breaks", ((await dialogOpen()) ?? "").includes("smette di funzionare"));
  await answer("no");
  check("'No' keeps the old address working", (await fetch(url1)).status === 200);
  await clickIn("body", "Cambia indirizzo");
  await wait(400);
  await answer("yes");
  await page.waitForFunction((u) => document.querySelector("#ics-url").value !== u, { timeout: 5000 }, url1);
  const url2 = await page.$eval("#ics-url", (e) => e.value);
  check("a new address is shown and the old one is dead", url2 !== url1 && (await fetch(url1)).status === 404 && (await fetch(url2)).status === 200);
  await clickIn("body", "Scarica i dati");
  let file;
  for (let i = 0; i < 30 && !(file = readdirSync(dl).find((f) => f.endsWith(".json"))); i++) await wait(200);
  const backup = file ? JSON.parse(readFileSync(join(dl, file), "utf8")) : null;
  check("the backup downloads as JSON with her dogs and appointments", !!backup && backup.dogs.length >= 3 && backup.appointments.length >= 2 && /^baubau-dati-\d{4}-\d{2}-\d{2}\.json$/.test(file ?? ""), file);
  check("the backup does NOT contain the calendar secret", !JSON.stringify(backup).includes(url2.split("token=")[1]));
  check("demo mode explains there is no login", (await body()).includes("non serve accedere"));
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 400));
  console.log("  at:", page.url().replace(B, ""), "| status:", JSON.stringify(await status()), "| page:", JSON.stringify((await body()).slice(0, 400)));
}
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server.kill();
console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
