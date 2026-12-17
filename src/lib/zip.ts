// Minimal zip writer (deflate via the browser's CompressionStream), so several crops arrive as one download:
// browsers block a page from starting more than one download at a time

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const deflate = async (data: Uint8Array) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

// shortcut: no zip64, so each file and the whole archive must stay under 4 GB; crops are capped far below that
export async function zip(files: { name: string; data: Uint8Array }[]): Promise<Blob> {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), body = await deflate(f.data), crc = crc32(f.data);
    const head = (size: number) => {
      const b = new Uint8Array(size + name.length), v = new DataView(b.buffer);
      return { b, v };
    };
    const local = head(30);
    local.v.setUint32(0, 0x04034b50, true); local.v.setUint16(4, 20, true); local.v.setUint16(8, 8, true);
    local.v.setUint32(14, crc, true); local.v.setUint32(18, body.length, true); local.v.setUint32(22, f.data.length, true);
    local.v.setUint16(26, name.length, true); local.b.set(name, 30);
    const dir = head(46);
    dir.v.setUint32(0, 0x02014b50, true); dir.v.setUint16(4, 20, true); dir.v.setUint16(6, 20, true); dir.v.setUint16(10, 8, true);
    dir.v.setUint32(16, crc, true); dir.v.setUint32(20, body.length, true); dir.v.setUint32(24, f.data.length, true);
    dir.v.setUint16(28, name.length, true); dir.v.setUint32(42, offset, true); dir.b.set(name, 46);
    parts.push(local.b, body); central.push(dir.b);
    offset += local.b.length + body.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true);
  v.setUint32(12, size, true); v.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
