/**
 * Full Database Backup Service (1-Click JSON Export + Weekly Reminder)
 * Mengunduh seluruh data tabel ERP dari Supabase (atau fallback lokal) ke 1 file JSON bertanggal.
 */

import { getSupabase } from './supabase.js';
import { recordAuditLog } from './databaseService.js';

const BACKUP_META_KEY = 'app_erp_backup_meta';

export const BACKUP_TABLES = [
  'coa',
  'coa_default_mappings',
  'vendors',
  'customers',
  'products',
  'purchase_requests',
  'sales_invoices',
  'billing_summaries',
  'payments',
  'payment_allocations',
  'journal_entries',
  'accounting_periods',
  'tax_records',
  'tours',
  'tour_itineraries',
  'tour_budgets',
  'tour_bookings',
  'employees',
  'employee_loans',
  'payroll_runs',
  'payroll_items',
  'fixed_assets',
  'app_users',
  'app_roles'
];

export function getBackupStatus() {
  try {
    const raw = localStorage.getItem(BACKUP_META_KEY);
    if (!raw) {
      return { lastBackupAt: null, lastBackupBy: null, totalRecords: 0, tableCount: 0, daysSinceBackup: null, isReminderDue: true };
    }
    const meta = JSON.parse(raw);
    const lastMs = meta.lastBackupAt ? new Date(meta.lastBackupAt).getTime() : 0;
    const daysSinceBackup = lastMs ? Math.floor((Date.now() - lastMs) / (1000 * 60 * 60 * 24)) : null;
    return {
      ...meta,
      daysSinceBackup,
      isReminderDue: daysSinceBackup === null || daysSinceBackup >= 7
    };
  } catch {
    return { lastBackupAt: null, lastBackupBy: null, totalRecords: 0, tableCount: 0, daysSinceBackup: null, isReminderDue: true };
  }
}

export async function buildFullBackupPayload(currentUser = null) {
  const supabase = getSupabase();
  const data = {};
  const tableCounts = {};
  const skippedTables = [];
  let totalRecords = 0;

  if (supabase) {
    for (const table of BACKUP_TABLES) {
      try {
        const { data: rows, error } = await supabase.from(table).select('*');
        if (error) {
          skippedTables.push({ table, reason: error.message });
          continue;
        }
        const safeRows = Array.isArray(rows) ? rows : [];
        data[table] = safeRows;
        tableCounts[table] = safeRows.length;
        totalRecords += safeRows.length;
      } catch (err) {
        skippedTables.push({ table, reason: err?.message || 'Error' });
      }
    }
  } else {
    // Fallback offline/demo mode: kumpulkan seluruh key app_* dari localStorage
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('app_')) {
        try {
          const parsed = JSON.parse(localStorage.getItem(k));
          data[k] = parsed;
          const cnt = Array.isArray(parsed) ? parsed.length : 1;
          tableCounts[k] = cnt;
          totalRecords += cnt;
        } catch {
          // ignore non-json
        }
      }
    }
  }

  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Super Admin';

  return {
    app: 'Finance & Tax Core — Travel ERP',
    version: '1.0',
    source: supabase ? 'supabase' : 'localStorage',
    exportedAt: nowIso,
    exportedBy: actor,
    totalTables: Object.keys(data).length,
    totalRecords,
    tableCounts,
    skippedTables,
    data
  };
}

export async function downloadFullDatabaseBackup(currentUser = null) {
  const payload = await buildFullBackupPayload(currentUser);
  const stamp = payload.exportedAt.slice(0, 16).replace('T', '_').replace(/:/g, '');
  const filename = `backup-erp-${stamp}.json`;

  if (typeof document !== 'undefined') {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const meta = {
    lastBackupAt: payload.exportedAt,
    lastBackupBy: payload.exportedBy,
    totalRecords: payload.totalRecords,
    tableCount: payload.totalTables,
    filename
  };
  try {
    localStorage.setItem(BACKUP_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage quota
  }

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: payload.exportedBy,
    action: 'EXPORT_FULL_BACKUP',
    entityType: 'system_backup',
    entityId: filename,
    referenceNo: filename,
    afterData: { totalTables: payload.totalTables, totalRecords: payload.totalRecords, source: payload.source },
    reason: `Backup penuh database ERP (${payload.totalTables} tabel, ${payload.totalRecords} baris)`
  });

  return { filename, ...meta };
}
