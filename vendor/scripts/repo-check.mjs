#!/usr/bin/env node
/**
 * node vendor/scripts/repo-check.mjs [--dir <project>] [--no-git] [--max-mb <n>]
 *
 * What a standalone project's PUBLIC repo would contain, and whether any of it
 * should not be there. Every project repo is public (GitHub Pages on a free
 * account), so this is the last gate before client material leaks.
 *
 * The file list: in a git repo, `git ls-files --cached --others --exclude-standard`
 * (what is tracked plus what `git add .` would add — so a file committed BEFORE
 * it was git-ignored is still reported); elsewhere, or with --no-git, a walk of
 * the folder applying the project's .gitignore (the subset of the syntax the
 * factory's projects use: names, /anchored, dir/, *.ext, **, !negation).
 *
 * Fails on:
 *   - private folders that must never be published: plan/ (client notes),
 *     vendor/plan/ (the factory's rules: they name the other clients),
 *     ispiration/ and sito-attuale/ (client-supplied source material);
 *   - env files (but .env.example), keys and certificates;
 *   - office documents and chat exports (.docx, .xlsx, .pptx, WhatsApp…) anywhere;
 *     PDFs outside a public/ folder (a published menu or price list is fine);
 *   - text that looks like a secret (private key block, service-role key, tokens).
 * Warns on: files over --max-mb (default 2) — usually an unused original.
 *
 * Exit 1 on any failure. Wired as `pnpm repo:check`, in every pre-commit hook
 * and in `pnpm publish-site` (DECISIONS 2026-12-02).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const dir = resolve(opt("--dir", process.cwd()));
const maxBytes = Number(opt("--max-mb", "2")) * 1024 * 1024;
const useGit = !args.includes("--no-git") && existsSync(join(dir, ".git"));

/** Folders that are never published, wherever the project keeps them. */
const PRIVATE_DIRS = [
  ["plan/", "client notes (plan/ stays local)"],
  ["vendor/plan/", "the factory's CONVENTIONS/DECISIONS: they name the other clients"],
  ["ispiration/", "client-supplied source material"],
  ["sito-attuale/", "snapshot of the client's current site"],
  [".claude/", "local agent settings"],
];
const BAD_FILES = [
  [/(^|\/)\.env(\..+)?$/, (f) => !f.endsWith(".env.example"), "env file"],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, () => true, "key or certificate"],
  [/(^|\/)id_(rsa|ed25519|ecdsa)(\.pub)?$/, () => true, "SSH key"],
  [/\.(docx?|xlsx?|pptx?|odt|ods|pages|numbers|rtf)$/i, () => true, "office document (client material?)"],
  [/whatsapp/i, () => true, "chat export"],
  [/\.(sqlite3?|db|dump|bak|zip|7z|rar|psd|ai|sketch|fig)$/i, () => true, "archive, database or design source"],
  [/\.pdf$/i, (f) => !/(^|\/)public\//.test(f), "PDF outside a public/ folder"],
];
const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key block"],
  [/SERVICE_ROLE_KEY\s*[=:]\s*["']?eyJ/, "Supabase service-role key"],
  [/\bsk_live_[0-9A-Za-z]{10,}/, "Stripe live secret key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key"],
  [/\bgh[pousr]_[0-9A-Za-z]{30,}/, "GitHub token"],
  [/\bxox[abpr]-[0-9A-Za-z-]{10,}/, "Slack token"],
];
const TEXT = /\.(m?[jt]sx?|astro|json|ya?ml|toml|md|mdx|txt|html|css|sh|env\.example|sql)$|(^|\/)[^.]+$/i;

function gitFiles() {
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: dir, encoding: "utf8" });
  return out.split("\0").filter((f) => f && existsSync(join(dir, f)));
}

/** .gitignore lines → [regex, negated]. Enough for the factory's own files. */
function ignoreRules(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((line) => {
      const neg = line.startsWith("!");
      let p = neg ? line.slice(1) : line;
      const dirOnly = p.endsWith("/");
      if (dirOnly) p = p.slice(0, -1);
      const anchored = p.startsWith("/") || p.slice(0, -1).includes("/");
      p = p.replace(/^\//, "");
      const body = p
        .split("/")
        .map((seg) => (seg === "**" ? "(?:.+/)?" : seg.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]") + "/"))
        .join("")
        .replace(/\/$/, "");
      // A directory pattern matches the folder and everything under it.
      const re = new RegExp(`^${anchored ? "" : "(?:.+/)?"}${body}${dirOnly ? "/" : "(?:/|$)"}`);
      return [re, neg];
    });
}
function walkFiles() {
  const rules = existsSync(join(dir, ".gitignore")) ? ignoreRules(readFileSync(join(dir, ".gitignore"), "utf8")) : [];
  const ignored = (rel) => rules.reduce((hit, [re, neg]) => (re.test(rel) ? !neg : hit), false);
  const files = [];
  (function walk(abs) {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name === ".git") continue;
      const rel = relative(dir, join(abs, e.name)).split("\\").join("/");
      if (e.isDirectory()) {
        if (!ignored(rel + "/")) walk(join(abs, e.name));
      } else if (!ignored(rel)) files.push(rel);
    }
  })(dir);
  return files;
}

const files = (useGit ? gitFiles() : walkFiles()).sort();
const fails = [];
const warns = [];

for (const [d, why] of PRIVATE_DIRS) {
  const hit = files.filter((f) => f.startsWith(d) || (d === "ispiration/" && /(^|\/)ispiration\//.test(f)));
  if (hit.length) fails.push(`${d} would be published (${hit.length} file${hit.length > 1 ? "s" : ""}): ${why}`);
}
for (const f of files) {
  if (PRIVATE_DIRS.some(([d]) => f.startsWith(d))) continue;
  for (const [re, applies, what] of BAD_FILES) if (re.test(f) && applies(f)) fails.push(`${f}: ${what}`);
  const size = statSync(join(dir, f)).size;
  if (size > maxBytes) warns.push(`${f}: ${(size / 1024 / 1024).toFixed(1)} MB — still used? an original that could be smaller?`);
  if (size < 2 * 1024 * 1024 && TEXT.test(f) && !f.endsWith("pnpm-lock.yaml")) {
    const text = readFileSync(join(dir, f), "utf8");
    for (const [re, what] of SECRETS) if (re.test(text)) fails.push(`${f}: looks like a ${what}`);
  }
}

const name = relative(resolve(dir, ".."), dir) || dir;
console.log(`repo-check: ${name} — ${files.length} files would be public (${useGit ? "git" : ".gitignore walk"})`);
for (const w of warns) console.log(`  ! ${w}`);
for (const f of fails) console.log(`  ✗ ${f}`);
if (fails.length) {
  console.log(`repo-check: ${fails.length} problem(s). Ignore them in .gitignore; if already committed, also \`git rm -r --cached <path>\`.`);
  process.exit(1);
}
console.log("repo-check: nothing private would be published.");
