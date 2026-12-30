import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertNoSecretsInPublicVars, isSecretKey, readDotenvFiles } from "../src/site/env-guard.ts";

const jwt = (role) => `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.x`;

test("env guard: a secret key in a PUBLIC_ variable stops the build, naming the variable and never the value", () => {
  for (const key of [jwt("service_role"), "sb_secret_" + "abc", ` ${jwt("service_role")} `]) {
    assert.throws(() => assertNoSecretsInPublicVars({ PUBLIC_KEY: key }), (e) => e.message.includes("PUBLIC_KEY") && !e.message.includes(key.trim()));
    assert.doesNotThrow(() => assertNoSecretsInPublicVars({ SERVER_KEY: key }));
  }
});
test("env guard: the anon key, junk and nothing at all are fine", () => {
  assert.doesNotThrow(() => assertNoSecretsInPublicVars({ PUBLIC_A: jwt("anon"), PUBLIC_B: "a.b.c", PUBLIC_C: undefined, PUBLIC_D: "" }));
  assert.equal(isSecretKey(null), false);
});
test("env guard: reads the files Vite reads, the later one wins", () => {
  const dir = mkdtempSync(join(tmpdir(), "env-"));
  try { writeFileSync(join(dir, ".env"), "PUBLIC_A=1\nPUBLIC_B='x y'\n"); writeFileSync(join(dir, ".env.production"), "PUBLIC_A=2\n");
    assert.deepEqual({ ...readDotenvFiles(dir) }, { PUBLIC_A: "2", PUBLIC_B: "x y" }); } finally { rmSync(dir, { recursive: true }); }
});
