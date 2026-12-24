#!/usr/bin/env node
/**
 * node a11y.mjs --package <name> [--dist <dir>] [--base /repo/] [--only light|dark]
 *
 * WCAG 2 AA gate (pa11y-ci, HTML_CodeSniffer) over EVERY built page, in light
 * AND dark mode: Chrome is forced to each colour scheme, so a palette that is
 * fine on paper but fails in the dark is caught. Promoted from letizia
 * (DECISIONS 2026-12-01); copied to projects by `pnpm sync` as
 * `vendor/scripts/a11y.mjs`.
 *
 *   --package  the pnpm package that lists `pa11y-ci` as a devDependency (the site).
 *   --dist     the built site, default `<package dir>/dist`. Build it first.
 *   --base     the base path it was built with (`/letizia-website/`), default `/`.
 *              The pages are served under it so CSS and images resolve: contrast
 *              checks on an unstyled page mean nothing.
 *
 * Pages come from the `index.html` files in dist, not from the sitemap: a demo
 * build has none. Chrome: PUPPETEER_EXECUTABLE_PATH, else the usual install paths;
 * none found → says so and exits 0 locally, 1 when
 * `CI` is set (a gate that did not run must not turn a publish green). Exits 1 if any page fails.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const pkg = opt("package");
if (!pkg) fail("--package <name> is required (the package that has pa11y-ci).");
const base = `/${opt("base", "/").replace(/^\/+|\/+$/g, "")}/`.replace("//", "/");
const only = opt("only");
const schemes = only ? [only] : ["light", "dark"];
if (!schemes.every((s) => s === "light" || s === "dark")) fail("--only takes light or dark.");

const pkgDir = findPackage(process.cwd(), pkg);
const dist = resolve(opt("dist", join(pkgDir ?? ".", "dist")));
if (!existsSync(join(dist, "index.html"))) fail(`no built site at ${dist} — run the build first.`);

const chrome = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((c) => c && existsSync(c));
if (!chrome) {
  if (process.env.CI) fail("Chrome not found: nothing was checked (set PUPPETEER_EXECUTABLE_PATH).");
  console.log("a11y: Chrome not found, skipping (set PUPPETEER_EXECUTABLE_PATH).");
  process.exit(0);
}

// Astro's i18n fallback writes a redirect stub (meta refresh, no lang) for every
// page a locale lacks. Those are not pages of the site: they are skipped and
// counted, so a real page can never hide among them.
const isRedirectStub = (file) => /<meta http-equiv="refresh"/i.test(readFileSync(join(dist, file), "utf8").slice(0, 600));
const htmlFiles = walk(dist).filter((f) => f.endsWith("index.html")).sort();
const stubs = htmlFiles.filter(isRedirectStub);
const pages = htmlFiles.filter((f) => !stubs.includes(f)).map((f) => f.slice(0, -"index.html".length));
if (stubs.length) console.log(`a11y: skipping ${stubs.length} i18n redirect stub(s): ${stubs.map((f) => "/" + f.slice(0, -"index.html".length)).join(" ")}`);

if (!pages.length) fail(`no pages to check in ${dist}.`);
// A build checked under the wrong base is served without CSS, and then passes.
const unstyled = missingStylesheets(pages);
if (unstyled.length) fail(`stylesheet(s) not found under base ${base} — wrong --base?\n  ${unstyled.join("\n  ")}`);

const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".json": "application/json", ".xml": "application/xml" };

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (!path.startsWith(base)) return void res.writeHead(404).end();
  let file = join(dist, path.slice(base.length));
  if (!file.startsWith(dist)) return void res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const tmp = mkdtempSync(join(tmpdir(), "a11y-"));

let failed = false;
try {
  for (const scheme of schemes) {
    console.log(`a11y: ${pages.length} pages, ${scheme} mode`);
    const config = join(tmp, `pa11y-${scheme}.json`);
    writeFileSync(config, JSON.stringify({
      defaults: {
        standard: "WCAG2AA",
        timeout: 60000,
        // Blink: preferredColorScheme 0 = dark, 1 = light.
        chromeLaunchConfig: { args: ["--no-sandbox", `--blink-settings=preferredColorScheme=${scheme === "dark" ? 0 : 1}`] },
      },
      urls: pages.map((p) => `${origin}${base}${p}`),
    }));
    // Async spawn, never spawnSync: the server above lives in THIS event loop and
    // must keep answering while pa11y (a child process) requests the pages.
    const run = await new Promise((done) => {
      const child = spawn("pnpm", ["--filter", pkg, "exec", "pa11y-ci", "--config", config], {
        stdio: "inherit",
        env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: "true", PUPPETEER_EXECUTABLE_PATH: chrome },
      });
      child.on("exit", (code) => done(code));
    });
    if (run !== 0) failed = true;
  }
} finally {
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);

/** Local stylesheet hrefs of those pages that the server would answer 404 to. */
function missingStylesheets(list) {
  const missing = new Set();
  for (const p of list) {
    for (const [tag] of readFileSync(join(dist, p, "index.html"), "utf8").matchAll(/<link\b[^>]*>/g)) {
      const href = /\srel="stylesheet"/.test(tag) && /\shref="(\/(?!\/)[^"?#]*)/.exec(tag)?.[1];
      if (href && !(href.startsWith(base) && existsSync(join(dist, decodeURIComponent(href.slice(base.length)))))) missing.add(href);
    }
  }
  return [...missing];
}

function walk(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]);
}

/** The folder of the workspace package called `name`, searched from cwd (two levels deep). */
function findPackage(root, name) {
  const candidates = [root, ...readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
    .flatMap((e) => [join(root, e.name), ...safeDirs(join(root, e.name))])];
  return candidates.find((dir) => {
    try { return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === name; } catch { return false; }
  });
}
function safeDirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
      .map((e) => join(dir, e.name));
  } catch { return []; }
}

function fail(message) {
  console.error(`a11y: ${message}`);
  process.exit(1);
}
