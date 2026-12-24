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
 * it was git-ignored is still reported; where the staged copy differs from the
 * file on disk, both are read, because the staged one is what gets committed); elsewhere, or with --no-git, a walk of
 * the folder applying the project's .gitignore (the subset of the syntax the
 * factory's projects use: names, /anchored, dir/, *.ext, **, !negation).
 *
 * Fails on:
 *   - private folders that must never be published: plan/ (client notes; at the
 *     root or directly under site/, app/, backend/, e2e/), vendor/plan/ (the
 *     factory's rules: they name the other clients), and at any depth ispiration/,
 *     sito-attuale/ (client-supplied source material) and .claude/;
 *   - env files (but .env.example), keys and certificates;
 *   - office documents and chat exports (.docx, .xlsx, .pptx, WhatsApp…) anywhere;
 *     PDFs, contact and mail exports, and CSVs named like a list of people,
 *     outside a public/ folder (a published menu or price list is fine);
 *   - text that looks like a secret, in every non-binary file (private key block,
 *     Supabase access/secret/service-role key, database URL with a password, tokens).
 * Warns on: files over --max-mb (default 2) — usually an unused original.
 *
 * Exit 1 on any failure. Wired as `pnpm repo:check`, in every pre-commit hook
 * and in `pnpm publish-site` (DECISIONS 2026-12-02).
 */
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const dir = resolve(opt("--dir", process.cwd()));
const maxBytes = Number(opt("--max-mb", "2")) * 1024 * 1024;
const useGit = !args.includes("--no-git") && existsSync(join(dir, ".git"));

/** Folders that are never published: [label, path pattern, why]. */
const PRIVATE_DIRS = [
  // Not at any depth: a site may well have a page folder called plan/.
  ["plan/", /^((site|app|backend|e2e)\/)?plan\//i, "client notes (plan/ stays local)"],
  ["vendor/plan/", /^vendor\/plan\//i, "the factory's CONVENTIONS/DECISIONS: they name the other clients"],
  ["ispiration/", /(^|\/)ispiration\//i, "client-supplied source material"],
  ["sito-attuale/", /(^|\/)sito-attuale\//i, "snapshot of the client's current site"],
  [".claude/", /(^|\/)\.claude\//i, "local agent settings"],
];
const isPublic = (f) => /(^|\/)public\//.test(f);
const BAD_FILES = [
  [/(^|\/)\.env(\..+)?$|\.env$|(^|\/)\.envrc$/, (f) => !f.endsWith(".env.example"), "env file"],
  [/\.(pem|key|p8|p12|pfx|jks|keystore)$/i, () => true, "key or certificate"],
  [/(^|\/)id_(rsa|ed25519|ecdsa)(\.pub)?$/, () => true, "SSH key"],
  [/\.(docx?|xlsx?|pptx?|odt|ods|pages|numbers|rtf)$/i, () => true, "office document (client material?)"],
  [/whatsapp/i, () => true, "chat export"],
  [/\.(sqlite3?|db|dump|bak|zip|tar|tgz|gz|7z|rar|psd|ai|sketch|fig)$/i, () => true, "archive, database or design source"],
  [/\.pdf$/i, (f) => !isPublic(f), "PDF outside a public/ folder"],
  [/\.(vcf|eml|mbox)$/i, (f) => !isPublic(f), "contacts or mail export outside a public/ folder"],
  // Not every CSV: only the ones named like a list of people.
  [/(clienti|contatti|iscritti|soci|customers|contacts|subscribers)[^/]*\.(csv|tsv)$/i, (f) => !isPublic(f), "list of people outside a public/ folder"],
];
const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key block"],
  [/SERVICE_ROLE_KEY\s*[=:]\s*["']?eyJ/, "Supabase service-role key"],
  [/\bsb_secret_[0-9A-Za-z_-]{20,}/, "Supabase secret key"],
  [/\bsbp_[0-9a-f]{40}|\bsbp_(oauth_)?[0-9A-Za-z_]{30,}/, "Supabase access token"],
  // Placeholders ([YOUR-PASSWORD], <pwd>, ${PWD}) and a local database do not count.
  [/\bpostgres(ql)?:\/\/[^\s:@/"'`]+:[^\s@/"'`<>\[\]{}$*]+@(?!localhost|127\.0\.0\.1)/, "database URL with a password"],
  [/\bsk_live_[0-9A-Za-z]{10,}/, "Stripe live secret key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key"],
  [/\bgh[pousr]_[0-9A-Za-z]{30,}|\bgithub_pat_[0-9A-Za-z_]{30,}/, "GitHub token"],
  [/\bxox[abpr]-[0-9A-Za-z-]{10,}/, "Slack token"],
];
const MAX_SCAN = 2 * 1024 * 1024;

/** A JWT whose payload says service_role, whatever the variable is called. The CLI's public demo key is not one. */
function hasServiceRoleJwt(text) {
  for (const [, payload] of text.matchAll(/\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g)) {
    try {
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      if (claims.role === "service_role" && claims.iss !== "supabase-demo") return true;
    } catch {}
  }
  return false;
}

/** What in this content looks like a secret. Binary content (a NUL byte) is skipped. */
function secretsIn(buffer) {
  if (buffer.length >= MAX_SCAN || buffer.includes(0)) return [];
  const text = buffer.toString("utf8");
  const found = SECRETS.filter(([re]) => re.test(text)).map(([, what]) => what);
  if (hasServiceRoleJwt(text)) found.push("Supabase service-role key");
  return [...new Set(found)];
}

const git = (...a) => execFileSync("git", a, { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
const paths = (out) => out.toString("utf8").split("\0").filter(Boolean);
/** lstat, or null when there is no such file on disk (a link is not followed). */
const onDisk = (f) => lstatSync(join(dir, f), { throwIfNoEntry: false }) ?? null;

/** Tracked, staged and addable. A file staged and then removed from disk is still listed: it will be committed. */
function gitFiles() {
  return [...new Set(paths(git("ls-files", "-z", "--cached", "--others", "--exclude-standard")))];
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

for (const [d, re, why] of PRIVATE_DIRS) {
  const hit = files.filter((f) => re.test(f));
  if (hit.length) fails.push(`${d} would be published (${hit.length} file${hit.length > 1 ? "s" : ""}): ${why}`);
}
// Where the index differs from the disk, the index is what `git commit` takes.
const staged = new Set(useGit ? paths(git("diff", "--name-only", "-z", "--relative")) : []);
for (const f of files) {
  if (PRIVATE_DIRS.some(([, re]) => re.test(f))) continue;
  for (const [re, applies, what] of BAD_FILES) if (re.test(f) && applies(f)) fails.push(`${f}: ${what}`);
  const found = new Set();
  const stat = onDisk(f);
  if (stat?.isSymbolicLink()) warns.push(`${f}: a symlink — git publishes the path it points to, not the file`);
  else if (stat?.isFile()) {
    if (stat.size > maxBytes) warns.push(`${f}: ${(stat.size / 1024 / 1024).toFixed(1)} MB — still used? an original that could be smaller?`);
    if (stat.size < MAX_SCAN && !f.endsWith("pnpm-lock.yaml")) for (const what of secretsIn(readFileSync(join(dir, f)))) found.add(what);
  }
  if (staged.has(f) && !f.endsWith("pnpm-lock.yaml")) for (const what of secretsIn(git("cat-file", "blob", `:./${f}`))) found.add(what);
  for (const what of found) fails.push(`${f}: looks like a ${what}`);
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
