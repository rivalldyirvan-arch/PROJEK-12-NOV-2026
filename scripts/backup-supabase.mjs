import fs from 'fs';
import path from 'path';

const envPath = path.resolve(process.cwd(), '.env');
const env = {};
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx > 0) {
      env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
}

const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error('VITE_SUPABASE_URL atau VITE_SUPABASE_ANON_KEY tidak ditemukan di .env');
  process.exit(1);
}

const tables = [
  'coa', 'coa_default_mappings', 'vendors', 'customers', 'products',
  'purchase_requests', 'sales_invoices', 'billing_summaries', 'payments', 'payment_allocations',
  'journal_entries', 'accounting_periods', 'tax_records',
  'tours', 'tour_itineraries', 'tour_budgets', 'tour_bookings',
  'employees', 'employee_loans', 'payroll_runs', 'payroll_items',
  'fixed_assets', 'app_users', 'app_roles'
];

const headers = { apikey: key, Authorization: `Bearer ${key}` };
const data = {};
const tableCounts = {};
let totalRecords = 0;

for (const tbl of tables) {
  const res = await fetch(`${url}/rest/v1/${tbl}?select=*`, { headers });
  if (res.ok) {
    const rows = await res.json();
    data[tbl] = rows;
    tableCounts[tbl] = rows.length;
    totalRecords += rows.length;
  }
}

const outDir = path.resolve(process.cwd(), 'backups');
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(/:/g, '');
const outFile = path.join(outDir, `backup-erp-${stamp}.json`);

fs.writeFileSync(
  outFile,
  JSON.stringify({ exportedAt: new Date().toISOString(), totalTables: Object.keys(data).length, totalRecords, tableCounts, data }, null, 2),
  'utf8'
);

console.log(`Backup selesai: ${outFile} (${Object.keys(data).length} tabel, ${totalRecords} baris)`);
