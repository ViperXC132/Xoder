const fs = require('node:fs');
const path = require('node:path');

const size = 256;
const pixels = Buffer.alloc(size * size * 4);
const insideRoundRect = (x, y, radius) => {
  const cx = x < radius ? radius : x >= size - radius ? size - radius - 1 : x;
  const cy = y < radius ? radius : y >= size - radius ? size - radius - 1 : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
};
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    if (!insideRoundRect(x, y, 54)) continue;
    const dx = x - size / 2, dy = y - size / 2;
    const stroke = Math.abs(Math.abs(dx) - Math.abs(dy)) < 17 && Math.abs(dx) < 82 && Math.abs(dy) < 82;
    const bright = stroke || (Math.abs(dx) < 13 && Math.abs(dy) < 13);
    pixels[i] = bright ? 246 : 22;
    pixels[i + 1] = bright ? 247 : 23;
    pixels[i + 2] = bright ? 250 : 26;
    pixels[i + 3] = 255;
  }
}
const rowBytes = size * 4;
const xor = Buffer.alloc((rowBytes + 3) * size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const src = (y * size + x) * 4;
    const dst = (y * (rowBytes + 3)) + x * 4;
    xor[dst] = pixels[src + 2];
    xor[dst + 1] = pixels[src + 1];
    xor[dst + 2] = pixels[src];
    xor[dst + 3] = pixels[src + 3];
  }
}
const andMask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
const dib = Buffer.alloc(40);
dib.writeUInt32LE(40, 0);
dib.writeInt32LE(size, 4);
dib.writeInt32LE(size * 2, 8);
dib.writeUInt16LE(1, 12);
dib.writeUInt16LE(32, 14);
dib.writeUInt32LE(0, 16);
dib.writeUInt32LE(xor.length + andMask.length, 20);
const image = Buffer.concat([dib, xor, andMask]);
const header = Buffer.alloc(6 + 16);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
header.writeUInt8(0, 6);
header.writeUInt8(0, 7);
header.writeUInt8(0, 8);
header.writeUInt8(0, 9);
header.writeUInt16LE(1, 10);
header.writeUInt16LE(32, 12);
header.writeUInt32LE(image.length, 14);
header.writeUInt32LE(header.length, 18);
const out = path.join(__dirname, '..', 'build', 'icon.ico');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([header, image]));
console.log('Generated monochrome Windows icon:', out);
