// Minimal, safe ZIP reader for SHREEM custom theme packages (zero native dependencies)
const { inflateRawSync } = require('node:zlib');

function readZip(buf, { maxEntries = 30, maxFileBytes = 1024 * 1024, maxTotalBytes = 2 * 1024 * 1024 } = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('Not a valid ZIP file');
  const minEocd = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP end-of-central-directory not found');

  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > maxEntries) throw new Error('ZIP has too many files (max ' + maxEntries + ')');
  if (cdOffset + cdSize > buf.length) throw new Error('Corrupt ZIP central directory');

  const files = {};
  let total = 0;
  let off = cdOffset;
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw new Error('Corrupt ZIP entry');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const uncompSize = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen).replace(/\\/g, '/');
    off += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith('/')) continue;
    if (name.includes('..') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) throw new Error('Unsafe path in ZIP: ' + name);
    if (compSize > maxFileBytes || uncompSize > maxFileBytes) throw new Error('ZIP file too large: ' + name);
    total += uncompSize;
    if (total > maxTotalBytes) throw new Error('ZIP total uncompressed size too large');
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error('Corrupt ZIP local header: ' + name);

    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = inflateRawSync(raw);
    else throw new Error('Unsupported ZIP compression method: ' + method);
    if (data.length > maxFileBytes) throw new Error('ZIP file too large: ' + name);
    files[name] = data.toString('utf8');
  }
  return files;
}

module.exports = { readZip };
