// Runs every browser test, a few at a time (E2E_JOBS, default 4), and fails if any of them does.
//
//   pnpm --filter annina-e2e test            builds the local demo first, then runs them all
//   pnpm --filter annina-e2e test:no-build   skips the build (uses deploy/annina-local as it is)
//
// Needs Google Chrome: set CHROME_PATH if it is not at the macOS default location.
// Each test starts its OWN demo server on its OWN port (4410–4655) with its own state file
// (`deploy/.state/annina-<port>.json`), so running these never touches the demo you are
// using on port 4321 — but a `--local` build REPLACES `deploy/annina-local/`, the folder that
// demo serves, so reload (or restart) it afterwards.
import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith(".mjs") && f !== "run-all.mjs").sort();
const queue = [...files];
const failed = [];

const run = (file) => new Promise((done) => {
  // A hung browser must not hang CI.
  execFile(process.execPath, [file], { cwd: dir, encoding: "utf8", timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
    const lines = stdout.split("\n").filter((l) => l.startsWith("FAIL") || /passed$/.test(l));
    console.log([`${error ? "✖" : "✔"} ${file}`, ...lines.map((l) => `    ${l}`), ...(error ? stderr.split("\n").slice(0, 5).map((l) => `    ${l}`) : [])].join("\n"));
    if (error) failed.push(file);
    done();
  });
});
const worker = async () => { for (let file; (file = queue.shift()); ) await run(file); };
await Promise.all(Array.from({ length: Number(process.env.E2E_JOBS ?? 4) }, worker));

console.log(`\n${files.length - failed.length}/${files.length} test files passed`);
process.exit(failed.length === 0 ? 0 : 1);
