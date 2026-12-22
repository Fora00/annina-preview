// The confirmation email, end to end in demo mode (the outbox is local: nothing is delivered):
// accepting a booking or a signed form mails the client what was decided, declining says no politely
// with her note, nothing is sent twice, a mail problem never undoes her decision and is shown with
// a way to retry, and the outbox page lets her read exactly what was written.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4620, B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes(`localhost:${PORT}`); i++) await new Promise((r) => setTimeout(r, 300));

const out = [];
const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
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
page.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to load resource") && errors.push(m.text()));

const rpc = (m, ...a) => page.evaluate(async (m, a) => {
  const res = await fetch(`/__mock/rpc/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args: a }) });
  const body = await res.json();
  return res.ok ? body.result : { __error: body.error };
}, m, a);
const post = (path, fields) => fetch(`${B}/functions/v1/${path}`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
const body = () => page.evaluate(() => document.body.innerText);
const status = () => page.$eval("#status", (e) => e.innerText).catch(() => "");
const setVal = (sel, v) => page.evaluate((sel, v) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, sel, v);
const cardOf = (text) => page.evaluate((t) => { const li = [...document.querySelectorAll("#inbox li")].find((x) => x.innerText.includes(t)); return li ? li.innerText : null; }, text);
const clickInCard = (cardText, label) => page.evaluate((t, label) => {
  const li = [...document.querySelectorAll("#inbox li")].find((x) => x.innerText.includes(t));
  const el = li && [...li.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label));
  if (!el) return false; el.click(); return true;
}, cardText, label);
// Each open request has TWO email boxes: one under "Cambia…" (accept), one inside the "Rifiuta…" box.
const mailBox = (cardText, role = "accept") => page.evaluate((t, role) => { const li = [...document.querySelectorAll("#inbox li")].find((x) => x.innerText.includes(t)); const c = li?.querySelector(`input[type=checkbox][id^="mail-${role}-"]`); return c ? { checked: c.checked, label: c.closest("label")?.innerText ?? "", id: c.id } : null; }, cardText, role);
const toggleMail = (cardText, role) => page.evaluate((t, role) => { const li = [...document.querySelectorAll("#inbox li")].find((x) => x.innerText.includes(t)); li.querySelector(`input[type=checkbox][id^="mail-${role}-"]`).click(); }, cardText, role);
const tomorrowAt = (h) => { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(h, 0, 0, 0); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}T${String(h).padStart(2, "0")}:00`; };
const emails = () => rpc("listEmails");
const openInbox = async () => { await page.goto(`${B}/app/richieste/`); await page.waitForSelector("#inbox li", { timeout: 8000 }); };

try {
  /* clients write on the public site */
  const evil = `Giulia <img src=x onerror=alert(1)> Rossi`;
  for (const f of [
    { nome: evil, telefono: "333 111 2222", email: "giulia@example.com", cane: "Fido", razza: "Shiba Inu", servizio: "Bagno" },
    { nome: "Marco Verdi", telefono: "333 222 3333", email: "marco@example.com", cane: "Rex" },
    { nome: "Sara Neri", telefono: "333 333 4444", email: "sara@example.com", cane: "Luce" },
    { nome: "Paolo Gialli", telefono: "333 444 5555", email: "paolo@mail-fails.example", cane: "Nano" },
  ]) check(`request from ${f.cane} accepted by the site`, (await post("request", f)).status === 303);
  check("a first-visit form with a signed consent is accepted too", (await post("intake", {
    owner_name: "Carla Blu", owner_phone: "333 555 6666", owner_email: "carla@example.com", dog_name: "Birba", breed: "Beagle",
    health_notes: "pelle sensibile", signed_name: "Carla Blu", consent: "on", consent_version: "bozza-2026-11-05",
  })).status === 303);

  await page.goto(`${B}/app/`);
  /* 1 — accept a booking: the email option is there, ticked, names the address */
  await openInbox();
  const box = await mailBox("Prenotazione · Fido");
  check("accepting offers the email, ticked, with the client's address", box?.checked === true && box.label.includes("giulia@example.com"), JSON.stringify(box));
  await setVal(`#inbox li:nth-child(n) input[type=datetime-local]`, tomorrowAt(11)).catch(() => {});
  await page.evaluate((v) => { const li = [...document.querySelectorAll("#inbox li")].find((x) => x.innerText.includes("Prenotazione · Fido")); const i = li.querySelector("input[type=datetime-local]"); i.value = v; i.dispatchEvent(new Event("change", { bubbles: true })); }, tomorrowAt(11));
  await clickInCard("Prenotazione · Fido", "Accetta");
  await page.waitForFunction(() => document.body.innerText.includes("Manca solo l'avviso al cliente"), { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.length > 0, { timeout: 5000 });
  check("after Accetta she is told the email is ready (and that demo mail does not leave)", /Email pronta per giulia@example\.com/.test(await status()) && /non parte davvero/.test(await status()), await status());
  let all = await emails();
  const first = all.find((e) => e.to_email === "giulia@example.com");
  check("one email was recorded: accepted, preview, with a calendar file", all.length === 1 && first.kind === "accepted" && first.status === "preview" && first.has_calendar === true);
  check("subject names dog and time; the text confirms the appointment", /^Confermato: Fido da BauBau Barber, .* alle 11:00$/.test(first.subject) && /alle 11:00 \(tempo previsto: circa/.test(first.body_text), first.subject);
  check("the text repeats what the client wrote", first.body_text.includes("- Cane: Fido") && first.body_text.includes("- Servizio: Bagno") && first.body_text.includes("- Razza: Shiba Inu"));
  check("markup typed by the client stays inert text in the email body", first.body_text.includes("<img src=x onerror=alert(1)>") && !first.body_text.includes("undefined"));
  const decided = (await rpc("listInbox")).find((r) => r.payload.cane === "Fido");
  check("the request itself is accepted", decided.handled === true && decided.outcome === "accepted");

  /* 2 — back in the list the answered request says what happened to its email */
  await openInbox();
  check("the answered request shows 'Email preparata'", ((await cardOf("Prenotazione · Fido")) ?? "").includes("Email preparata per giulia@example.com"));

  /* 3 — never twice, never before answering */
  check("asking again sends nothing new", (await rpc("sendConfirmation", decided.id, "accepted", null, null)).status === "already_sent" && (await emails()).length === 1);
  const open = (await rpc("listInbox")).find((r) => r.payload.cane === "Rex");
  expectRefusal();
  check("an open request cannot be mailed about", /Prima rispondi/.test((await rpc("sendConfirmation", open.id, "accepted", null, null)).__error ?? "") && (await emails()).length === 1);
  expectRefusal();
  check("a decision that was not taken cannot be mailed (declined mail for an accepted request)", /Prima rispondi/.test((await rpc("sendConfirmation", decided.id, "declined", null, "x")).__error ?? ""));

  /* 4 — decline with the email ticked: her note goes in as written */
  await openInbox();
  await clickInCard("Prenotazione · Rex", "Rifiuta…");
  await page.evaluate(() => { const li = [...document.querySelectorAll("#inbox li")].find((x) => x.innerText.includes("Prenotazione · Rex")); li.querySelector("textarea").value = "In quei giorni siamo chiusi: scrivimi per un'altra data."; });
  const declineBox = await mailBox("Prenotazione · Rex", "decline");
  check("the decline box also offers the email, ticked", declineBox?.checked === true);
  await clickInCard("Prenotazione · Rex", "Rifiuta la richiesta");
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.includes("Email pronta per marco@example.com"), { timeout: 5000 });
  check("she is told both things: declined, and the email", /Richiesta rifiutata/.test(await status()) && /Email pronta per marco@example\.com/.test(await status()), await status());
  const declined = (await emails()).find((e) => e.to_email === "marco@example.com");
  check("the refusal email: polite, her note verbatim, no calendar, no data echoed back", declined.kind === "declined" && /^Sulla tua richiesta per Rex$/.test(declined.subject) && declined.body_text.includes("In quei giorni siamo chiusi: scrivimi per un'altra data.") && !declined.has_calendar && !declined.body_text.includes("333 222 3333"));

  /* 5 — decline with the email UNticked: nothing is sent */
  const before = (await emails()).length;
  await clickInCard("Prenotazione · Luce", "Rifiuta…");
  await toggleMail("Prenotazione · Luce", "decline");
  check("the decline box can be unticked, and the accept box beside Conferma is untouched", (await mailBox("Prenotazione · Luce", "decline")).checked === false && (await mailBox("Prenotazione · Luce", "accept")).checked === true);
  check("every checkbox id on the page is unique", await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return new Set(ids).size === ids.length; }));
  await clickInCard("Prenotazione · Luce", "Rifiuta la richiesta");
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.includes("Richiesta rifiutata"), { timeout: 5000 });
  check("unticked: declined, and no email at all", (await emails()).length === before && !/Email/.test(await status()), await status());

  /* 6 — a mail problem never undoes the decision, and is visible and retryable */
  await openInbox();
  await page.evaluate((v) => { const li = [...document.querySelectorAll("#inbox li")].find((x) => x.innerText.includes("Prenotazione · Nano")); const i = li.querySelector("input[type=datetime-local]"); i.value = v; i.dispatchEvent(new Event("change", { bubbles: true })); }, tomorrowAt(15));
  await clickInCard("Prenotazione · Nano", "Accetta");
  await page.waitForFunction(() => document.body.innerText.includes("Manca solo l'avviso al cliente"), { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.length > 0, { timeout: 5000 });
  check("the page says the email did NOT go, and what to do", /Email non inviata/.test(await status()) && /WhatsApp/.test(await status()), await status());
  check("…and the page marks it as an error", await page.$eval("#status", (e) => e.dataset.error === "true"));
  const nano = (await rpc("listInbox")).find((r) => r.payload.cane === "Nano");
  check("the request is still accepted and the dog exists", nano.outcome === "accepted" && (await rpc("listDogs", "nano")).length === 1);
  await openInbox();
  check("the request card says the email was not sent", ((await cardOf("Prenotazione · Nano")) ?? "").includes("Email NON inviata a paolo@mail-fails.example"));

  /* 7 — the first-visit form: the email carries the signed consent word for word */
  await clickInCard("Scheda cane · Birba", "Crea scheda con consenso");
  await page.waitForFunction(() => location.pathname.endsWith("/cani/scheda/"), { timeout: 8000 });
  const carla = (await emails()).find((e) => e.to_email === "carla@example.com");
  check("an email went to the owner who signed", !!carla && carla.kind === "accepted" && carla.status === "preview");
  check("it quotes who signed, when, the version and the exact wording", /Consenso firmato da Carla Blu il .* \(versione bozza-2026-11-05\)/.test(carla.body_text) && carla.body_text.includes("Affido il mio cane a BauBau Barber") && carla.body_text.includes("Autorizzo BauBau Barber a conservare"));
  check("with no time fixed it says we will write to fix one, and has no calendar file", carla.body_text.includes("fissare giorno e ora") && carla.has_calendar === false);

  /* 8 — the outbox page */
  await page.goto(`${B}/app/impostazioni/`);
  check("Impostazioni links to the outbox", await page.evaluate(() => !!document.querySelector('a[href$="/email/"]')));
  await page.goto(`${B}/app/email/`);
  await page.waitForSelector("#emails li", { timeout: 5000 });
  const rows = await page.$$eval("#emails li", (l) => l.map((x) => x.innerText));
  check("the outbox lists every email, newest first, with its state", rows.length === (await emails()).length && rows.some((r) => r.includes("Anteprima")) && rows.some((r) => r.includes("Non inviata")), `${rows.length} rows`);
  check("the demo explains that nothing leaves the machine", (await body()).includes("non partono"));
  await page.evaluate(() => [...document.querySelectorAll("#emails li")].find((x) => x.innerText.includes("Sulla tua richiesta per Rex")).querySelector("summary").click());
  check("the full text can be read", (await body()).includes("In quei giorni siamo chiusi"));
  const failedBefore = (await emails()).filter((e) => e.status === "failed").length;
  await page.evaluate(() => [...document.querySelectorAll("#emails li")].find((x) => x.innerText.includes("Non inviata")).querySelector("button").click());
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.includes("Email non inviata"), { timeout: 5000 });
  check("'Riprova' tries again with the same content (it fails again here, on purpose) and never marks it sent", (await emails()).filter((e) => e.status === "failed").length === failedBefore + 1 && !(await emails()).some((e) => e.to_email === "paolo@mail-fails.example" && e.status !== "failed"));
  const retried = (await emails()).filter((e) => e.to_email === "paolo@mail-fails.example");
  check("the retry used the stored time (so the calendar file is still attached)", retried.every((e) => e.has_calendar === true && /alle 15:00/.test(e.body_text)));
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 400));
  console.log("  at:", page.url().replace(B, ""), "| status:", JSON.stringify(await status()), "| page:", JSON.stringify((await body()).slice(0, 400)));
}
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server.kill();
console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
