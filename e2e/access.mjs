// The entrance, on a real (not demo) build with a pretend Supabase: nothing opens before signing in;
// afterwards the device needs neither Supabase nor a network.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, root } from "./lib/index.mjs";

const PORT = 4450, B = `http://localhost:${PORT}`, out = [], errors = [];
const check = (n, ok, x = "") => { out.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  — " + x : ""}`); };
const dir = mkdtempSync(join(tmpdir(), "annina-app-"));
const build = (env) => execFileSync("pnpm", ["exec", "astro", "build", "--outDir", dir], { cwd: `${root}/app`, stdio: "pipe", env: { ...process.env, APP_BASE: "/app/", PUBLIC_DATA_MODE: "supabase", ...env } });
let refused = false; try { build({ PUBLIC_SUPABASE_URL: "", PUBLIC_SUPABASE_ANON_KEY: "" }); } catch { refused = true; }
check("a build with no sign-in configured is refused", refused);
build({ PUBLIC_SUPABASE_URL: B, PUBLIC_SUPABASE_ANON_KEY: "anon" });

let staff = [], hits = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: "u", aud: "authenticated", email: "annina@example.com" };
const session = () => ({ access_token: `${b64({ alg: "HS256" })}.${b64({ sub: "u", exp: Math.floor(Date.now() / 1000) + 3600 })}.x`, token_type: "bearer", expires_in: 3600, refresh_token: "r", user });
const types = { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png", ico: "image/x-icon", webmanifest: "application/manifest+json" };
const server = createServer(async (q, r) => {
  const json = (code, v) => { hits++; r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
  const path = new URL(q.url, B).pathname; let body = ""; for await (const c of q) body += c;
  if (path === "/auth/v1/token") return JSON.parse(body).password === "giusta-giusta" ? json(200, session()) : json(400, { error_code: "invalid_credentials", msg: "no" });
  if (path === "/rest/v1/staff") return json(200, staff);
  if (path === "/auth/v1/user") return json(200, user);
  if (path.startsWith("/auth/")) return json(200, {});
  const file = path.replace(/^\/app/, "") + (path.endsWith("/") ? "index.html" : "");
  try { const b = readFileSync(dir + file); r.writeHead(200, { "content-type": types[file.split(".").pop()] ?? "application/octet-stream" }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(PORT);

const browser = await launch();
try {
  const page = await browser.newPage(); page.on("pageerror", (e) => errors.push(String(e)));
  const at = (p) => page.waitForFunction((p) => location.pathname === p && document.documentElement.style.visibility !== "hidden", { timeout: 20000 }, `/app${p}`);
  const see = (t) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 20000 }, t);
  const signIn = async (pw) => { await page.$eval("#email", (e) => { e.value = "annina@example.com"; }); await page.$eval("#password", (e, v) => { e.value = v; }, pw); await page.click("#login button[type=submit]"); };
  for (const p of ["/", "/cani/", "/cani/nuovo/", "/cani/scheda/", "/appuntamenti/nuovo/", "/cliente/", "/calendario/", "/impostazioni/", "/tempi/", "/account/"]) { await page.goto(`${B}/app${p}`).catch(() => {}); await at("/login/"); }
  check("before signing in every page sends to the entrance", true);
  await signIn("sbagliata"); await see("Email o password non corretti"); check("a wrong password stays out", true);
  await signIn("giusta-giusta"); await see("non ha accesso"); await page.goto(`${B}/app/`).catch(() => {}); await at("/login/"); check("an account that is not staff stays out", true);
  // A tap before the page's script has arrived: the script is held back half a second.
  await page.setRequestInterception(true); const hold = (r) => { setTimeout(() => r.continue().catch(() => {}), r.resourceType() === "script" ? 500 : 0); }; page.on("request", hold);
  await page.goto(`${B}/app/login/`, { waitUntil: [] }).catch(() => {}); await page.waitForSelector("#login button[type=submit]"); await signIn("sbagliata"); await see("Email o password non corretti"); check("a tap before the script is ready is not lost", !page.url().includes("password"));
  page.off("request", hold); await page.setRequestInterception(false);
  staff = [{ email: "annina@example.com" }]; await signIn("giusta-giusta"); await at("/"); check("Annina gets in", true);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await page.goto(`${B}/app/account/`); await see("annina@example.com"); check("she can change her password", true);
  const before = hits; for (const p of ["/", "/cani/", "/tempi/"]) await page.goto(`${B}/app${p}`); await new Promise((r) => setTimeout(r, 500));
  check("daily pages never call Supabase", hits === before, `${hits - before} calls`);
  // The session dies and the network goes: the device is still hers.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k); });
  server.close(); server.closeAllConnections(); await page.setOfflineMode(true);
  await page.goto(`${B}/app/cani/nuovo/`); await page.waitForSelector("#breeds option"); await page.$eval("#f-name", (e) => { e.value = "Birillo"; }); await page.click("#new-dog button[type=submit]"); await at("/cani/scheda/"); await see("Birillo");
  check("no session, no Supabase, no network: she still works", true);
  await page.goto(`${B}/app/impostazioni/`); await page.click("#sign-out"); await see("Uscire da questo"); await page.evaluate(() => [...document.querySelectorAll("dialog button")].find((b) => b.textContent.includes("Sì")).click()); await at("/login/");
  await page.goto(`${B}/app/cani/`).catch(() => {}); await at("/login/"); check("after Esci the entrance is closed again", true);
  await signIn("giusta-giusta"); await see("serve internet"); check("offline, a first sign-in says what is missing", true);
  check("…and the records are still there", await page.evaluate(() => new Promise((r) => { const q = indexedDB.open("baubau-barber"); q.onsuccess = () => { const g = q.result.transaction("kv").objectStore("kv").get("state"); g.onsuccess = () => r(g.result.dogs.length === 1); }; })));
} catch (e) { check("script completed without exception", false, String(e).slice(0, 300)); }
check("no page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
await browser.close(); server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true });
console.log(`\n${out.filter(Boolean).length}/${out.length} passed`);
process.exitCode = out.every(Boolean) ? 0 : 1;
