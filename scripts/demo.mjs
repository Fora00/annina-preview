// The local demo of this project: public site + app + mock backend on one origin, test data only.
//
//   pnpm demo [--port 4321] [--no-build] [--reset]
//   node scripts/demo.mjs --build-only          (writes deploy/annina-local/ and exits)
//
// The same functions as the factory's demo, taken from vendor/common, so it runs in a fresh
// clone (and on GitHub Actions). State: deploy/.state/annina[-<port>].json (git-ignored).
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildSite, demoKit, localFolder, serveDemo } from "../vendor/common/src/demo/index.ts";
import manifest from "../demo.config.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
// `annina` / `--annina` are accepted and ignored: it is how the factory names this demo.
const { values } = parseArgs({
  allowPositionals: true,
  options: { annina: { type: "boolean" }, port: { type: "string" }, "no-build": { type: "boolean" }, "build-only": { type: "boolean" }, reset: { type: "boolean" } },
});

try {
  const out = values["no-build"]
    ? join(root, "deploy", localFolder(manifest.name, true))
    : buildSite(root, manifest, { base: "/", demo: false, local: true });
  if (!values["build-only"]) {
    const port = Number(values.port ?? 4321);
    const state = port === 4321 ? manifest.name : `${manifest.name}-${port}`;
    const { createBackend } = await import(pathToFileURL(join(root, manifest.backend)).href);
    await serveDemo({
      root: out,
      port,
      backend: createBackend(demoKit(join(root, "deploy", ".state", `${state}.json`), values.reset ?? false)),
      title: manifest.name,
      links: manifest.builds.map((b) => ({ label: b.package, path: b.mount })),
    });
  }
} catch (error) {
  console.error(`demo: ${error.code === "EADDRINUSE" ? "port already in use — try --port 4400" : error.message}`);
  process.exit(1);
}
