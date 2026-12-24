// What stops a booking from going wrong on a phone: a half-written email is caught before sending,
// a day without a time says so where it can be seen, and near a month's end the calendar does not
// begin with three weeks of days already gone.
import { launch, startDemo } from "./lib/index.mjs";

const PORT = 4660, B = `http://localhost:${PORT}`;
const server = await startDemo(PORT);
const results = [];
const check = (n, ok, x = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && x ? "  — " + x : ""}`); };
const browser = await launch();
const open = async () => { const p = await browser.newPage(); await p.setViewport({ width: 360, height: 640, isMobile: true, hasTouch: true }); return p; };
const ready = (p) => p.waitForSelector("#booking-calendar[data-ready=true]", { timeout: 8000 });

try {
  const page = await open();
  for (const [path, id] of [["/prenota/", "#email"], ["/scheda/", "#owner_email"]]) {
    await page.goto(B + path, { waitUntil: "networkidle2" });
    const valid = (v) => page.$eval(id, (e, v) => { e.value = v; return e.checkValidity(); }, v);
    check(`${path} an email without its ending is refused, real ones pass`, !(await valid("mario@gmail")) && !(await valid("a b@x.it")) && (await valid("mario@gmail.com")) && (await valid("a.b+c@x.co.it")));
  }

  await page.goto(`${B}/prenota/`); await ready(page);
  for (const [id, v] of [["nome", "Giulia Rossi"], ["telefono", "333 123 4567"], ["email", "giulia@example.com"], ["cane", "Pepe"]]) await page.type(`#${id}`, v);
  await page.click("button[data-date]");
  await page.waitForSelector('input[name="slot-choice"]');
  await page.click("button[type=submit]"); await new Promise((r) => setTimeout(r, 500));
  const m = await page.evaluate(() => { const r = document.querySelector("#booking-calendar [role=status]").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, focus: document.activeElement.type }; });
  check("a day with no time: not sent, the message is on screen and a time has the focus", new URL(page.url()).pathname === "/prenota/" && m.top >= 0 && m.bottom <= m.h + 1 && m.focus === "radio", JSON.stringify(m));

  // First free day near the end of next month (the answer is made up, so the test does not depend on today).
  const now = new Date();
  const free = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 26));
  const iso = free.toISOString().slice(0, 10);
  const monday = 26 - ((free.getUTCDay() + 6) % 7);
  const last = new Date(Date.UTC(free.getUTCFullYear(), free.getUTCMonth() + 1, 0)).getUTCDate();
  const late = await open();
  await late.setRequestInterception(true);
  late.on("request", (r) => (new URL(r.url()).pathname.endsWith("/availability")
    ? r.respond({ contentType: "application/json", body: JSON.stringify({ timezone: "Europe/Rome", durationMin: 90, breeds: [], days: { [iso]: [{ t: "09:00", s: `${iso}T08:00:00Z` }] } }) })
    : r.continue()));
  await late.goto(`${B}/prenota/`); await ready(late);
  const cells = await late.$$eval("#booking-calendar [role=group] button", (b) => b.map((e) => Number(e.textContent)));
  const wanted = Array.from({ length: last - monday + 1 }, (_, i) => monday + i);
  check("the first month starts at the week of the first free day", cells.join() === wanted.join(), `${cells.join()} (wanted ${wanted.join()})`);
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 400));
}
await browser.close(); server.kill();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
