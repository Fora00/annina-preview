#!/usr/bin/env node
/**
 * node budget.mjs --dist <dir> [--base /repo/] [--limit 100] [route ...]
 *
 * First-visit weight of built pages against the < 100 KB budget in
 * plan/CONVENTIONS.md. Counts what a browser actually fetches on a first visit:
 * the document (gzipped), its stylesheets and preloads (fonts), external
 * scripts, and ONE variant per <img> — the smallest srcset candidate, a phone at
 * 1x, the common case. Text assets (css/js/svg/html) count gzipped, binaries raw.
 * Each URL counts once per page, as the browser fetches it once.
 * Merged from the per-site copies in angelo, amarti and annina; copied to
 * projects by `pnpm sync` as `vendor/scripts/budget.mjs`.
 *
 *   --dist   the built site (required). Build it first.
 *   --base   the base path it was built with (`/amarti/`); default SITE_BASE, else `/`.
 *            Asset URLs in the HTML carry it, so it is stripped to find the files.
 *   --limit  KB per page, default 100.
 *   route    one or more pages (`/`, `/giochi/`). None = EVERY built page.
 *
 * A referenced local file that is missing from dist is a FAILURE, never 0 KB:
 * a preview build checked without its base once "passed" at 2.7 KB because no
 * image or stylesheet was found (angelo, 2026-12-01). Pages come from the
 * `index.html` files in dist; Astro's i18n redirect stubs (meta refresh) are
 * skipped and listed, as in a11y.mjs. Exits 1 if any page is over the limit or
 * references a missing file. Pages that load external JS are flagged: the
 * zero-JS default needs a DECISIONS entry to break.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const args = process.argv.slice(2);
const valued = new Set(["--dist", "--base", "--limit"]);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const routes = args.filter((a, i) => !a.startsWith("--") && !valued.has(args[i - 1]));

const distArg = opt("dist");
if (!distArg) fail("--dist <dir> is required (the built site).");
const dist = resolve(distArg);
if (!existsSync(join(dist, "index.html"))) fail(`no built site at ${dist} — run the build first.`);
// "" for a root build, "/repo" for a project page.
const base = `/${opt("base", process.env.SITE_BASE ?? "/").replace(/^\/+|\/+$/g, "")}`.replace(/^\/$/, "");
const limit = Number(opt("limit", "100"));
if (!(limit > 0)) fail("--limit takes a positive number of KB.");

const TEXT = /\.(css|js|mjs|svg|html)$/;
const kb = (n) => (n / 1024).toFixed(1);

let pages;
if (routes.length) {
  pages = routes.map((r) => (r.startsWith("/") ? r : `/${r}`));
} else {
  const htmlFiles = walk(dist).filter((f) => f.endsWith("index.html")).sort();
  const stubs = htmlFiles.filter((f) => /<meta http-equiv="refresh"/i.test(readFileSync(join(dist, f), "utf8").slice(0, 600)));
  if (stubs.length) console.log(`budget: skipping ${stubs.length} i18n redirect stub(s): ${stubs.map((f) => "/" + f.slice(0, -"index.html".length)).join(" ")}`);
  pages = htmlFiles.filter((f) => !stubs.includes(f)).map((f) => "/" + f.slice(0, -"index.html".length));
}
// "0 pages, all within budget" is not a pass.
if (!pages.length) fail(`no pages to measure in ${dist}.`);

const results = pages.map(measure);
const width = Math.max(...results.map((r) => r.route.length), 10);
console.log(`budget: ${results.length} page(s), limit ${limit} KB${base ? `, base ${base}/` : ""}`);
for (const r of results) {
  const status = r.missing.length ? "MISSING" : r.total / 1024 > limit ? "OVER" : "ok";
  const js = r.jsRequests ? `  ${r.jsRequests} JS request(s)` : "";
  console.log(`  ${r.route.padEnd(width)} ${kb(r.total).padStart(7)} KB  ${status}${js}`);
}

const bad = results.filter((r) => r.missing.length || r.total / 1024 > limit);
for (const r of bad) {
  console.log(`\n${r.route}`);
  for (const [name, size] of r.rows) console.log(`  ${String(name).slice(-56).padEnd(58)}${kb(size).padStart(7)} KB`);
  console.log(`  ${"-".repeat(64)}`);
  console.log(`  ${"TOTAL".padEnd(58)}${kb(r.total).padStart(7)} KB / ${limit} KB`);
  if (r.missing.length) console.log(`  MISSING from dist (wrong --base?):\n    ${r.missing.join("\n    ")}`);
}
if (results.some((r) => r.jsRequests)) console.log("\nExternal JS on a page needs a DECISIONS entry (plan/CONVENTIONS.md → zero JS by default).");
console.log(bad.length ? `\nbudget: ${bad.length} page(s) failed.` : "\nbudget: all within budget.");
process.exit(bad.length ? 1 : 0);

function measure(route) {
  const file = join(dist, route.endsWith("/") ? `${route}index.html` : route);
  if (!existsSync(file)) fail(`no page ${route} in ${dist}.`);
  const html = readFileSync(file, "utf8");
  const missing = new Set();
  /** Local file size for a URL in the HTML, or null if it is not local. */
  const bytes = (url) => {
    if (!url.startsWith("/") || url.startsWith("//")) return null;
    const path = decodeURIComponent(url.split(/[?#]/)[0]);
    const local = base && path.startsWith(`${base}/`) ? path.slice(base.length) : path;
    const f = join(dist, local);
    if (!existsSync(f)) { missing.add(url); return 0; }
    const raw = readFileSync(f);
    return TEXT.test(local) ? gzipSync(raw).length : raw.length;
  };

  const rows = [["document (gzipped)", gzipSync(Buffer.from(html)).length]];
  // A URL is fetched once however often the page uses it (a logo in header and
  // footer; a preloaded hero that is also an <img>): count it once.
  const seen = new Set();
  const add = (url, size) => { if (!seen.has(url)) { seen.add(url); rows.push([url, size]); } };

  for (const m of html.matchAll(/<link[^>]+href="(\/[^"]+)"[^>]*>/g)) {
    if (/rel="(stylesheet|preload)"/.test(m[0])) add(m[1], bytes(m[1]) ?? 0);
  }

  // Inline scripts are already inside the document's gzipped size.
  const jsRequests = [...html.matchAll(/<script[^>]+src="/g)].length;
  for (const m of html.matchAll(/<script[^>]+src="(\/[^"]+)"[^>]*>/g)) add(m[1], bytes(m[1]) ?? 0);

  // One variant per image: srcset candidates are alternatives, not additions.
  for (const m of html.matchAll(/<img[^>]+>/g)) {
    const tag = m[0];
    const srcset = /srcset="([^"]+)"/.exec(tag);
    const candidates = srcset
      ? srcset[1].split(",").map((c) => c.trim().split(/\s+/)[0]).filter(Boolean)
      : [/src="([^"]+)"/.exec(tag)?.[1]].filter(Boolean);
    const sized = candidates.map((c) => [bytes(c), c]).filter(([size]) => size !== null);
    if (sized.length) {
      // A candidate already fetched (preloaded, or the same image earlier) costs nothing more.
      if (sized.some(([, c]) => seen.has(c))) continue;
      const [size, c] = sized.sort((a, b) => a[0] - b[0])[0];
      add(c, size);
    }
  }

  return { route, rows, total: rows.reduce((sum, [, size]) => sum + size, 0), missing: [...missing], jsRequests };
}

function walk(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]);
}

function fail(message) {
  console.error(`budget: ${message}`);
  process.exit(1);
}
