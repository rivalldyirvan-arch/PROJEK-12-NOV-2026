/**
 * BACKUP LENGKAP SUPABASE ERP (41 TABEL) — B.9
 * - Wajib menggunakan SUPABASE_SERVICE_ROLE_KEY (server/CI only, BUKAN VITE_).
 * - Opsional enkripsi AES-256-GCM bila BACKUP_ENCRYPTION_KEY (min 16 karakter) disetel.
 * - Tidak pernah menulis rahasia ke output terminal.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const envPath = path.resolve(process.cwd(), '.env');
const env = { ...process.env };
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx > 0) {
      const k = line.slice(0, idx).trim();
      if (!env[k]) {
        env[k] = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      }
    }
  }
}

const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
const allowAnonDev = process.argv.includes('--allow-anon-dev');
const key = (env.SUPABASE_SERVICE_ROLE_KEY || (allowAnonDev ? env.VITE_SUPABASE_ANON_KEY : '') || '').trim();
const encSecret = (env.BACKUP_ENCRYPTION_KEY || '').trim();

// Daftar lengkap 41 tabel skema public
export const ALL_BACKUP_TABLES = [
  'accounting_periods',
  'app_roles',
  'app_settings',
  'app_users',
  'asset_audit_logs',
  'asset_categories',
  'asset_depreciation_postings',
  'asset_depreciation_schedules',
  'asset_disposals',
  'asset_movements',
  'audit_logs',
  'billing_summaries',
  'cash_bank_transactions',
  'coa',
  'coa_default_mappings',
  'customers',
  'documents',
  'employee_loans',
  'employees',
  'fixed_assets',
  'journal_entries',
  'journal_lines',
  'journal_number_sequences',
  'operational_expenses',
  'payment_allocations',
  'payment_transactions',
  'payments',
  'payroll_items',
  'payroll_runs',
  'payroll_settings',
  'products',
  'purchase_requests',
  'sales_invoices',
  'tax_records',
  'tour_bookings',
  'tour_budgets',
  'tour_itineraries',
  'tours',
  'user_roles',
  'vendor_deposit_ledger',
  'vendors'
];

export function encryptAesGcm(plainText, secret) {
  const keyBuf = crypto.createHash('sha256').update(String(secret)).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return JSON.stringify({
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: authTag.toString('base64'),
    data: encrypted.toString('base64')
  });
}

async function runBackup() {
  if (!url || !key) {
    console.error('STOP! Wajib menyetel SUPABASE_URL (atau VITE_SUPABASE_URL) dan SUPABASE_SERVICE_ROLE_KEY.');
    console.error('Setelah RLS aktif, anon key tidak dapat membackup tabel. Untuk dev lokal tanpa RLS, tambahkan --allow-anon-dev.');
    process.exit(1);
  }
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const data = {};
  const tableCounts = {};
  const skippedTables = [];
  let totalRecords = 0;

  for (const tbl of ALL_BACKUP_TABLES) {
    const res = await fetch(`${url}/rest/v1/${tbl}?select=*`, { headers });
    if (res.ok) {
      const rows = await res.json();
      data[tbl] = rows;
      tableCounts[tbl] = rows.length;
      totalRecords += rows.length;
    } else {
      skippedTables.push({ table: tbl, status: res.status });
    }
  }

  const outDir = path.resolve(process.cwd(), 'backups');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(/:/g, '');
  const payload = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      schemaVersion: '41-tables-v1',
      totalTablesRequested: ALL_BACKUP_TABLES.length,
      totalTablesExported: Object.keys(data).length,
      totalRecords,
      tableCounts,
      skippedTables,
      data
    },
    null,
    2
  );

  const checksum = crypto.createHash('sha256').update(payload).digest('hex');
  if (encSecret.length >= 16) {
    const outFile = path.join(outDir, `backup-erp-${stamp}.json.enc`);
    fs.writeFileSync(outFile, encryptAesGcm(payload, encSecret), 'utf8');
    console.log(`Backup TERENKRIPSI selesai: ${outFile} (${Object.keys(data).length}/${ALL_BACKUP_TABLES.length} tabel, ${totalRecords} baris, sha256:${checksum.slice(0, 12)})`);
  } else {
    const outFile = path.join(outDir, `backup-erp-${stamp}.json`);
    fs.writeFileSync(outFile, payload, 'utf8');
    console.log(`Backup selesai (non-enkripsi — set BACKUP_ENCRYPTION_KEY min 16 char untuk AES-256-GCM): ${outFile} (${Object.keys(data).length}/${ALL_BACKUP_TABLES.length} tabel, ${totalRecords} baris, sha256:${checksum.slice(0, 12)})`);
  }
  if (skippedTables.length > 0) {
    console.warn(`Tabel terlewat (${skippedTables.length}):`, skippedTables.map((t) => `${t.table}(${t.status})`).join(', '));
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve('scripts/backup-supabase.mjs');
if (isDirectRun) {
  runBackup().catch((err) => {
    console.error('Backup GAGAL:', err.message);
    process.exit(1);
  });
}
