// Run: pnpm --filter @factory/common test  (Node's own runner; imports the .ts
// sources through type stripping, Node >= 22.18)
import test from "node:test";
import assert from "node:assert/strict";
import { buildIco } from "../src/og/ico.ts";
import { renderPlaceholderIcons, seeded } from "../src/og/index.ts";

/* -- buildIco ---------------------------------------------------------------------- */

const fake = (n, fill) => Buffer.alloc(n, fill);

test("buildIco: header says icon, with one directory entry per image", () => {
  const ico = buildIco([{ size: 16, data: fake(10, 1) }, { size: 32, data: fake(20, 2) }]);
  assert.equal(ico.readUInt16LE(0), 0, "reserved");
  assert.equal(ico.readUInt16LE(2), 1, "type 1 = icon (2 would be a cursor)");
  assert.equal(ico.readUInt16LE(4), 2, "image count");
  assert.equal(ico.length, 6 + 16 * 2 + 10 + 20);
});

test("buildIco: each entry records size, planes, depth, byte length and offset", () => {
  const images = [{ size: 16, data: fake(10, 1) }, { size: 32, data: fake(20, 2) }, { size: 48, data: fake(7, 3) }];
  const ico = buildIco(images);
  let expectedOffset = 6 + 16 * images.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    assert.equal(ico.readUInt8(e), size, `width ${i}`);
    assert.equal(ico.readUInt8(e + 1), size, `height ${i}`);
    assert.equal(ico.readUInt16LE(e + 4), 1, "planes");
    assert.equal(ico.readUInt16LE(e + 6), 32, "bits per pixel");
    assert.equal(ico.readUInt32LE(e + 8), data.length, `length ${i}`);
    assert.equal(ico.readUInt32LE(e + 12), expectedOffset, `offset ${i}`);
    assert.deepEqual(ico.subarray(expectedOffset, expectedOffset + data.length), data, `payload ${i} intact`);
    expectedOffset += data.length;
  });
});

test("buildIco: 256 px is stored as 0, and sizes outside 1–256 are refused", () => {
  const ico = buildIco([{ size: 256, data: fake(4, 9) }]);
  assert.equal(ico.readUInt8(6), 0);
  assert.equal(ico.readUInt8(7), 0);
  assert.throws(() => buildIco([{ size: 300, data: fake(1) }]), /256/);
  assert.throws(() => buildIco([{ size: 0, data: fake(1) }]), /256/);
});

test("renderPlaceholderIcons still writes a 16/32/48 ICO of real PNGs", async () => {
  const { ico } = await renderPlaceholderIcons(seeded(1));
  assert.equal(ico.readUInt16LE(4), 3);
  assert.deepEqual([0, 1, 2].map((i) => ico.readUInt8(6 + 16 * i)), [16, 32, 48]);
  const first = ico.readUInt32LE(6 + 12);
  assert.deepEqual([...ico.subarray(first, first + 4)], [0x89, 0x50, 0x4e, 0x47], "PNG signature");
});
