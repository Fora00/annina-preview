// Runs every browser test in turn and fails if any of them does.
//
//   pnpm --filter annina-e2e test            builds the local demo first, then runs them all
//   pnpm --filter annina-e2e test:no-build   skips the build (uses deploy/annina-local as it is)
//
// Needs Google Chrome: set CHROME_PATH if it is not at the macOS default location.
// Each test starts its OWN demo server on its OWN port (4410–4550) with its own state file
// (`deploy/.state/annina-<port>.json`), so running these never touches the demo you are
// using on port 4321 — but a `--local` build REPLACES `deploy/annina-local/`, the folder that
// demo serves, so reload (or restart) it afterwards.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith(".mjs") && f !== "run-all.mjs").sort();
let failed = 0;
for (const file of files) {
  process.stdout.write(`\n▸ ${file}\n`);
  const run = spawnSync("node", [file], { cwd: dir, encoding: "utf8" });
  for (const line of (run.stdout ?? "").split("\n")) if (line.startsWith("FAIL") || /passed$/.test(line)) console.log(`  ${line}`);
  if (run.status !== 0) {
    failed++;
    console.log(`  ✖ ${file} failed (exit ${run.status})${run.stderr ? "\n" + run.stderr.split("\n").slice(0, 5).join("\n") : ""}`);
  }
}
console.log(`\n${files.length - failed}/${files.length} test files passed`);
process.exit(failed === 0 ? 0 : 1);
