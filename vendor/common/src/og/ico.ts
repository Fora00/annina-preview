/**
 * Writes a `.ico` file whose entries are PNG images (Vista+ ICO; every current
 * browser reads it). An ICO is a 6-byte header, one 16-byte directory entry per
 * image, then the image bytes in the same order.
 *
 * A browser asks for `/favicon.ico` whatever the `<link>` tags say, so every
 * site ships one (CONVENTIONS → Favicon). This was private to the placeholder
 * icons and copied into amarti's and angelo's `favicon.mjs`; promoted on the
 * third copy (2026-12-01).
 *
 * `size` is the square edge in px, at most 256 (the format stores 256 as 0).
 * `data` must already be PNG bytes of that size — nothing is re-encoded here.
 */
export function buildIco(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    if (!Number.isInteger(size) || size < 1 || size > 256) {
      throw new Error(`buildIco: size ${size} is not an integer from 1 to 256.`);
    }
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size === 256 ? 0 : size, 0); // width
    entry.writeUInt8(size === 256 ? 0 : size, 1); // height
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}
