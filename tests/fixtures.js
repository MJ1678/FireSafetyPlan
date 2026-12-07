// สร้างภาพแปลนจำลอง (PNG) สำหรับชุดทดสอบ – ไม่ต้องใช้แปลนจริงของสถานที่
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const DIR = path.join(__dirname, '.fixtures');
function crc32(buf) { let c, crc = ~0; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (~crc) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function makePng(w, h, seed) {
  const raw = Buffer.alloc((w * 3 + 1) * h, 255);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1); raw[o] = 0;
    for (let x = 0; x < w; x++) {
      const wall = (x % 200 < 4) || (y % 260 < 4) || ((x + seed * 37) % 600 < 6 && y % 520 > 120);
      const v = wall ? 70 : 248;
      raw[o + 1 + x * 3] = v; raw[o + 2 + x * 3] = v; raw[o + 3 + x * 3] = wall ? 90 : 244;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function plan(name, w, h, seed) { fs.mkdirSync(DIR, { recursive: true }); const f = path.join(DIR, name); if (!fs.existsSync(f)) fs.writeFileSync(f, makePng(w, h, seed)); return f; }
module.exports = { plan, DIR };
if (require.main === module) { ['plan_a.png', 'plan_b.png', 'plan_c.png'].forEach((n, i) => console.log(plan(n, 1989, 2813, i + 1))); }
