#!/usr/bin/env node
/**
 * node vendor/scripts/golive.mjs [--offline]      (in a project: `pnpm golive`)
 *
 * The conditions a project must meet before it is LIVE (real visitors, real
 * data), checked against the stage the project declares in its root
 * package.json: `"factory": { "stage": "preview" | "live" }`.
 *
 *   preview → every unmet condition is a WARNING (exit 0): the list of what is
 *             left before going live.
 *   live    → every unmet condition is an ERROR (exit 1).
 * A stage that is declared but is neither of the two (a typo) is an error too:
 * "Live" must not be read as "still a preview".
 *
 * Conditions (plan/CONVENTIONS.md → "Going live: `pnpm golive`"):
 *   - the stage is declared
 *   - live builds are not preview builds (no PUBLIC_DEMO=1 in the workflows)
 *   - no review marks (`<PreviewNote>`, design system) left in site/src or app/src
 *   and, for a project with `backend/supabase/`:
 *   - `pnpm sb` is wired, `backend/supabase/project.json` names the ref
 *   - a keep-alive workflow on a schedule (not needed once the org is on a paid plan)
 *   online, on the Mac only (skipped with --offline and in CI):
 *   - the project's own token (keychain, `pnpm sb token`) sees the project and it is ACTIVE
 *   - the project is NOT in the user's personal account (the Supabase CLI's own login)
 *
 * CI runs `pnpm golive --offline` before building: a live project cannot be
 * deployed as a preview build or without its keep-alive. The account checks
 * need the keychain, so run `pnpm golive` on the Mac before switching to live.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const offline = process.argv.includes("--offline") || !!process.env.CI || process.platform !== "darwin";

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const project = String(pkg.name ?? "").replace(/-project$/, "");
const stage = pkg.factory?.stage;
const live = stage === "live";
const badStage = stage !== undefined && stage !== "preview" && stage !== "live";

const results = [];
/** ok: condition met; what: the condition; fix: how to meet it. */
const check = (ok, what, fix = "") => results.push({ ok, what, fix });
const info = (what) => results.push({ ok: null, what });

check(stage === "preview" || stage === "live", `stage declared (${stage ?? "none"})`,
  `add "factory": { "stage": "preview" } (or "live") to package.json`);

// --- builds -------------------------------------------------------------------
const wfDir = join(root, ".github", "workflows");
const workflows = existsSync(wfDir)
  ? readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)).map((f) => ({ f, text: stripComments(readFileSync(join(wfDir, f), "utf8")) }))
  : [];
const demo = workflows.filter(({ text }) => /PUBLIC_DEMO\s*[:=]\s*["']?1/.test(text)).map(({ f }) => f);
if (live) check(demo.length === 0, "a real build, not a preview (no PUBLIC_DEMO=1)", `remove PUBLIC_DEMO from ${demo.join(", ")}`);
else info(demo.length ? `preview build (PUBLIC_DEMO=1 in ${demo.join(", ")})` : "no PUBLIC_DEMO in the workflows");

// --- content --------------------------------------------------------------------
// A `PreviewNote` (design system) marks something the client still has to supply.
// The mark disappears from a production build, the placeholder it wraps does not:
// a live site must have none left.
const marked = [];
for (const dir of ["site/src", "app/src"]) {
  for (const file of walk(join(root, dir))) {
    if (!/\.(astro|mdx?)$/.test(file)) continue;
    const n = (readFileSync(file, "utf8").match(/<PreviewNote\b/g) ?? []).length;
    if (n) marked.push(`${file.slice(root.length + 1)} (${n})`);
  }
}
check(marked.length === 0, "no review marks left (`<PreviewNote>`)",
  `replace the placeholders the client has now supplied and drop the marks: ${marked.join(", ")}`);

// --- backend --------------------------------------------------------------------
const supabaseDir = join(root, "backend", "supabase");
if (existsSync(supabaseDir)) {
  check(/vendor\/scripts\/supabase\.mjs/.test(pkg.scripts?.sb ?? ""), "`pnpm sb` wired",
    `"sb": "node vendor/scripts/supabase.mjs --project ${project} --dir backend" in package.json`);

  const projectFile = join(supabaseDir, "project.json");
  let ref = existsSync(projectFile) ? JSON.parse(readFileSync(projectFile, "utf8")).ref : null;
  check(/^[a-z]{20}$/.test(ref ?? ""), "backend/supabase/project.json names the project ref",
    "create the project in the client's own account, then write { \"ref\": \"…\" }");
  if (!ref) {
    // Still find out where the backend is today, from the URL the builds use.
    for (const f of ["app/.env", "site/.env"]) {
      const m = existsSync(join(root, f)) && readFileSync(join(root, f), "utf8").match(/https:\/\/([a-z]{20})\.supabase\.co/);
      if (m) { ref = m[1]; info(`backend in use today: ${ref} (from ${f})`); break; }
    }
  }

  const keepalive = workflows.find(({ text }) => /^\s*schedule:/m.test(text) && /cron:/.test(text) && /functions\/v1|rest\/v1/.test(text));
  let paid = false;

  if (offline) {
    info("account checks skipped (--offline / CI): run `pnpm golive` on the Mac");
  } else if (ref) {
    const own = keychain("factory-supabase", project);
    const personal = cliLogin();
    if (own) {
      const p = await api(`/v1/projects/${ref}`, own);
      check(!!p, "the project's own token (pnpm sb token) sees the project", "wrong account or token: `pnpm sb whoami`");
      if (p) {
        check(p.status === "ACTIVE_HEALTHY", `project active (${p.status})`, "restore it from its account (dashboard → Restore)");
        const org = await api(`/v1/organizations/${p.organization_id}`, own);
        if (org?.plan) { paid = org.plan !== "free"; info(`organization plan: ${org.plan}`); }
      }
    } else {
      check(false, "the project's own token is in the keychain", "pbpaste | pnpm sb token");
    }
    if (personal) {
      const mine = await api(`/v1/projects/${ref}`, personal, true);
      if (mine === undefined) check(false, "personal-account check ran", "Supabase API unreachable: retry online");
      else check(!mine, "not in your personal Supabase account",
        "move it to an account of the client's own (CONVENTIONS → Supabase: one account per friend)");
    } else {
      info("Supabase CLI not logged in here: cannot tell whether the project is in your personal account");
    }
  }

  check(!!keepalive || paid, `keep-alive on a schedule${keepalive ? ` (${keepalive.f})` : ""}${paid ? " — not needed on a paid plan" : ""}`,
    ".github/workflows/keepalive.yml: every 3 days, a public request that reads the database, fails if not 2xx");
}

// --- report --------------------------------------------------------------------
console.log(`golive: ${project} — stage ${stage ?? "?"}${offline ? " (offline)" : ""}`);
let bad = 0;
for (const r of results) {
  if (r.ok === null) { console.log(`  · ${r.what}`); continue; }
  if (r.ok) { console.log(`  ✓ ${r.what}`); continue; }
  bad++;
  console.log(`  ${live || badStage ? "✗" : "!"} ${r.what}\n      → ${r.fix}`);
}
if (badStage) console.log(`Unknown stage "${stage}": write "preview" or "live".`);
else if (bad === 0) console.log(live ? "Live: every condition met." : "Every live condition is already met.");
else if (live) console.log(`${bad} condition(s) not met for a LIVE project.`);
else console.log(`${bad} thing(s) left before this can go live (warnings only while in preview).`);
process.exit(badStage || (live && bad) ? 1 : 0);

// --- helpers --------------------------------------------------------------------
/** YAML without comments, so a comment that mentions PUBLIC_DEMO=1 or a schedule does not count. */
function stripComments(yaml) {
  return yaml.split("\n").map((line) => line.replace(/(^|\s)#.*$/, "")).join("\n");
}

function keychain(service, account) {
  try {
    const args = ["find-generic-password", "-s", service, ...(account ? ["-a", account] : []), "-w"];
    return execFileSync("security", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/** The Supabase CLI's own login = the user's personal account. Stored by go-keyring, sometimes base64. */
function cliLogin() {
  let t = keychain("Supabase CLI");
  if (!t) return null;
  t = t.replace(/^go-keyring-base64:/, "");
  if (!t.startsWith("sbp_")) {
    try { t = Buffer.from(t, "base64").toString("utf8").trim(); } catch { return null; }
  }
  return t.startsWith("sbp_") ? t : null;
}

/** The JSON on 2xx, null on 403/404 (not visible to this token), undefined if the API could not be asked. */
async function api(path, token, strict = false) {
  try {
    const res = await fetch(`https://api.supabase.com${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return res.json();
    if (!strict || res.status === 403 || res.status === 404) return null;
    return undefined;
  } catch {
    return strict ? undefined : null;
  }
}

/** Every file under `dir` (none if it does not exist), skipping dependencies and build output. */
function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".astro"].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}
