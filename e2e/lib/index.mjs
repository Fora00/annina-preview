// What every browser test needs: the demo server, started for real, and Chrome.
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

// The studio and Annina's phone are on Italian time; a CI machine is on UTC. Chrome inherits it.
process.env.TZ = "Europe/Rome";

/** The project folder. */
export const root = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");

/**
 * Starts the demo on `port` with fresh data and resolves once it is listening. Throws with the
 * server's own words if it exits or stays silent: a test must never run against whatever else
 * happens to answer on that port. Needs a build first (`node scripts/demo.mjs --build-only`).
 */
export function startDemo(port) {
  const server = spawn(process.execPath, [`${root}/scripts/demo.mjs`, "--no-build", "--reset", "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  process.once("exit", () => server.kill());
  return new Promise((resolve, reject) => {
    let log = "";
    const fail = (why) => { clearTimeout(timer); server.kill(); reject(new Error(`demo on port ${port} ${why}\n${log}`)); };
    const died = (code) => fail(`exited with ${code}`);
    const timer = setTimeout(() => fail("did not start in 20 s"), 20_000);
    const read = (chunk) => {
      log += chunk;
      if (!log.includes(`localhost:${port}`)) return;
      clearTimeout(timer);
      server.off("exit", died);
      resolve(server);
    };
    server.stdout.on("data", read);
    server.stderr.on("data", read);
    server.once("exit", died);
  });
}

/**
 * Headless Chrome (CHROME_PATH, or where the OS usually has it). Reduced motion: the site scrolls
 * smoothly otherwise, and a click aimed at a moving button lands somewhere else.
 */
export const launch = () => puppeteer.launch({
  executablePath: process.env.CHROME_PATH
    ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome"),
  headless: true,
  args: ["--no-sandbox", "--force-prefers-reduced-motion"],
});
