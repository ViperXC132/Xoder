const fs = require('node:fs');
const path = require('node:path');

const source = path.join(__dirname, '..', 'build', 'icon.ico.base64');
const output = path.join(__dirname, '..', 'build', 'icon.ico');

if (!fs.existsSync(source)) {
  throw new Error('Missing build/icon.ico.base64 — the checked-in Xoder app icon is required.');
}

const encoded = fs.readFileSync(source, 'utf8').replace(/\s+/g, '');
const icon = Buffer.from(encoded, 'base64');
if (icon.length < 22 || icon.readUInt16LE(0) !== 0 || icon.readUInt16LE(2) !== 1) {
  throw new Error('build/icon.ico.base64 does not contain a valid Windows ICO file.');
}

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, icon);
console.log('Restored the checked-in Xoder Windows app icon:', output);
