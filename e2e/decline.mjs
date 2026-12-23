// Annina can DECLINE a request (a booking or a first-visit form): the time it was holding is free
// again, nothing is created, the history says "rifiutata" with her note, and she can tell the
// client on WhatsApp with the message already written.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4570, B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes(`localhost:${PORT}`); i++) await new Promise((r) => setTimeout(r, 300));

const out = [];
const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const errors = [];
// Refusals the test provokes ON PURPOSE (declining twice, an unknown id, an accepted request) answer 400.
// Each one is announced with expectRefusal(); any other 4xx/5xx is still an error.
let refusalsExpected = 0;
const expectRefusal = () => { refusalsExpected++; };
const page = async () => {
  const p = await browser.newPage();
  await p.setViewport({ width: 420, height: 900 });
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("response", (r) => {
    if (r.status() < 400) return;
    if (r.status() === 400 && r.url().endsWith("/__mock/rpc/declineRequest") && refusalsExpected > 0) { refusalsExpected--; return; }
    errors.push(`${r.status()} ${r.url()}`);
  });
  p.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to load resource") && errors.push(m.text()));
  return p;
};
const rpc = (p, m, ...a) =>
  p.evaluate(async (m, a) => {
    const res = await fetch(`/__mock/rpc/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args: a }) });
    const body = await res.json();
    return res.ok ? { ok: true, result: body.result } : { ok: false, error: body.error };
  }, m, a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ready = (p) => p.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });
const offeredOn = async (date, breed = "") => {
  const r = await (await fetch(`${B}/functions/v1/availability?from=${date}&to=${date}&breed=${breed}`)).json();
  return (r.days[date] ?? []).map((s) => s.s);
};
const click = (p, text) => p.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(t))?.click(), text);
const cardOf = (p, who) => p.evaluate((w) => [...document.querySelectorAll("#inbox li")].find((li) => li.innerText.includes(w))?.innerText ?? "", who);

try {
  /* ---- 1. a visitor books a slot ---- */
  const v = await page();
  await v.goto(`${B}/prenota/`);
  await ready(v);
  const dates = await v.$$eval("#booking-calendar button[data-date]", (b) => b.map((x) => x.dataset.date));
  const day = dates[Math.min(3, dates.length - 1)]; // near the end of a month fewer days are left in the first month shown
  await v.select("#razza-scelta", "shiba-inu");
  await wait(600);
  await v.evaluate((d) => document.querySelector(`#booking-calendar button[data-date="${d}"]`).click(), day);
  await wait(150);
  await v.evaluate(() => document.querySelectorAll('input[name="slot-choice"]')[2].click());
  const slot = await v.$eval('input[name="slot"]', (e) => e.value);
  await v.type("#nome", "Giulia Rossi");
  await v.type("#telefono", "333 123 4567");
  await v.type("#email", "giulia@example.com");
  await v.type("#cane", "Fido");
  await Promise.all([v.waitForNavigation(), v.click("button[type=submit]")]);
  check("a visitor's request is in", new URL(v.url()).pathname === "/grazie/");
  check("while it is open, its time is held", !(await offeredOn(day, "shiba-inu")).includes(slot));

  /* ---- 2. Annina opens the request: Rifiuta is there, hidden, and does nothing until confirmed ---- */
  const app = await page();
  await app.goto(`${B}/app/richieste/`);
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Giulia Rossi"), { timeout: 5000 });
  const idleText = await cardOf(app, "Giulia Rossi");
  check("an open request offers Accetta, Rifiuta… and (folded) 'Ho già risposto in un altro modo'", idleText.includes("Accetta") && idleText.includes("Rifiuta…") && (await app.evaluate(() => [...document.querySelectorAll("#inbox details button")].some((b) => b.textContent.startsWith("Ho già risposto")))));
  check("the decline box is hidden at first", await app.$eval('#inbox li [id^="no-"]', (t) => t.closest("div.card").hidden));
  await click(app, "Rifiuta…");
  check("'Rifiuta…' opens it, with the note field focused", !(await app.$eval('#inbox li [id^="no-"]', (t) => t.closest("div.card").hidden)) && (await app.evaluate(() => document.activeElement?.id?.startsWith("no-"))));
  await click(app, "Annulla");
  check("'Annulla' closes it and declines nothing", (await app.$eval('#inbox li [id^="no-"]', (t) => t.closest("div.card").hidden)) && (await rpc(app, "countOpenInbox")).result === 1);

  /* ---- 3. decline with a note — including hostile text ---- */
  await click(app, "Rifiuta…");
  await app.type('#inbox li [id^="no-"]', "In quei giorni siamo chiusi. <img src=x onerror=__x()> Scrivimi per un'altra data.");
  await click(app, "Rifiuta la richiesta");
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("rifiutata"), { timeout: 5000 });
  const done = await cardOf(app, "Giulia Rossi");
  check("the card now says rifiutata, with her note", done.includes("rifiutata") && done.includes("In quei giorni siamo chiusi"), done.slice(0, 80).replace(/\n/g, " | "));
  check("the note is shown as TEXT, never run", (await app.$$("#inbox img")).length === 0 && done.includes("<img"));
  check("a declined request has no more actions", !done.includes("Cambia cane") && !done.includes("Rifiuta…"));
  check("the page confirms it, and says the time is free", (await app.$eval("#status", (e) => e.innerText)).includes("l'orario è di nuovo libero"));

  /* ---- 4. what that did and did not do ---- */
  check("the time it held is offered again", (await offeredOn(day, "shiba-inu")).includes(slot));
  check("no dog, no owner, no appointment was created", (await rpc(app, "listDogs", "")).result.every((d) => d.name !== "Fido") && (await rpc(app, "listAppointments", "2000-01-01", "2100-01-01")).result.every((a) => a.title !== "Fido"));
  check("no open requests are left", (await rpc(app, "countOpenInbox")).result === 0);
  const row = (await rpc(app, "listInbox")).result.find((r) => r.payload.nome === "Giulia Rossi");
  check("stored as declined, with the note, and handled", row.handled === true && row.outcome === "declined" && row.outcome_note.startsWith("In quei giorni"));

  /* ---- 5. she tells the client on WhatsApp, the message already written ---- */
  const wa = await app.$$eval("#inbox li a", (as) => as.map((a) => [a.textContent, a.href]));
  const avvisa = wa.find((x) => x[0] === "Avvisa su WhatsApp");
  check("'Avvisa su WhatsApp' exists for a declined request", !!avvisa);
  const text = decodeURIComponent(new URL(avvisa[1]).searchParams.get("text"));
  check("the message greets by first name and names the dog", text.startsWith("Ciao Giulia, purtroppo non riesco a confermare la richiesta per Fido."), text.slice(0, 70));
  check("it carries her note and a thank-you", text.includes("In quei giorni siamo chiusi") && text.endsWith("Grazie per aver pensato a BauBau Barber!"));
  check("the number is a proper wa.me link", new URL(avvisa[1]).pathname === "/393331234567");

  /* ---- 6. the server's own rules ---- */
  expectRefusal();
  const again = await rpc(app, "declineRequest", row.id, "di nuovo");
  check("declining it a second time is refused", !again.ok && /già gestita/.test(again.error), again.error);
  expectRefusal();
  const unknown = await rpc(app, "declineRequest", "non-esiste", null);
  check("declining an unknown request is refused", !unknown.ok);
  // A real limit test: an over-long note must be CUT (a short one proves nothing).
  await fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual", body: new URLSearchParams({ nome: "Nota Lunga", telefono: "1", email: "lunga@example.com", cane: "Zeta" }) });
  const longRow = (await rpc(app, "listInbox")).result.find((r) => r.payload.nome === "Nota Lunga");
  await rpc(app, "declineRequest", longRow.id, `  ${"x".repeat(600)}  `);
  const cut = (await rpc(app, "listInbox")).result.find((r) => r.id === longRow.id).outcome_note;
  check("an over-long note is trimmed of spaces and cut to exactly 500 characters", cut === "x".repeat(500), `${cut?.length} characters`);
  check("the short note she wrote earlier is kept whole", row.outcome_note.startsWith("In quei giorni siamo chiusi") && row.outcome_note.endsWith("un'altra data."));

  /* ---- 7. an ACCEPTED request cannot be declined afterwards ---- */
  const v2 = await page();
  await v2.goto(`${B}/prenota/`);
  await ready(v2);
  await v2.evaluate((d) => document.querySelector(`#booking-calendar button[data-date="${d}"]`).click(), day);
  await wait(150);
  await v2.evaluate(() => document.querySelectorAll('input[name="slot-choice"]')[0].click());
  await v2.type("#nome", "Anna Verdi");
  await v2.type("#telefono", "1");
  await v2.type("#email", "anna@example.com");
  await v2.type("#cane", "Luna");
  await Promise.all([v2.waitForNavigation(), v2.click("button[type=submit]")]);
  await app.bringToFront();
  await app.goto(`${B}/app/richieste/`);
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Anna Verdi"), { timeout: 5000 });
  await click(app, "Accetta");
  await app.waitForFunction(() => document.body.innerText.includes("Manca solo l'avviso al cliente"), { timeout: 5000 });
  const accepted = (await rpc(app, "listInbox")).result.find((r) => r.payload.nome === "Anna Verdi");
  check("an accepted request is recorded as accepted", accepted.handled && accepted.outcome === "accepted");
  expectRefusal();
  const late = await rpc(app, "declineRequest", accepted.id, "troppo tardi");
  check("declining an already accepted request is refused", !late.ok);
  check("…and it stays accepted", (await rpc(app, "listInbox")).result.find((r) => r.id === accepted.id).outcome === "accepted");

  /* ---- 8. 'Ho già risposto in un altro modo' still works and is not a refusal ---- */
  const v3 = await page();
  await v3.goto(`${B}/prenota/`);
  await ready(v3);
  await v3.type("#nome", "Paolo Neri");
  await v3.type("#telefono", "2");
  await v3.type("#email", "paolo@example.com");
  await v3.type("#cane", "Max");
  await v3.evaluate((d) => document.querySelector(`#booking-calendar button[data-date="${d}"]`).click(), dates[Math.min(5, dates.length - 1)]);
  await wait(150);
  await v3.evaluate(() => document.querySelectorAll('input[name="slot-choice"]')[0].click());
  await Promise.all([v3.waitForNavigation(), v3.click("button[type=submit]")]);
  await app.bringToFront();
  await app.goto(`${B}/app/richieste/`);
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Paolo Neri"), { timeout: 5000 });
  await click(app, "Ho già risposto in un altro modo");
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("gestita"), { timeout: 5000 });
  const other = (await rpc(app, "listInbox")).result.find((r) => r.payload.nome === "Paolo Neri");
  check("'Ho già risposto in un altro modo' closes it with NO outcome (not accepted, not declined)", other.handled === true && (other.outcome ?? null) === null);
  check("its card says gestita, not rifiutata", (await cardOf(app, "Paolo Neri")).includes("gestita") && !(await cardOf(app, "Paolo Neri")).includes("rifiutata"));

  /* ---- 9. a first-visit form can be declined too, with no note ---- */
  const s = await page();
  await s.goto(`${B}/scheda/`);
  await s.type("#owner_name", "Carla Blu");
  await s.type("#owner_phone", "3 3 3 9 9 9 0 0 0 0".replaceAll(" ", ""));
  await s.type("#owner_email", "carla@example.com");
  await s.type("#dog_name", "Rex");
  await s.type("#signed_name", "Carla Blu");
  await s.click('input[name="consent"]');
  await Promise.all([s.waitForNavigation(), s.click("button[type=submit]")]);
  await app.bringToFront();
  await app.goto(`${B}/app/richieste/`);
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Carla Blu"), { timeout: 5000 });
  const dogsBefore = (await rpc(app, "listDogs", "")).result.length;
  await click(app, "Rifiuta…");
  await click(app, "Rifiuta la richiesta");
  await app.waitForFunction(() => [...document.querySelectorAll("#inbox li")].find((li) => li.innerText.includes("Carla Blu"))?.innerText.includes("rifiutata"), { timeout: 5000 });
  const intake = (await rpc(app, "listInbox")).result.find((r) => r.payload.owner_name === "Carla Blu");
  check("a declined first-visit form: declined, no note, no dog and no owner created", intake.outcome === "declined" && intake.outcome_note === null && (await rpc(app, "listDogs", "")).result.length === dogsBefore);
  // the link INSIDE Carla's card (the page also holds Giulia's declined card)
  const wa2 = await app.evaluate(() => [...document.querySelectorAll("#inbox li")].find((li) => li.innerText.includes("Carla Blu"))?.querySelector("a[href*='text=']")?.href);
  const msg2 = decodeURIComponent(new URL(wa2).searchParams.get("text"));
  check("without a note the message has no stray gap", msg2 === "Ciao Carla, purtroppo non riesco a confermare la richiesta per Rex. Grazie per aver pensato a BauBau Barber!", msg2);
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 500));
}

check("every refusal the test provoked was seen, and no other error happened", refusalsExpected === 0 && errors.length === 0, `${refusalsExpected} refusals unseen; ${errors.slice(0, 3).join(" | ")}`);
await browser.close();
server.kill();
console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
