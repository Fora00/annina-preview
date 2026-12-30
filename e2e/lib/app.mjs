// Shared by the app tests: a demo server, a browser page, the checks, and a clean ending.
import { launch, startDemo } from "./index.mjs";

export async function appTest(port, body) {
  const B = `http://localhost:${port}`, out = [], errors = [];
  const check = (n, ok, x = "") => { out.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
  const server = await startDemo(port), browser = await launch();
  const page = await browser.newPage();
  await page.setViewport({ width: 820, height: 1180 });
  page.on("pageerror", (e) => errors.push(String(e)));
  const t = {
    B, check, page, browser, server,
    go: (p) => page.goto(`${B}/app${p}`),
    path: () => new URL(page.url()).pathname,
    text: () => page.evaluate(() => document.body.innerText),
    see: (s) => page.waitForFunction((s) => document.body.innerText.includes(s), { timeout: 20000 }, s),
    at: (p) => page.waitForFunction((p) => location.pathname === p && document.documentElement.style.visibility !== "hidden", { timeout: 20000 }, `/app${p}`),
    set: (sel, v) => page.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v),
    press: (label, scope = "body") => page.evaluate((label, scope) => {
      const b = [...document.querySelectorAll(`${scope} button, ${scope} a, dialog button`)].filter((x) => x.textContent.trim() === label && x.checkVisibility()).at(-1);
      if (!b) throw new Error(`no visible "${label}"`); b.click();
    }, label, scope),
    /** Fill the client's form with only what must be there, and send it. */
    async client(name, extra = {}) {
      await page.waitForSelector("#client:not([hidden])", { timeout: 20000 });
      for (const [k, v] of Object.entries({ owner_name: "Ada Prova", owner_phone: "340 111 2222", name, ...extra })) await t.set(`#${k}`, v);
      await page.click("#consent"); await t.sign(); await t.press("Ho finito"); await t.see("Grazie!");
    },
    async sign() {
      await page.$eval("#pad", (e) => e.scrollIntoView({ block: "center" })); const b = await (await page.$("#pad")).boundingBox();
      await page.mouse.move(b.x + 40, b.y + 60); await page.mouse.down(); for (const [x, y] of [[90, 30], [140, 80], [200, 40]]) await page.mouse.move(b.x + x, b.y + y, { steps: 4 }); await page.mouse.up();
    },
    async code(v) { await page.waitForSelector("#unlock:not([hidden])"); await t.set("#code", v); await t.press("Entra"); },
  };
  try { await body(t); } catch (e) { check("script completed without exception", false, `${String(e).slice(0, 300)} at ${page.url()} | ${(await t.text().catch(() => "")).slice(0, 200)}`); }
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close(); server.kill();
  console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
  process.exitCode = out.every(Boolean) ? 0 : 1;
}
