// Dibuja el icono: líneas de texto que se reducen a un grano.
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const BG = [11, 74, 61], INK = [243, 245, 244], DOT = [255, 148, 120];
const bar = (x, y, x0, x1, cy, r) => Math.hypot(x - Math.max(x0, Math.min(x1, x)), y - cy) <= r;
const color = (x, y) => Math.hypot(x - .3, y - .725) <= .075 ? DOT
  : bar(x, y, .27, .73, .28, .045) || bar(x, y, .27, .6, .43, .045) || bar(x, y, .27, .45, .58, .045) ? INK : BG;
const chunk = (type, d) => { const b = Buffer.concat([Buffer.from(type), d]); const o = Buffer.alloc(d.length + 12);
  o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc32(b), d.length + 8); return o; };
for (const n of [180, 192, 512]) {
  const rows = [];
  for (let y = 0; y < n; y++) { const row = Buffer.alloc(1 + n * 3);
    for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) { let s = 0;
      for (let i = 0; i < 16; i++) s += color((x + (i % 4 + .5) / 4) / n, (y + ((i >> 2) + .5) / 4) / n)[c];
      row[1 + x * 3 + c] = Math.round(s / 16); }
    rows.push(row); }
  const h = Buffer.alloc(13); h.writeUInt32BE(n, 0); h.writeUInt32BE(n, 4); h.set([8, 2, 0, 0, 0], 8);
  writeFileSync(`app/icons/${n}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]));
}
