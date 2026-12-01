// The app is rebuilt but a demo server that was already running still answers in the OLD shape
// (its code is loaded once). The pages that need the new settings must SAY so, in plain words,
// not stay blank. This feeds the app an old-shaped answer and checks every page that reads it.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), PORT = 4560, B = `http://localhost:${PORT}`;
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

// The settings an older server sends: no `breeds`.
const OLD = {
  timezone: "Europe/Rome", weekly: { 1: [], 2: [["09:00", "12:30"]], 3: [], 4: [], 5: [], 6: [], 7: [] },
  slotStepMin: 30, defaultDurationMin: 90, bufferMin: 15, minNoticeHours: 48, maxDaysAhead: 90, capacity: 1, holdHours: 48,
};

const withOldServer = async (path) => {
  const p = await browser.newPage();
  await p.setViewport({ width: 420, height: 900 });
  p.on("pageerror", (e) => errors.push(`${path}: ${e}`));
  await p.setRequestInterception(true);
  p.on("request", (r) =>
    r.url().includes("/__mock/rpc/getAvailabilitySettings")
      ? r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ result: OLD }) })
      : r.continue(),
  );
  await p.goto(`${B}${path}`);
  await new Promise((r) => setTimeout(r, 1500));
  return p;
};

try {
  for (const [path, label] of [["/app/orari/", "Orari"], ["/app/richieste/", "Richieste"]]) {
    const p = await withOldServer(path);
    const status = await p.$eval("#status", (e) => e.innerText);
    check(`${label}: an old server is named, with what to do`, /più vecchio dell'app/.test(status) && /pnpm demo --annina/.test(status), status.slice(0, 120));
    check(`${label}: the message is announced (role=status) and marked as an error`, await p.$eval("#status", (e) => e.getAttribute("role") === "status" && e.dataset.error === "true"));
  }

  const ok = await browser.newPage();
  await ok.goto(`${B}/app/orari/`);
  await ok.waitForSelector("#breeds > fieldset", { timeout: 5000 });
  check("with a current server the same page shows the breed list", (await ok.$$("#breeds > fieldset")).length >= 3);
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 400));
}

check("no uncaught page errors (the failure is handled, not thrown)", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server.kill();
console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
