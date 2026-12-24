#!/usr/bin/env node
/**
 * node responsive.mjs --package <name> [--dist <dir>] [--base /repo/] [--widths 320,390,768,1280] [--shots <dir>]
 *
 * Responsive gate over EVERY built page, at phone, tablet and desktop widths
 * (the user, 2026-12-02: "all website should have a check for responsiveness").
 * Copied to projects by `pnpm sync` as `vendor/scripts/responsive.mjs`, next to
 * the a11y gate, and runs the same way (same server, same Chrome, same flags).
 *
 * A page fails at a width when:
 *   1. it scrolls sideways: the document is wider than the viewport. The report
 *      names the outermost elements that stick out, with their selector and width.
 *   2. a control is smaller than 24×24 CSS px (WCAG 2.2 SC 2.5.8, AA): buttons,
 *      fields, selects, summaries and links that are not inline in a sentence
 *      (inline links are exempt by the criterion). Hidden and sr-only ones skipped.
 *      The criterion's spacing exception applies: a smaller target passes when a
 *      24 px circle centred on it touches no other target (nor another small
 *      target's circle) — a lone link or a checkbox beside its label is fine.
 *
 *   --package  the pnpm package that has `pa11y-ci` (it brings puppeteer). The site.
 *   --dist     the built site, default `<package dir>/dist`. Build it first.
 *   --base     the base path it was built with, default `/`.
 *   --widths   comma-separated viewport widths, default 320,390,768,1280.
 *   --shots    a folder: saves a full-page PNG per page and width, to look at.
 *
 * Chrome: PUPPETEER_EXECUTABLE_PATH, else the usual install paths; none found →
 * says so and exits 0 locally, 1 when `CI` is set (a gate that did not run must
 * not turn a publish green). Exits 1 if any page fails at any width.
 */
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const pkg = opt("package");
if (!pkg) fail("--package <name> is required (the package that has pa11y-ci).");
const base = `/${opt("base", "/").replace(/^\/+|\/+$/g, "")}/`.replace("//", "/");
const widths = opt("widths", "320,390,768,1280").split(",").map(Number);
if (!widths.every((w) => Number.isInteger(w) && w >= 200)) fail("--widths takes whole numbers ≥ 200, comma-separated.");
const shots = opt("shots");
if (shots) mkdirSync(shots, { recursive: true });

const pkgDir = findPackage(process.cwd(), pkg);
if (!pkgDir) fail(`no package called ${pkg} under ${process.cwd()}.`);
const dist = resolve(opt("dist", join(pkgDir, "dist")));
if (!existsSync(join(dist, "index.html"))) fail(`no built site at ${dist} — run the build first.`);

const chrome = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((c) => c && existsSync(c));
if (!chrome) {
  if (process.env.CI) fail("Chrome not found: nothing was checked (set PUPPETEER_EXECUTABLE_PATH).");
  console.log("responsive: Chrome not found, skipping (set PUPPETEER_EXECUTABLE_PATH).");
  process.exit(0);
}

// puppeteer comes with pa11y-ci (pnpm keeps it out of the site's own node_modules).
let puppeteer;
try {
  const pa11y = realpathSync(join(pkgDir, "node_modules", "pa11y-ci", "package.json"));
  puppeteer = createRequire(pa11y)("puppeteer");
} catch {
  fail(`could not load puppeteer through ${pkg}'s pa11y-ci — is it a devDependency, and installed?`);
}

// Same page list as the a11y gate: every index.html except Astro's i18n redirect stubs.
const isRedirectStub = (file) => /<meta http-equiv="refresh"/i.test(readFileSync(join(dist, file), "utf8").slice(0, 600));
const htmlFiles = walk(dist).filter((f) => f.endsWith("index.html")).sort();
const stubs = htmlFiles.filter(isRedirectStub);
const pages = htmlFiles.filter((f) => !stubs.includes(f)).map((f) => f.slice(0, -"index.html".length));

if (!pages.length) fail(`no pages to check in ${dist}.`);
// A build checked under the wrong base is served without CSS: nothing measured is real.
const unstyled = missingStylesheets(pages);
if (unstyled.length) fail(`stylesheet(s) not found under base ${base} — wrong --base?\n  ${unstyled.join("\n  ")}`);

const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".json": "application/json", ".xml": "application/xml",
  ".webmanifest": "application/manifest+json" };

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

/** Runs in the page. Returns the problems at the current viewport width. */
function inspect() {
  const vw = document.documentElement.clientWidth;
  const problems = [];
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 && r.height <= 1) return false; // sr-only and friends
    if (s.position === "absolute" && s.clip && s.clip !== "auto") return false;
    return el.closest("[hidden], dialog:not([open]), details:not([open]) > :not(summary)") === null;
  };
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = [...el.classList].slice(0, 2);
    if (cls.length) s += "." + cls.join(".");
    const text = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("alt") || "").trim().replace(/\s+/g, " ");
    return text ? `${s} "${text.slice(0, 40)}"` : s;
  };
  // Something that clips or scrolls its own overflow is not page overflow.
  const contained = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return true;
    }
    return false;
  };

  const docWidth = document.documentElement.scrollWidth;
  if (docWidth > vw + 1) {
    const out = [...document.body.querySelectorAll("*")].filter((el) => {
      if (!visible(el) || contained(el)) return false;
      const r = el.getBoundingClientRect();
      return r.right > vw + 1 || r.left < -1;
    });
    // Outermost offenders only: a child of an offender says nothing new.
    const roots = out.filter((el) => !out.some((o) => o !== el && o.contains(el))).slice(0, 5);
    problems.push(`scrolls sideways: page ${docWidth}px in a ${vw}px viewport` +
      roots.map((el) => `\n      ${describe(el)} → ${Math.round(el.getBoundingClientRect().width)}px wide, right edge ${Math.round(el.getBoundingClientRect().right)}px`).join(""));
  }

  const controls = [...document.querySelectorAll("button, input:not([type=hidden]), select, textarea, summary, a[href]")]
    .filter((el) => visible(el) && !el.matches(".sr-only-focusable, .sr-only"));
  const boxes = controls.map((el) => el.getBoundingClientRect());
  const undersized = controls.filter((el, i) => {
    if (el.tagName === "A" && getComputedStyle(el).display === "inline") return false; // inline in text: exempt
    return boxes[i].width < 24 - 0.5 || boxes[i].height < 24 - 0.5;
  });
  // Spacing exception (SC 2.5.8): an undersized target passes when a 24 px circle
  // centred on it intersects no other target and no other undersized target's circle.
  const centre = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const circleHitsRect = ([cx, cy], r) => {
    const dx = cx - Math.max(r.left, Math.min(cx, r.right));
    const dy = cy - Math.max(r.top, Math.min(cy, r.bottom));
    return dx * dx + dy * dy < 12 * 12;
  };
  const small = undersized.filter((el) => {
    const c = centre(el.getBoundingClientRect());
    return controls.some((other, j) => {
      if (other === el || other.contains(el) || el.contains(other)) return false;
      // A label's own control, or a control inside the same label, is one target.
      if (el.labels && [...el.labels].some((l) => l.contains(other))) return false;
      if (circleHitsRect(c, boxes[j])) return true;
      if (!undersized.includes(other)) return false;
      const [ox, oy] = centre(boxes[j]);
      return (ox - c[0]) ** 2 + (oy - c[1]) ** 2 < 24 * 24;
    });
  });
  for (const el of small.slice(0, 8)) {
    const r = el.getBoundingClientRect();
    problems.push(`target ${Math.round(r.width)}×${Math.round(r.height)}px (< 24×24): ${describe(el)}`);
  }
  if (small.length > 8) problems.push(`…and ${small.length - 8} more small targets`);
  return problems;
}

let failed = 0;
const browser = await puppeteer.launch({ executablePath: chrome, args: ["--no-sandbox"] });
try {
  console.log(`responsive: ${pages.length} pages × ${widths.length} widths (${widths.join(", ")} px)${stubs.length ? `, ${stubs.length} i18n redirect stub(s) skipped` : ""}`);
  const page = await browser.newPage();
  // setViewport reloads when isMobile flips (390 → 768), with this default, not goto's timeout.
  page.setDefaultNavigationTimeout(60000);
  for (const p of pages) {
    const found = [];
    for (const width of widths) {
      try {
        // Blank first: that reload would otherwise be of the previous page, and fail this one.
        await page.goto("about:blank");
        await page.setViewport({ width, height: width < 768 ? 844 : 900, isMobile: width < 768, hasTouch: width < 768 });
        await page.goto(`${origin}${base}${p}`, { waitUntil: "networkidle0" });
        for (const problem of await page.evaluate(inspect)) found.push(`  @${width}px ${problem}`);
        if (shots) await page.screenshot({ path: join(shots, `${(p || "home").replace(/\/$/, "").replace(/\W+/g, "_")}@${width}.png`), fullPage: true });
      } catch (error) {
        // One slow page fails on its own; the others are still checked.
        if (error.name !== "TimeoutError") throw error;
        found.push(`  @${width}px not checked: ${error.message}`);
      }
    }
    if (found.length) {
      failed++;
      console.log(` ✘ ${base}${p}\n${found.join("\n")}`);
    } else console.log(` ✔ ${base}${p}`);
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `✘ ${failed}/${pages.length} pages have responsive problems` : `✔ ${pages.length}/${pages.length} pages pass at every width`);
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
  console.error(`responsive: ${message}`);
  process.exit(1);
}
