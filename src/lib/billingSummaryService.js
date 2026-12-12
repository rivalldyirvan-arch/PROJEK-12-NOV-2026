/**
 * Billing Summary (Consolidated Multi-Invoice Billing Statement) Service
 *
 * Prinsip Akuntansi:
 * - Billing Summary mengelompokkan beberapa Sales Invoice aktif dalam 1 dokumen penagihan (BS-YYYYMM-NNN).
 * - TIDAK membentuk jurnal penjualan/piutang baru (anti double-counting karena tiap invoice sudah punya jurnalnya).
 * - Status pembayaran & sisa tagihan Billing Summary dihitung real-time dari status invoice anggota di dalamnya.
 * - Mendukung pelunasan sekaligus (1 pembayaran untuk seluruh invoice dalam Billing Summary).
 */

import { getSupabase } from './supabase.js';
import { recordAuditLog } from './databaseService.js';

const STORAGE_KEY = 'app_billing_summaries_data';

function getLocalList() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function setLocalList(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota error
  }
}

export function generateBillingSummaryNumber(dateStr = '', existingSummaries = []) {
  const cleanYm = (dateStr || new Date().toISOString().slice(0, 10)).replace(/-/g, '').slice(0, 6);
  const regex = new RegExp(`^BS-${cleanYm}-(\\d+)$`, 'i');
  const maxSeq = (existingSummaries || []).reduce((max, bs) => {
    const m = String(bs?.summaryNumber || '').match(regex);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
  return `BS-${cleanYm}-${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Hitung nilai agregat & status real-time Billing Summary berdasarkan data Sales Invoices terbaru.
 */
export function enrichBillingSummary(summary, salesInvoices = []) {
  const invMap = new Map((salesInvoices || []).map(inv => [inv.id, inv]));
  const ids = Array.isArray(summary?.invoiceIds) ? summary.invoiceIds : [];

  const linkedInvoices = ids
    .map(id => invMap.get(id) || (summary?.invoiceSnapshots || []).find(s => s.id === id))
    .filter(Boolean);

  const totalDpp = linkedInvoices.reduce((s, inv) => s + Number(inv.dpp ?? inv.subtotal ?? 0), 0);
  const totalPpn = linkedInvoices.reduce((s, inv) => s + Number(inv.ppnAmount || 0), 0);
  const totalAmount = linkedInvoices.reduce((s, inv) => s + Number(inv.totalAmount ?? 0), 0);
  const totalPaid = linkedInvoices.reduce((s, inv) => s + Number(inv.paidAmount ?? 0), 0);
  const totalRemaining = linkedInvoices.reduce(
    (s, inv) => s + Math.max(0, Number(inv.remainingAmount ?? (Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0)))),
    0
  );

  let computedStatus = summary?.status || 'Aktif';
  if (computedStatus !== 'Dibatalkan') {
    if (linkedInvoices.length > 0 && totalRemaining <= 0.01 && totalAmount > 0) {
      computedStatus = 'Lunas';
    } else if (totalPaid > 0 && totalRemaining > 0.01) {
      computedStatus = 'Dibayar Sebagian';
    } else {
      const today = new Date().toISOString().slice(0, 10);
      if (summary?.dueDate && summary.dueDate < today && totalRemaining > 0.01) {
        computedStatus = 'Jatuh Tempo';
      } else {
        computedStatus = 'Belum Dibayar';
      }
    }
  }

  return {
    ...summary,
    linkedInvoices,
    invoiceCount: linkedInvoices.length,
    totalDpp,
    totalPpn,
    totalAmount,
    totalPaid,
    totalRemaining,
    computedStatus
  };
}

/**
 * Map invoiceId -> Billing Summary aktif (mencegah 1 invoice masuk ke 2 Billing Summary aktif sekaligus).
 */
export function buildActiveBillingSummaryByInvoiceMap(summaries = []) {
  const map = new Map();
  for (const bs of summaries || []) {
    if (bs.status === 'Dibatalkan') continue;
    for (const invId of bs.invoiceIds || []) {
      map.set(invId, bs);
    }
  }
  return map;
}

export async function fetchBillingSummaries() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('billing_summaries')
        .select('*')
        .order('summary_date', { ascending: false });
      if (!error && Array.isArray(data)) {
        const mapped = data.map(row => ({
          id: row.id,
          summaryNumber: row.summary_number,
          summaryDate: row.summary_date,
          dueDate: row.due_date || '',
          customerId: row.customer_id || '',
          customerName: row.customer_name || '',
          billingAddress: row.billing_address || '',
          title: row.title || '',
          notes: row.notes || '',
          bankAccountId: row.bank_account_id || '',
          invoiceIds: Array.isArray(row.invoice_ids) ? row.invoice_ids : [],
          invoiceSnapshots: Array.isArray(row.invoice_snapshots) ? row.invoice_snapshots : [],
          status: row.status || 'Aktif',
          createdBy: row.created_by || 'Sistem',
          createdAt: row.created_at
        }));
        setLocalList(mapped);
        return mapped;
      }
    } catch {
      // Fallback ke localStorage jika tabel belum dibuat di Supabase
    }
  }
  return getLocalList();
}

export async function saveBillingSummary(payload, { salesInvoices = [], currentUser = null } = {}) {
  const existing = await fetchBillingSummaries();
  const id = payload.id || `bs-${Date.now()}`;
  const summaryDate = payload.summaryDate || new Date().toISOString().slice(0, 10);
  const summaryNumber = payload.summaryNumber || generateBillingSummaryNumber(summaryDate, existing);

  const invoiceIds = Array.from(new Set((payload.invoiceIds || []).filter(Boolean)));
  if (invoiceIds.length === 0) {
    throw new Error('Pilih minimal 1 faktur penjualan untuk dibuatkan Billing Summary.');
  }

  // Validasi tidak ada invoice Draft / Void dan tidak sedang terikat di Billing Summary aktif lain
  const activeMap = buildActiveBillingSummaryByInvoiceMap(existing.filter(x => x.id !== id));
  const snapshots = [];

  for (const invId of invoiceIds) {
    const conflict = activeMap.get(invId);
    if (conflict) {
      const invObj = salesInvoices.find(i => i.id === invId);
      throw new Error(
        `Faktur ${invObj?.invoiceNumber || invId} sudah tergabung di Billing Summary aktif ${conflict.summaryNumber}.`
      );
    }
    const inv = salesInvoices.find(i => i.id === invId);
    if (inv) {
      if (['Draft', 'Void', 'Void/Cancelled', 'Dibatalkan', 'Cancelled'].includes(inv.status)) {
        throw new Error(`Faktur ${inv.invoiceNumber} berstatus ${inv.status} dan tidak dapat dimasukkan ke Billing Summary.`);
      }
      snapshots.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        dueDate: inv.dueDate,
        customerName: inv.customerName,
        title: inv.title,
        tourCode: inv.tourCode || '',
        dpp: Number(inv.dpp ?? inv.subtotal ?? 0),
        ppnAmount: Number(inv.ppnAmount || 0),
        totalAmount: Number(inv.totalAmount || 0)
      });
    }
  }

  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Finance';
  const record = {
    id,
    summaryNumber,
    summaryDate,
    dueDate: payload.dueDate || summaryDate,
    customerId: payload.customerId || '',
    customerName: payload.customerName || snapshots[0]?.customerName || '-',
    billingAddress: payload.billingAddress || '',
    title: payload.title || `Rekapitulasi Tagihan ${payload.customerName || snapshots[0]?.customerName || ''}`.trim(),
    notes: payload.notes || '',
    bankAccountId: payload.bankAccountId || '',
    invoiceIds,
    invoiceSnapshots: snapshots,
    status: payload.status || 'Aktif',
    createdBy: payload.createdBy || actor,
    createdAt: payload.createdAt || nowIso,
    updatedAt: nowIso
  };

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('billing_summaries').upsert({
        id: record.id,
        summary_number: record.summaryNumber,
        summary_date: record.summaryDate,
        due_date: record.dueDate || null,
        customer_id: record.customerId || null,
        customer_name: record.customerName,
        billing_address: record.billingAddress || null,
        title: record.title,
        notes: record.notes || null,
        bank_account_id: record.bankAccountId || null,
        invoice_ids: record.invoiceIds,
        invoice_snapshots: record.invoiceSnapshots,
        status: record.status,
        created_by: record.createdBy,
        updated_at: nowIso
      });
    } catch {
      // Fallback aman ke localStorage bila tabel belum dibuat di Supabase
    }
  }

  const local = getLocalList();
  const idx = local.findIndex(x => x.id === id);
  const nextList = idx >= 0 ? local.map((x, i) => (i === idx ? record : x)) : [record, ...local];
  setLocalList(nextList);

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: idx >= 0 ? 'UPDATE_BILLING_SUMMARY' : 'CREATE_BILLING_SUMMARY',
    entityType: 'billing_summaries',
    entityId: record.id,
    referenceNo: record.summaryNumber,
    afterData: { invoiceCount: invoiceIds.length, customerName: record.customerName, status: record.status },
    reason: `${record.title} (${invoiceIds.length} invoice)`
  });

  return record;
}

export async function cancelBillingSummary(summary, reason = 'Dibatalkan oleh pengguna', currentUser = null) {
  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Finance';
  const updated = {
    ...summary,
    status: 'Dibatalkan',
    cancelledAt: nowIso,
    cancelledBy: actor,
    cancelReason: reason
  };

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase
        .from('billing_summaries')
        .update({ status: 'Dibatalkan', updated_at: nowIso })
        .eq('id', summary.id);
    } catch {
      // ignore if table not migrated yet
    }
  }

  const local = getLocalList().map(x => (x.id === summary.id ? updated : x));
  setLocalList(local);

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'CANCEL_BILLING_SUMMARY',
    entityType: 'billing_summaries',
    entityId: summary.id,
    referenceNo: summary.summaryNumber,
    beforeData: { status: summary.status },
    afterData: { status: 'Dibatalkan' },
    reason
  });

  return updated;
}
