import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const shots = process.argv[2];
const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const B = "http://localhost:4440";
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", "4440"], { stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => (log += d)); server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes("localhost:4440"); i++) await new Promise((r) => setTimeout(r, 300));
const results = [];
const check = (n, ok, x = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
let expectRefusal = false; // step 9 deliberately provokes one 400 from the settings save
const newPage = async (opts = {}) => {
  const p = await browser.newPage(); await p.setViewport({ width: 420, height: 900 });
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("response", (r) => r.status() >= 400 && !opts.allow?.test(r.url()) && !(expectRefusal && r.url().includes("saveAvailabilitySettings")) && errors.push(r.status() + " " + r.url()));
  p.on("console", (m) => m.type() === "error" && !(expectRefusal && m.text().includes("la fine deve venire")) && !m.text().includes("404") && !m.text().includes("500") && !m.text().includes("Failed to load resource") && errors.push(m.text()));
  return p;
};
const body = (p) => p.evaluate(() => document.body.innerText);
const wd = (d) => ((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7) + 1; // ISO 1..7
const enabledDates = (p) => p.$$eval("#booking-calendar button[data-date]", (bs) => bs.map((b) => b.dataset.date));
const fillRequest = async (p) => { await p.type("#nome", "Giulia Rossi"); await p.type("#telefono", "333 123 4567"); await p.type("#email", "giulia@example.com"); await p.type("#cane", "Fido"); };
const ready = (p) => p.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });
const todayRome = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
const plus = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

try {
  /* 1. the calendar replaces the text box and offers only the right days */
  let p = await newPage();
  await p.goto(`${B}/prenota/`); await ready(p);
  check("calendar is visible, text box hidden", await p.$eval("#booking-calendar", (e) => !e.hidden) && await p.$eval("#giorni-field", (e) => e.hidden));
  let dates = await enabledDates(p);
  check("some days are bookable", dates.length > 0, `${dates.length} in the first month shown`);
  check("only Tuesday–Saturday are offered", dates.every((d) => wd(d) >= 2 && wd(d) <= 6), dates.filter((d) => wd(d) < 2 || wd(d) > 6).join(","));
  check("nothing sooner than the 48h notice", dates.every((d) => d >= plus(todayRome, 2)), `first offered ${dates[0]}, today ${todayRome}`);
  check("Sunday/Monday cells are disabled buttons", await p.$$eval("#booking-calendar button[disabled]", (bs) => bs.length > 5));
  if (shots) await p.screenshot({ path: `${shots}/c1-calendar.png`, fullPage: true });

  /* 2. pick with the keyboard, not the mouse */
  const bookDay = dates[Math.min(2, dates.length - 1)]; // a whole day: independent of the time of day the test runs
  await p.focus(`#booking-calendar button[data-date="${bookDay}"]`); await p.keyboard.press("Enter");
  await p.waitForSelector('input[name="slot-choice"]', { timeout: 3000 });
  check("a day opens its times (keyboard)", (await p.$$('input[name="slot-choice"]')).length >= 3);
  const firstDay = bookDay;
  const times = await p.$$eval('input[name="slot-choice"]', (rs) => rs.map((r) => r.value));
  await p.$eval(`input[name="slot-choice"]:nth-of-type(1)`, () => {}).catch(() => {});
  await p.evaluate((v) => document.querySelectorAll('input[name="slot-choice"]')[1].click(), null);
  const chosen = times[1];
  check("choosing a time fills the hidden slot", (await p.$eval('input[name="slot"]', (e) => e.value)) === chosen, chosen);
  check("and a readable summary", (await body(p)).includes("Hai scelto:"));
  check("and the text box holds the words for the request", (await p.$eval("#giorni", (e) => e.value)).length > 5, await p.$eval("#giorni", (e) => e.value));
  if (shots) await p.screenshot({ path: `${shots}/c2-chosen.png`, fullPage: true });

  /* 3. submit */
  await fillRequest(p);
  await Promise.all([p.waitForNavigation(), p.click("button[type=submit]")]);
  check("submit lands on /grazie/", new URL(p.url()).pathname === "/grazie/");

  /* 4. a second visitor tries to submit without choosing */
  const p2 = await newPage(); await p2.goto(`${B}/prenota/`); await ready(p2); await fillRequest(p2);
  await p2.click("button[type=submit]"); await new Promise((r) => setTimeout(r, 400));
  check("no slot → blocked with a message, still on /prenota/", new URL(p2.url()).pathname === "/prenota/" && (await body(p2)).includes("Scegli un giorno e un orario"));
  await p2.close();

  /* 5. Annina sees the slot, prefilled */
  const app = await newPage(); await app.bringToFront(); await app.goto(`${B}/app/richieste/`);
  await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Prenotazione"), { timeout: 5000 });
  check("inbox shows the chosen slot as a readable date", /Orario scelto sul calendario\s*\n?.*\d/.test(await body(app)) && !(await body(app)).includes("T0") );
  const prefilled = await app.$eval('input[type=datetime-local]', (e) => e.value);
  const expected = await app.evaluate((iso) => { const d = new Date(iso), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }, chosen);
  check("the confirmation form is prefilled with that time", prefilled === expected, `${prefilled} vs ${expected}`);
  if (shots) await app.screenshot({ path: `${shots}/c3-inbox.png`, fullPage: true });
  await app.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Accetta")?.click());
  await app.waitForFunction(() => document.body.innerText.includes("Manca solo l'avviso al cliente"), { timeout: 5000 });
  check("one tap confirms, and the message for the client is ready", true);

  /* 6. the confirmed slot is gone from the public calendar */
  const p3 = await newPage(); await p3.goto(`${B}/prenota/`); await ready(p3);
  await p3.focus(`#booking-calendar button[data-date="${firstDay}"]`); await p3.keyboard.press("Enter");
  await p3.waitForSelector('input[name="slot-choice"]');
  const after = await p3.$$eval('input[name="slot-choice"]', (rs) => rs.map((r) => r.value));
  check("the booked time is no longer offered", !after.includes(chosen), `${times.length} → ${after.length} times that day`);

  /* 7. Annina changes the hours: close Saturdays */
  await app.bringToFront(); await app.goto(`${B}/app/orari/`);
  await app.waitForSelector("#d6-0-a", { timeout: 5000 });
  check("settings page shows the saved week", (await app.$eval("#d2-0-a", (e) => e.value)) === "09:00");
  await app.$eval("#d6-0-a", (e) => (e.value = "")); await app.$eval("#d6-0-b", (e) => (e.value = ""));
  await app.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Salva gli orari")).click());
  await app.waitForFunction(() => document.body.innerText.includes("Orari salvati"), { timeout: 5000 });
  check("hours saved", true);
  if (shots) await app.screenshot({ path: `${shots}/c4-orari.png`, fullPage: true });
  const p4 = await newPage(); await p4.goto(`${B}/prenota/`); await ready(p4);
  const afterSat = await enabledDates(p4);
  check("Saturdays are gone from the public calendar", afterSat.length > 0 && afterSat.every((d) => wd(d) >= 2 && wd(d) <= 5), `${dates.length} → ${afterSat.length}`);

  /* 8. a closure removes one more day */
  const victim = afterSat[0];
  await app.bringToFront(); await app.goto(`${B}/app/orari/`); await app.waitForSelector("#c-from");
  await app.$eval("#c-from", (e, v) => (e.value = v), victim); await app.$eval("#c-to", (e, v) => (e.value = v), victim);
  await app.type("#c-note", "Ferie di prova");
  await app.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Aggiungi chiusura")).click());
  await app.waitForFunction(() => document.body.innerText.includes("Ferie di prova"), { timeout: 5000 });
  const p5 = await newPage(); await p5.goto(`${B}/prenota/`); await ready(p5);
  check("a closed day disappears", !(await enabledDates(p5)).includes(victim), victim);

  /* 9. invalid hours are refused with a message she can read */
  await app.bringToFront(); await app.goto(`${B}/app/orari/`); await app.waitForSelector("#d2-0-a");
  expectRefusal = true;
  await app.$eval("#d2-0-a", (e) => (e.value = "12:00")); await app.$eval("#d2-0-b", (e) => (e.value = "09:00"));
  await app.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Salva gli orari")).click());
  await app.waitForFunction(() => document.querySelector("#status")?.innerText.includes("fine"), { timeout: 5000 });
  expectRefusal = false;
  check("end before start is refused in Italian", (await app.$eval("#status", (e) => e.innerText)).includes("la fine deve venire dopo l'inizio"));

  /* 10. no JavaScript: the text box is the way, and the request still goes through */
  const nojs = await newPage(); await nojs.setJavaScriptEnabled(false);
  await nojs.goto(`${B}/prenota/`);
  check("without JS the text box is visible, the calendar is not", await nojs.$eval("#giorni-field", (e) => !e.hidden) && await nojs.$eval("#booking-calendar", (e) => e.hidden));
  await nojs.type("#nome", "Senza JS"); await nojs.type("#email", "senza@example.com"); await nojs.type("#telefono", "333 000 1111"); await nojs.type("#cane", "Rex"); await nojs.type("#giorni", "il sabato mattina");
  await Promise.all([nojs.waitForNavigation(), nojs.click("button[type=submit]")]);
  check("a no-JS request is accepted", new URL(nojs.url()).pathname === "/grazie/");

  /* 11. the availability service is down: same fallback */
  const down = await newPage({ allow: /availability/ }); await down.setRequestInterception(true);
  down.on("request", (r) => (r.url().includes("/availability") ? r.respond({ status: 500, body: "boom" }) : r.continue()));
  await down.goto(`${B}/prenota/`); await new Promise((r) => setTimeout(r, 1200));
  check("service error → text box stays, calendar never shown", await down.$eval("#giorni-field", (e) => !e.hidden) && await down.$eval("#booking-calendar", (e) => e.hidden));
  await down.type("#nome", "Offline"); await down.type("#email", "off@example.com"); await down.type("#telefono", "333"); await down.type("#cane", "Max");
  await Promise.all([down.waitForNavigation(), down.click("button[type=submit]")]);
  check("and the form still submits", new URL(down.url()).pathname === "/grazie/");

  /* 12. what the inbox now holds */
  await app.bringToFront(); await app.goto(`${B}/app/richieste/`); await app.waitForFunction(() => document.querySelector("#inbox")?.innerText.includes("Rex"), { timeout: 5000 });
  const inbox = await body(app);
  check("no-JS and fallback requests carry their typed text", inbox.includes("il sabato mattina") && inbox.includes("Offline"));
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 400));
  for (const pg of await browser.pages()) { try { console.log("  page:", pg.url().replace(B, ""), "| status:", JSON.stringify(await pg.$eval("#status", (x) => x.innerText)).slice(0, 200)); } catch {} }
}
check("no console / page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close(); server.kill();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
