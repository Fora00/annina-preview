import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildContext } from "../src/demo/manifest.ts";

const manifest = { name: "p", builds: [{ package: "p", dir: "p/site", mount: "/", baseEnv: "SITE_BASE" }] };

test("demo: a standalone project builds from its own folder, a factory one from the root", () => {
  const root = mkdtempSync(join(tmpdir(), "demo test "));
  try {
    mkdirSync(join(root, "p"));
    assert.deepEqual(buildContext(root, "p", manifest), { root, manifest });
    writeFileSync(join(root, "p", "pnpm-workspace.yaml"), "packages: [site]\n");
    const standalone = buildContext(root, "p", manifest);
    assert.equal(standalone.root, join(root, "p"));
    assert.equal(standalone.manifest.builds[0].dir, "site");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
