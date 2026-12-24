#!/usr/bin/env node
/**
 * node vendor/scripts/vendor-sync.mjs        (first step of every project's pre-commit)
 *
 * Brings `vendor/` up to date with the factory before a commit, automatically,
 * and stages the result so it goes into the same commit (the user, 2026-12-02:
 * "nel precommit di ogni progetto dovrebbe esserci un modo per sincronizzare il
 * vendor in automatico").
 *
 *   - Finds the factory: $FACTORY_DIR, else the nearest parent folder that holds
 *     scripts/sync.mjs + common/ + design-system/. Not found (a clone on another
 *     machine, CI) → says so and exits 0: the commit goes on with vendor/ as is,
 *     and `pnpm vendor:check` still refuses a hand edit.
 *   - Runs the factory's `sync.mjs <project> --check` first. A hand edit in
 *     vendor/ (drift) BLOCKS the commit: move it into the factory, never --force here.
 *     Up to date → nothing is written.
 *   - Behind → runs the sync, then `pnpm install` if a vendored package.json
 *     changed (so the lockfile follows), and `git add vendor/ pnpm-lock.yaml`.
 *
 * The project name is its folder name inside the factory (what `pnpm sync` takes).
 * Note: it syncs whatever the factory holds right now — if another session is in
 * the middle of a factory change, that half-change comes along. The gates that
 * run after it in the pre-commit (check, build, …) are what catch a broken one.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

const project = process.cwd();
const say = (m) => console.log(`vendor-sync: ${m}`);

function findFactory() {
  if (process.env.FACTORY_DIR) return resolve(process.env.FACTORY_DIR);
  let dir = dirname(project);
  for (;;) {
    if (["scripts/sync.mjs", "common", "design-system"].every((p) => existsSync(join(dir, p)))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

const factory = findFactory();
if (!factory) {
  say("factory not found (set FACTORY_DIR to point at it): vendor/ left as is.");
  process.exit(0);
}
if (relative(factory, project) !== basename(project)) {
  say(`${project} is not a direct child of the factory ${factory}: vendor/ left as is.`);
  process.exit(0);
}
const name = basename(project);
const sync = join(factory, "scripts", "sync.mjs");

const check = spawnSync(process.execPath, [sync, name, "--check"], { encoding: "utf8" });
if (check.status !== 0) {
  process.stderr.write(check.stdout + check.stderr);
  say("`sync --check` refused (see above): commit blocked. A hand edit in vendor/ goes into the factory; then commit again.");
  process.exit(1);
}
if (/is up to date/.test(check.stdout)) {
  say("up to date with the factory.");
  process.exit(0);
}

process.stdout.write(check.stdout);
const lockBefore = existsSync("pnpm-lock.yaml") ? readFileSync("pnpm-lock.yaml", "utf8") : null;
const deps = /vendor\/[^\s]*package\.json/.test(check.stdout);

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit" });
  if (r.status !== 0) {
    say(`\`${cmd} ${args.join(" ")}\` failed: commit blocked.`);
    process.exit(1);
  }
};
run(process.execPath, [sync, name]);
if (deps) run("pnpm", ["install"]);
run("git", ["add", "vendor"]);
if (lockBefore !== null && readFileSync("pnpm-lock.yaml", "utf8") !== lockBefore) run("git", ["add", "pnpm-lock.yaml"]);
say("vendor/ synced from the factory and staged with this commit.");
