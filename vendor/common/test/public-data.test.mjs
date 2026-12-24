import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { publicDataReader } from "../src/site/public-data.ts";

async function withServer(answer, run) {
  const seen = [];
  const server = createServer((req, res) => { seen.push(req); answer(res, seen.length); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try { await run(`http://127.0.0.1:${server.address().port}/`, seen); } finally { server.closeAllConnections(); server.close(); }
}
const json = (res, body, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };

test("public data: reads with the anon key, once per table and query", () => withServer((res) => json(res, [{ a: 1 }]), async (url, seen) => {
  const rows = publicDataReader({ url, anonKey: "k" });
  assert.deepEqual(await rows("prices", "select=a"), [{ a: 1 }]);
  await rows("prices", "select=a");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "/rest/v1/prices?select=a");
  assert.equal(seen[0].headers.apikey, "k");
}));

test("public data: one failure is retried", () => withServer((res, n) => (n === 1 ? json(res, {}, 500) : json(res, [])), async (url, seen) => {
  assert.deepEqual(await publicDataReader({ url, anonKey: "k", required: true })("t", "select=a"), []);
  assert.equal(seen.length, 2);
}));

test("public data: a failed read is [] in a normal build and an error in the nightly one", () => withServer((res) => json(res, { message: "no" }, 401), async (url) => {
  assert.deepEqual(await publicDataReader({ url, anonKey: "k" })("t", "select=a"), []);
  await assert.rejects(publicDataReader({ url, anonKey: "k", required: true })("t", "select=a"), /not publishing: .*401/);
}));

test("public data: not configured", async () => {
  assert.deepEqual(await publicDataReader({ url: undefined, anonKey: " " })("t", "select=a"), []);
  await assert.rejects(publicDataReader({ url: "", anonKey: "", required: true })("t", "select=a"), /not set/);
});
