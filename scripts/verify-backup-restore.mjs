/**
 * Uji integritas file backup JSON / JSON.ENC (B.9 — prosedur uji restore)
 * Penggunaan:
 *   node scripts/verify-backup-restore.mjs backups/backup-erp-XXXX.json
 *   $env:BACKUP_ENCRYPTION_KEY="..." ; node scripts/verify-backup-restore.mjs backups/backup-erp-XXXX.json.enc
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/verify-backup-restore.mjs <path-to-backup-file>');
  process.exit(1);
}

const fullPath = path.resolve(process.cwd(), target);
let raw = fs.readFileSync(fullPath, 'utf8');

if (fullPath.endsWith('.enc')) {
  const secret = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  if (secret.length < 16) {
    console.error('STOP! BACKUP_ENCRYPTION_KEY (min 16 karakter) wajib disetel untuk mendekripsi file .enc.');
    process.exit(1);
  }
  const envelope = JSON.parse(raw);
  const keyBuf = crypto.createHash('sha256').update(secret).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  raw = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]).toString('utf8');
}

const parsed = JSON.parse(raw);
const tables = Object.keys(parsed.data || {});
let totalDebit = 0;
let totalCredit = 0;
for (const jl of parsed.data?.journal_lines || []) {
  totalDebit += Number(jl.debit || 0);
  totalCredit += Number(jl.credit || 0);
}
const balanced = Math.abs(totalDebit - totalCredit) < 0.01;

console.log(`Verifikasi backup OK: ${path.basename(fullPath)}`);
console.log(`- Exported at : ${parsed.exportedAt}`);
console.log(`- Tabel       : ${tables.length} (total ${parsed.totalRecords || 0} baris)`);
console.log(`- Debit/Kredit: ${totalDebit.toFixed(2)} / ${totalCredit.toFixed(2)} (${balanced ? 'SEIMBANG' : 'TIDAK SEIMBANG'})`);
if (!balanced) process.exit(1);

