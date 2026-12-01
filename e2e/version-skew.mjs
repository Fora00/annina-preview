import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4550, B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "--annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", (d) => (log += d)); server.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 60 && !log.includes(`localhost:${PORT}`); i++) await new Promise((r) => setTimeout(r, 300));
const out = []; const check = (n, ok, x = "") => { out.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
// What an OLDER function sends is obtained from the real one: drop the newer keys from a real answer.
const real = await (await fetch(`${B}/functions/v1/availability?from=${new Date().toISOString().slice(0, 10)}&to=${new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10)}&breed=`)).json();
const scenario = async (name, body, status = 200) => {
  const p = await browser.newPage(); await p.setViewport({ width: 420, height: 900 });
  p.on("pageerror", (e) => errors.push(`${name}: ${e}`)); p.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to load resource") && errors.push(`${name}: ${m.text()}`));
  await p.setRequestInterception(true);
  p.on("request", (r) => (r.url().includes("/functions/v1/availability") ? r.respond({ status, contentType: "application/json", body: typeof body === "string" ? body : JSON.stringify(body) }) : r.continue()));
  await p.goto(`${B}/prenota/`); await new Promise((r) => setTimeout(r, 1200)); return p;
};
const shown = (p) => p.$eval("#booking-calendar", (e) => !e.hidden).catch(() => false);
try {
  const { timezone, days } = real;
  let p = await scenario("old: only days+timezone", { timezone, days });
  check("an OLDER answer (days + timezone only) still gives a working calendar", await shown(p));
  check("…without the breed select and without a duration line", (await p.$("#razza-scelta")) === null && !(await p.$eval("#booking-calendar", (e) => e.innerText)).includes("Durata prevista"));
  check("…and the breed stays a plain text box", await p.$eval("#razza-field", (e) => !e.hidden));
  await p.evaluate(async () => { document.querySelector("#booking-calendar button[data-date]").click(); await new Promise((r) => setTimeout(r, 100)); document.querySelector('input[name="slot-choice"]').click(); });
  await p.type("#nome", "Vecchia"); await p.type("#telefono", "1"); await p.type("#email", "vecchia@example.com"); await p.type("#cane", "X"); await p.type("#razza", "Boh");
  await Promise.all([p.waitForNavigation(), p.click("button[type=submit]")]);
  check("…and a booking made through it is accepted", new URL(p.url()).pathname === "/grazie/");

  p = await scenario("junk breeds", { timezone, days, durationMin: "boh", breeds: [null, 5, { id: 1 }, { id: "ok", name: "Valida" }] });
  check("junk in the extras is filtered, a valid breed is kept", await shown(p) && (await p.$$eval("#razza-scelta option", (o) => o.map((x) => x.textContent))).includes("Valida") && (await p.$$eval("#razza-scelta option", (o) => o.length)) === 3);
  check("a non-numeric duration is treated as 'unknown', not shown", !(await p.$eval("#booking-calendar", (e) => e.innerText)).includes("Durata prevista"));

  for (const [name, body, status] of [
    ["no days", { timezone }, 200], ["days is a list", { timezone, days: [] }, 200], ["no timezone", { days }, 200],
    ["not JSON", "<html>oops</html>", 200], ["a string", '"ciao"', 200], ["null", "null", 200], ["server error", { error: "x" }, 500],
  ]) {
    p = await scenario(name, body, status);
    check(`${name}: no calendar, the text boxes stay, nothing breaks`, !(await shown(p)) && await p.$eval("#giorni-field", (e) => !e.hidden) && await p.$eval("#razza-field", (e) => !e.hidden));
  }
} catch (e) { check("script completed without exception", false, String(e).slice(0, 500)); }
check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close(); server.kill(); console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
