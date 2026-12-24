#!/usr/bin/env node
/**
 * node vendor/scripts/supabase.mjs --project <name> [--dir backend] <command…>
 * (in a project: `pnpm sb <command…>`)
 *
 * Runs the Supabase CLI as THIS project's client account, never as whoever is
 * logged in on the Mac. Every friend's backend lives in a Supabase account of
 * their own (plan/CONVENTIONS.md → "Supabase: one account per friend"); the
 * user operates all of them from one machine, so the CLI's single saved login
 * would sooner or later push one client's migrations into another's project.
 *
 *   token     store this project's personal access token (sbp_…) in the macOS
 *             keychain (service "factory-supabase", account <name>). Reads it from
 *             stdin: `pbpaste | pnpm sb token`, or type/paste it at the prompt.
 *   whoami    the projects that token can see (name, ref, status). Check it is
 *             the client's account before anything else.
 *   <other>   `supabase <other…>` in <dir>, with SUPABASE_ACCESS_TOKEN set to the
 *             project's token. With `<dir>/supabase/project.json` ({ "ref": … }):
 *             `link` gets `--project-ref <ref>` added (a different one is refused),
 *             and any command is refused while the folder is linked to another ref.
 *             Without project.json only token, whoami, orgs and projects run.
 *
 * Never falls back to the CLI's own login: no token in the keychain = refused.
 * Also refused, on any command: --project-ref/--project-id naming another project,
 * --db-url to anything but this machine, --workdir (another folder, another link).
 * SUPABASE_PROJECT_ID and SUPABASE_WORKDIR from the shell are not passed on.
 * The token never touches a file in the repo, argv or the screen.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const SERVICE = "factory-supabase";
const TOKEN_RE = /^sbp_[A-Za-z0-9_]{20,}$/;
const usage = "usage: supabase.mjs --project <name> [--dir backend] <token | whoami | supabase command…>";

const argv = process.argv.slice(2);
let project = "";
let dir = "backend";
const rest = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--project" && rest.length === 0) project = argv[++i] ?? "";
  else if (argv[i] === "--dir" && rest.length === 0) dir = argv[++i] ?? "";
  else rest.push(argv[i]);
}
// pnpm forwards a literal "--" in front of the arguments on some versions.
if (rest[0] === "--") rest.shift();

function fail(message) {
  console.error(`sb: ${message}`);
  process.exit(1);
}

if (!/^[a-z0-9-]+$/.test(project)) fail(`--project <name> missing or invalid.\n${usage}`);
if (rest.length === 0) fail(usage);
if (process.platform !== "darwin") fail("the token lives in the macOS keychain; this runs on the Mac only (CI never needs it).");

const backend = resolve(dir);
const supabaseDir = join(backend, "supabase");
if (!existsSync(supabaseDir)) fail(`${supabaseDir} not found (--dir).`);

function readToken() {
  try {
    const t = execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", project, "-w"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (TOKEN_RE.test(t)) return t;
  } catch {}
  fail(`no Supabase token for "${project}" in the keychain.\n` +
    `  In the CLIENT's Supabase account: Account → Access Tokens → Generate, copy it, then\n` +
    `  pbpaste | pnpm sb token`);
}

async function askToken() {
  if (!process.stdin.isTTY) {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    return data.trim();
  }
  // Typed or pasted at a prompt: nothing is echoed.
  process.stdout.write(`Access token for "${project}" (hidden): `);
  const rl = createInterface({ input: process.stdin, terminal: true });
  rl._writeToOutput = () => {};
  const line = await new Promise((done) => rl.question("", done));
  rl.close();
  process.stdout.write("\n");
  return line.trim();
}

async function api(path, token) {
  const res = await fetch(`https://api.supabase.com${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) fail(`Supabase API ${path} → HTTP ${res.status}. Token revoked or wrong?`);
  return res.json();
}

const projectFile = join(supabaseDir, "project.json");
const expected = existsSync(projectFile) ? JSON.parse(readFileSync(projectFile, "utf8")).ref : null;
if (expected !== null && !/^[a-z]{20}$/.test(expected ?? "")) fail(`${projectFile}: "ref" must be the 20-letter project ref.`);

const [cmd] = rest;

if (cmd === "token") {
  const token = await askToken();
  if (!TOKEN_RE.test(token)) fail("that is not a personal access token (sbp_…). Nothing stored.");
  const projects = await api("/v1/projects", token);
  // `security -i` reads the command from stdin: the token never appears in a process list.
  // -U replaces an existing item. Both values are validated above, so quoting is safe.
  const r = spawnSync("security", ["-i"], {
    input: `add-generic-password -U -s ${SERVICE} -a ${project} -l "Supabase token (${project})" -w ${token}\n`,
    encoding: "utf8",
  });
  if (r.status !== 0) fail(`keychain write failed: ${r.stderr || r.stdout}`);
  console.log(`Stored. The token sees ${projects.length} project(s): ${projects.map((p) => `${p.name} (${p.ref}, ${p.status})`).join(", ") || "none yet"}.`);
  process.exit(0);
}

const token = readToken();

if (cmd === "whoami") {
  const [orgs, projects] = await Promise.all([api("/v1/organizations", token), api("/v1/projects", token)]);
  console.log(`Organizations: ${orgs.map((o) => o.name).join(", ") || "none"}`);
  for (const p of projects) console.log(`  ${p.ref}  ${p.status.padEnd(16)} ${p.name}${p.ref === expected ? "   ← project.json" : ""}`);
  if (expected && !projects.some((p) => p.ref === expected)) fail(`project.json says ${expected}, which this token cannot see: wrong account?`);
  process.exit(0);
}

const args = [...rest];
// Flags that would take the CLI somewhere else than the project this folder names.
for (let i = 0; i < args.length; i++) {
  const m = args[i].match(/^--(project-ref|project-id|db-url|workdir)(?:=(.*))?$/s);
  if (!m) continue;
  const [, flag, inline] = m;
  const value = inline ?? args[i + 1] ?? "";
  if (flag === "workdir") fail("--workdir is refused: use --dir before the command.");
  if (flag === "db-url") {
    let host = "";
    try { host = new URL(value).hostname; } catch {}
    if (!["localhost", "127.0.0.1"].includes(host)) fail("--db-url to a remote database is refused: link the project and use --linked.");
  } else if (expected !== null && value !== expected) {
    fail(`refusing --${flag} ${value}: project.json says ${expected}.`);
  }
}
if (expected === null) {
  if (!["orgs", "projects", "--help", "-h"].includes(cmd)) {
    fail(`${projectFile} does not exist yet. Create the project, then write { "ref": "<ref>" } there.`);
  }
} else {
  const linkedFile = join(supabaseDir, ".temp", "project-ref");
  const linked = existsSync(linkedFile) ? readFileSync(linkedFile, "utf8").trim() : null;
  // `link` may follow a global flag (`--debug link`). A wrong ref was refused above.
  if (args.includes("link")) {
    if (!args.some((a) => /^--project-ref(=|$)/.test(a))) args.push("--project-ref", expected);
  } else if (linked && linked !== expected) {
    fail(`this folder is linked to ${linked}, project.json says ${expected}. Run: pnpm sb link`);
  }
}

const env = { ...process.env, SUPABASE_ACCESS_TOKEN: token };
delete env.SUPABASE_PROJECT_ID;
delete env.SUPABASE_WORKDIR;
const r = spawnSync("supabase", args, {
  cwd: backend,
  stdio: "inherit",
  env,
});
if (r.error) fail(`could not run supabase: ${r.error.message} (brew install supabase/tap/supabase)`);
process.exit(r.status ?? 1);
