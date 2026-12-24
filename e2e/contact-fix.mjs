// Annina corrects the phone or email a client typed wrong: before answering, right after accepting,
// and for a dog already on file. Oggi and Richieste share the same card.
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const PORT = 4650;
const B = `http://localhost:${PORT}`;
const server = spawn("node", [`${root}/scripts/demo.mjs`, "annina", "--no-build", "--reset", "--port", String(PORT)], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const rpc = async (method, ...args) => (await (await fetch(`${B}/__mock/rpc/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) })).json()).result;
const book = (cane, nome, telefono) => fetch(`${B}/functions/v1/request`, { method: "POST", redirect: "manual", body: new URLSearchParams({ nome, telefono, email: "giulia@example.com", cane, giorni: "sabato" }) });
const status = (t) => page.waitForFunction((t) => document.querySelector("#status")?.innerText.includes(t), { timeout: 5000 }, t);
const fix = (dog, phone, email) => page.evaluate((dog, phone, email) => {
  const li = [...document.querySelectorAll("li[id^=req-]")].find((x) => x.querySelector("strong").textContent.includes(dog));
  const d = li.querySelector("[data-contact-fix]"); d.open = true;
  d.querySelector("input[type=tel]").value = phone; d.querySelector("input[type=email]").value = email;
  [...d.querySelectorAll("button")].find((b) => b.textContent.includes("Salva contatti")).click();
}, dog, phone, email);
const links = (dog) => page.evaluate((dog) => [...[...document.querySelectorAll("li[id^=req-]")].find((x) => x.querySelector("strong").textContent.includes(dog)).querySelectorAll("a")].map((a) => a.href).join(" "), dog);
const accept = async (dog) => { for (let i = 0; i < 2; i++) { await page.evaluate((dog) => [...[...document.querySelectorAll("li[id^=req-]")].find((x) => x.querySelector("strong").textContent.includes(dog)).querySelectorAll("button")].find((b) => b.textContent.trim() === "Accetta")?.click(), dog); await new Promise((r) => setTimeout(r, 400)); } };

try {
  await book("Zeta", "Giulia Rossi", "333 000 0000");
  await page.goto(`${B}/app/`); await page.waitForSelector("[data-contact-fix]");
  check("folded until she needs it", await page.$eval("[data-contact-fix]", (d) => !d.open));
  await fix("Zeta", "12", "giulia@example.com"); await status("non sembra un numero valido");
  check("a phone that cannot be right is refused, nothing saved", (await rpc("listInbox"))[0].payload.telefono === "333 000 0000");
  await page.evaluate(() => { document.querySelector("[data-contact-fix]").open = true; });
  check("no sideways scrolling at 390 px, form open", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/contact-fix.png`, fullPage: true });
  await fix("Zeta", "333 111 1111", "nuova@example.com"); await status("Contatti corretti.");
  check("Chiama and WhatsApp use the new number", /tel:3331111111/.test(await links("Zeta")) && /3331111111/.test((await links("Zeta")).replace(/tel:\d+/, "")));
  check("what the client wrote stays readable", await page.evaluate(() => document.querySelector("li[id^=req-]").textContent.includes("Telefono scritto dal cliente333 000 0000")));

  await accept("Zeta"); await status("Accettata");
  const dogId = (await rpc("listDogs", "Zeta"))[0].id;
  check("the new record has the corrected contacts", await (async () => { const o = (await rpc("getDog", dogId)).owner; return o.phone === "333 111 1111" && o.email === "nuova@example.com"; })());
  await fix("Zeta", "333 222 2222", "nuova@example.com"); await status("anche nella scheda");
  check("right after accepting: the record is corrected too", (await rpc("getDog", dogId)).owner.phone === "333 222 2222");
  check("and the message goes to the new number", /3332222222/.test((await links("Zeta")).replace(/tel:\d+/, "")));

  await book("Zeta", "Giulia Rossi", "333 999 9999");
  await page.goto(`${B}/app/richieste/`); await page.waitForSelector("[data-contact-fix]");
  check("an accepted request from before sends her to the record instead", (await page.$$("[data-contact-fix]")).length === 1);
  await fix("Zeta", "333 444 4444", "giulia@example.com"); await status("Contatti corretti.");
  await accept("Zeta"); await status("Accettata");
  const owner = (await rpc("getDog", dogId)).owner;
  check("a returning dog: only the corrected phone reaches its record", (await rpc("listDogs", "Zeta")).length === 1 && owner.phone === "333 444 4444" && owner.email === "nuova@example.com", JSON.stringify(owner));
  check("no page errors", errors.length === 0, errors.join("; "));
} catch (e) { check("script completed without exception", false, String(e)); }
finally { await browser.close(); server.kill(); }
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
