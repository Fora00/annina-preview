// Every page where somebody types, on a small phone (360 px): nothing wider than the screen, no field that makes
// an iPhone zoom in (< 16 px), nothing to tap smaller than 44 px, the right keyboard for numbers and addresses.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const PORT = 4655;
const B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra ? "  — " + extra : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const rpc = async (method, ...args) => (await (await fetch(`${B}/__mock/rpc/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) })).json()).result;

const measure = () => {
  document.querySelectorAll("main details").forEach((d) => { d.open = true; });
  const visible = (e) => e.checkVisibility() && !e.closest(".sr-only, [aria-hidden=true]");
  const name = (e) => (e.labels?.[0]?.textContent || e.getAttribute("aria-label") || e.textContent || e.name || "?").trim().replace(/\s+/g, " ").slice(0, 40);
  const fields = [...document.querySelectorAll("main input:not([type=hidden]), main select, main textarea")].filter(visible);
  const typed = fields.filter((e) => !["checkbox", "radio"].includes(e.type));
  const taps = [...typed, ...[...document.querySelectorAll("main button, main summary, main a.btn")].filter((e) => visible(e) && !e.disabled && !e.closest("#remember-prenota, #remember-scheda, [aria-labelledby=cal-title]"))];
  return {
    over: document.documentElement.scrollWidth - innerWidth,
    zoom: typed.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map(name),
    small: taps.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => `${name(e)} ${Math.round(e.getBoundingClientRect().height)}px`),
    keyboard: typed.filter((e) => e.type === "number" && !e.inputMode).map(name),
  };
};

try {
  const dog = (await rpc("listDogs", ""))[0];
  await fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual", body: new URLSearchParams({ nome: "Giulia Rossi", telefono: "333 123 4567", email: "giulia@example.com", cane: "Pepe", giorni: "sabato" }) });
  const pages = ["/prenota/", "/scheda/", "/app/", "/app/richieste/", "/app/cani/", "/app/cani/nuovo/", `/app/cani/scheda/?id=${dog.id}`, "/app/appuntamenti/nuovo/", "/app/orari/", "/app/prezzi/", "/app/contatti/"];
  for (const path of pages) {
    const page = await browser.newPage();
    await page.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
    await page.goto(B + path, { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 500));
    const tall = await page.evaluate(() => document.documentElement.scrollHeight);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone-${path.split("?")[0].replaceAll("/", "_")}.png`, fullPage: true });
    const m = await page.evaluate(measure);
    const bad = [m.over > 0 ? `wider by ${m.over}px` : "", m.zoom.length ? `zooms: ${m.zoom.join(", ")}` : "", m.small.length ? `small: ${m.small.join(", ")}` : "", m.keyboard.length ? `keyboard: ${m.keyboard.join(", ")}` : ""].filter(Boolean);
    check(`${path.split("?")[0]} (${tall}px tall)`, bad.length === 0, bad.join(" | "));
    await page.close();
  }
  const page = await browser.newPage();
  await page.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
  await page.goto(`${B}/app/cani/scheda/?id=${dog.id}`); await page.waitForSelector("[data-fold=dog]");
  check("dog record: closed folds still show what matters", await page.$eval("[data-fold=health] .peek", (e) => e.checkVisibility() && e.textContent.length > 10));
  await page.evaluate(() => { document.querySelector("[data-fold=owner]").open = true; });
  await page.type("#f-owner_email", "sbagliata");
  check("the save button appears within reach", await page.$eval(".save-bar", (e) => { const r = e.getBoundingClientRect(); return e.checkVisibility() && r.top < innerHeight && r.bottom <= innerHeight + 1; }));
  await page.evaluate(() => { document.querySelector("[data-fold=owner]").open = false; });
  await page.click(".save-bar button"); await new Promise((r) => setTimeout(r, 500));
  check("a wrong field in a closed fold opens it instead of being lost", await page.evaluate(() => document.querySelector("[data-fold=owner]").open && document.activeElement?.id === "f-owner_email") && (await rpc("getDog", dog.id)).owner.email !== "sbagliata");
  await page.$eval("#f-owner_email", (e) => { e.value = "giusta@example.com"; }); await page.click(".save-bar button");
  await page.waitForFunction(() => document.querySelector("#status")?.innerText.includes("Scheda salvata"), { timeout: 5000 });
  const saved = await rpc("getDog", dog.id);
  check("saving keeps the parts she never opened", saved.owner.email === "giusta@example.com" && saved.dog.health_notes === (await page.$eval("#f-health_notes", (e) => e.value)) && saved.dog.name === dog.name);

  await page.goto(`${B}/app/orari/`); await page.waitForSelector("[data-day]");
  check("hours: a closed day and an open one can be read without opening them", await page.evaluate(() => { const t = (d) => document.querySelector(`[data-day="${d}"] .peek`).textContent; return t(1) === "Chiuso" && t(2).startsWith("09:00–12:30"); }));
  await page.evaluate(() => { const i = document.querySelector("#d1-0-a"); i.value = "10:00"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  check("the line follows what she types", (await page.$eval('[data-day="1"] .peek', (e) => e.textContent)) === "10:00–?");
  await page.goto(`${B}/prenota/`, { waitUntil: "networkidle2" });
  check("booking: the service is one tap and optional", await page.evaluate(() => { const r = [...document.querySelectorAll("input[name=servizio]")]; return r.length >= 4 && r.every((x) => !x.checked && !x.required && x.closest("label").getBoundingClientRect().height >= 44); }));
} catch (e) { check("script completed without exception", false, String(e)); }
finally { await browser.close(); server.kill(); }
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
