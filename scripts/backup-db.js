// Consistent SHREEM SQLite backup: checkpoints WAL, copies DB, writes gzip archive.
// Usage: node scripts/backup-db.js [outputDir]
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'shreem.db');
const OUT_DIR = process.argv[2] || path.join(DATA_DIR, 'backups');

fs.mkdirSync(OUT_DIR, { recursive: true });
const sqlite = new DatabaseSync(DB_FILE);
try {
  sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  sqlite.exec('BEGIN');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const rawPath = path.join(OUT_DIR, `shreem-${stamp}.db`);
  const gzPath = rawPath + '.gz';
  fs.copyFileSync(DB_FILE, rawPath);
  const gz = zlib.gzipSync(fs.readFileSync(rawPath), { level: 6 });
  fs.writeFileSync(gzPath, gz);
  fs.unlinkSync(rawPath);
  sqlite.exec('COMMIT');
  console.log(`Backup written: ${gzPath} (${gz.length} bytes)`);
} finally {
  sqlite.close();
}
