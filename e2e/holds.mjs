import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), B = "http://localhost:4490";
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", "4490"], { stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => (log += d)); server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes("localhost:4490"); i++) await new Promise((r) => setTimeout(r, 300));
const out = []; const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
const page = async () => { const p = await browser.newPage(); await p.setViewport({ width: 420, height: 900 });
  p.on("pageerror", (e) => errors.push(String(e))); p.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url())); return p; };
const rpc = (p, m, ...a) => p.evaluate(async (m, a) => (await (await fetch(`/__mock/rpc/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args: a }) })).json()).result, m, a);
const ready = (p) => p.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });
const offered = (p) => p.evaluate(async () => { const d = new Date(), e = new Date(Date.now() + 40 * 864e5), f = (x) => x.toISOString().slice(0, 10);
  return (await (await fetch(`/functions/v1/availability?from=${f(d)}&to=${f(e)}`)).json()).days; });
const pick = async (p, date, nth) => { await p.bringToFront(); await p.evaluate((d) => document.querySelector(`#booking-calendar button[data-date="${d}"]`).click(), date);
  await p.waitForSelector('input[name="slot-choice"]'); return p.evaluate((n) => { const r = document.querySelectorAll('input[name="slot-choice"]')[n]; r.click(); return r.value; }, nth); };
const fillAndSend = async (p, who) => { await p.bringToFront(); await p.type("#nome", who); await p.type("#telefono", "333"); await p.type("#email", `${who.toLowerCase().replace(/\W/g, "")}@example.com`); await p.type("#cane", "Fido");
  await Promise.all([p.waitForNavigation(), p.click("button[type=submit]")]); };
try {
  const a = await page(); await a.goto(`${B}/prenota/`); await ready(a);
  const days = await offered(a); const date = Object.keys(days).sort().slice(1).find((d) => days[d].length >= 9); // a whole day: a Saturday morning is filled by one booking
  const before = days[date].map((s) => s.s);
  /* B loads the calendar NOW, before A sends anything (the race) */
  const b = await page(); await b.goto(`${B}/prenota/`); await ready(b);
  const slot = await pick(a, date, 2);
  await fillAndSend(a, "Visitatrice A");
  check("A's request is accepted", new URL(a.url()).pathname === "/grazie/");

  /* 0. the SAME visitor sending it again (Back button, double click) is not "someone else took it" */
  const post = async (email, nome = "Visitatrice A") => { const r = await fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual",
    body: new URLSearchParams({ nome, telefono: "333", email, cane: "Fido", slot }) }); return r.headers.get("location"); };
  const again = await post("visitatricea@example.com");
  check("the same visitor resubmitting is thanked, not told the slot is taken", again?.endsWith("/grazie/"), again);
  check("and nothing was stored twice", (await rpc(a, "listInbox")).length === 1);
  check("same email in other letters counts as the same visitor", (await post("VisitatriceA@Example.com"))?.endsWith("/grazie/"));
  check("a DIFFERENT email for that slot is still refused", (await post("altra@example.com", "Altra"))?.endsWith("/prenota/#orario"));
  check("nothing was stored for the refused one", (await rpc(a, "listInbox")).length === 1);

  /* 1. a fresh visitor no longer sees A's time (nor the ones it overlaps) */
  const c = await page(); await c.bringToFront(); await c.goto(`${B}/prenota/`); await ready(c);
  const after = (await offered(c))[date].map((s) => s.s);
  check("the requested slot is no longer offered to anyone else", before.includes(slot) && !after.includes(slot));
  check("overlapping times are held too, the rest of the day is not", after.length < before.length && after.length > 0, `${before.length} → ${after.length} times`);

  /* 2. the race: B still has the old calendar and picks the very same slot */
  const stale = await pick(b, date, 2); check("B's stale calendar still showed it (this is the race)", stale === slot);
  await fillAndSend(b, "Visitatrice B");
  check("B is sent back to #orario", new URL(b.url()).pathname === "/prenota/" && new URL(b.url()).hash === "#orario", b.url().replace(B, ""));
  check("with a message about the time being taken", (await b.$eval("#orario", (e) => getComputedStyle(e).display)) === "block" && (await b.evaluate(() => document.body.innerText)).includes("appena stato richiesto da qualcun altro"));
  await b.bringToFront(); await ready(b);
  check("and the reloaded calendar no longer offers it", !(await offered(b))[date].some((s) => s.s === slot));
  const inbox = await rpc(a, "listInbox");
  check("only A's request was stored", inbox.length === 1 && inbox[0].payload.nome === "Visitatrice A");

  /* 3. answering the request releases the hold */
  await rpc(a, "markInboxHandled", inbox[0].id);
  const released = (await offered(c))[date].map((s) => s.s);
  check("once she answers, the slot is offered again", released.includes(slot));

  /* 4. holdHours = 0 turns the feature off */
  const d = await page(); await d.bringToFront(); await d.goto(`${B}/prenota/`); await ready(d);
  const s2 = await pick(d, date, 4); await fillAndSend(d, "Visitatrice D");
  check("a new request holds its slot again", !(await offered(c))[date].some((s) => s.s === s2));
  const settings = await rpc(a, "getAvailabilitySettings"); await rpc(a, "saveAvailabilitySettings", { ...settings, holdHours: 0 });
  check("with holdHours 0 the open request holds nothing", (await offered(c))[date].some((s) => s.s === s2));
  check("settings round-trip keeps holdHours", (await rpc(a, "getAvailabilitySettings")).holdHours === 0);
  /* 5. an old saved state without the new key still loads (migration) */
  check("default holdHours is 48 on a fresh state", settings.holdHours === 48, String(settings.holdHours));

  /* 6. the Orari page exposes the setting */
  const app = await page(); await app.bringToFront(); await app.goto(`${B}/app/orari/`); await app.waitForSelector("#holdHours");
  check("Orari page shows the hold setting", (await app.$eval("#holdHours", (e) => e.value)) === "0");
} catch (e) { check("script completed without exception", false, String(e).slice(0, 400)); }
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close(); server.kill(); console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
