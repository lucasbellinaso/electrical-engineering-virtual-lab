/**
 * A .zip with the files as they are (method "stored", no compression), for several files in one download. Pure: no DOM.
 *   zipStore([{name: 'folder/file.csv', data: Uint8Array}], now?) -> Uint8Array
 * Names are UTF-8 with `/` between folders. No ZIP64: it refuses 4 GiB or 65 535 files.
 * @module zip-store
 */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zipStore(files, now = new Date()) {
  const items = files.map(({ name, data }) => ({ name: new TextEncoder().encode(name), data, crc: crc32(data) }));
  const total = items.reduce((s, f) => s + 76 + 2 * f.name.length + f.data.length, 22);
  if (total > 0xfffffffe || items.length > 65534) throw new Error('zip: too much data');
  const out = new Uint8Array(total), v = new DataView(out.buffer), year = Math.min(127, Math.max(0, now.getFullYear() - 1980));
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), day = (year << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let at = 0;
  const u16 = (x) => { v.setUint16(at, x, true); at += 2; }, u32 = (x) => { v.setUint32(at, x >>> 0, true); at += 4; }, put = (b) => { out.set(b, at); at += b.length; };
  /** What the header of a file and its line in the directory share; bit 11: the name is UTF-8. */
  const common = (f) => { u16(20); u16(0x0800); u16(0); u16(time); u16(day); u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0); };
  for (const f of items) { f.at = at; u32(0x04034b50); common(f); put(f.name); put(f.data); }
  const start = at;
  for (const f of items) { u32(0x02014b50); u16(20); common(f); u16(0); u16(0); u16(0); u32(0); u32(f.at); put(f.name); }
  const size = at - start; u32(0x06054b50); u16(0); u16(0); u16(items.length); u16(items.length); u32(size); u32(start); u16(0);
  return out;
}
