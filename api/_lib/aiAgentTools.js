/**
 * AI Agent Read-Only Tool Registry (Tahap 1 — Hardened)
 *
 * Prinsip wajib:
 * 1. Hanya memanggil query terstruktur & service yang sudah ada — TANPA SQL bebas.
 * 2. Permission dibaca dari tabel otoritatif `public.user_roles` -> `public.app_roles`
 *    (BUKAN nama role yang di-hardcode).
 * 3. SELALU menyamarkan PII (NIK, NPWP, paspor, tanggal lahir, rekening, email, HP)
 *    dengan allowlist field ketat per tool sebelum data dikirim ke Gemini — tanpa melihat view_pii.
 * 4. Pagination penuh (bukan batas 1 halaman), zona waktu Asia/Jakarta, dan mengecualikan Void/Dibatalkan/Draft.
 * 5. Audit log WAJIB tanpa PII (fail-closed: bila RPC log_audit_event gagal, data TIDAK dikembalikan).
 * 6. Prompt injection defense: teks dari database ditandai sebagai data tidak tepercaya.
 * 7. Jika parameter ambigu/cocok >1 entitas -> status `needs_clarification`, tidak menebak.
 */

import { buildAgingReport } from '../../src/lib/advancedReportsService.js';

export const MAX_TOOL_CALLS_PER_REQUEST = 4;
const PAGE_SIZE = 500;
const TIMEZONE_WIB = 'Asia/Jakarta';

/**
 * Mengembalikan tanggal YYYY-MM-DD saat ini dalam zona waktu Asia/Jakarta (WIB).
 */
export function getJakartaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE_WIB,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Sanitasi teks tidak tepercaya dari isi database (nama customer/vendor, judul, catatan)
 * untuk meredam risiko prompt injection sebelum masuk ke konteks LLM.
 */
export function sanitizeUntrustedText(value, maxLen = 120) {
  let s = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  // Hapus pola instruksi override umum tanpa merusak nama asli bisnis
  s = s.replace(
    /\b(ignore\s+(all\s+)?(previous|prior|above)\s+instructions?|system\s*:|assistant\s*:|developer\s*:|reveal\s+(the\s+)?(api\s*key|secret|password|token)|execute\s+sql|drop\s+table)\b/gi,
    '[filtered]'
  );
  if (s.length > maxLen) s = s.slice(0, maxLen) + '…';
  return s;
}

/**
 * Menyamarkan PII di dalam teks bebas (pesan user & riwayat chat)
 * sebelum dikirim ke Gemini API.
 */
export function redactPiiInText(value) {
  let s = String(value ?? '');
  // Email
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_MASKED]');
  // NPWP format XX.XXX.XXX.X-XXX.XXX
  s = s.replace(/\b\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}\b/g, '[NPWP_MASKED]');
  // Nomor HP Indonesia (+628... / 08...)
  s = s.replace(/(?:\+62|62|0)8\d{7,11}\b/g, '[PHONE_MASKED]');
  // NIK 16 digit
  s = s.replace(/\b\d{16}\b/g, '[NIK_MASKED]');
  // Nomor paspor umum (1-2 huruf + 6-7 digit)
  s = s.replace(/\b[A-Z]{1,2}\d{6,7}\b/gi, (m) => (/(?:INV|PR|BS|PAY|CXL|CN|JU|REV)/i.test(m) ? m : '[PASSPORT_MASKED]'));
  // Nomor rekening / angka panjang 10-15 digit yang bukan nominal Rupiah bertitik
  s = s.replace(/\b\d{10,15}\b/g, '[ACCOUNT_MASKED]');
  // Label tanggal lahir eksplisit
  s = s.replace(/(?:tgl\.?\s*lahir|tanggal\s*lahir|dob|birth\s*date)\s*[:=]?\s*\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/gi, '[DOB_MASKED]');
  return s;
}

const PII_KEY_RE = /(nik|npwp|passport|paspor|birth|lahir|dob|bank_account|rekening|email|phone|telepon|no_hp|address|alamat|token|secret|password)/i;

/**
 * Hapus seluruh field PII dari objek secara rekursif (digunakan untuk audit log & output LLM).
 */
export function stripPiiDeep(input) {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) return input.map(stripPiiDeep);
  if (typeof input !== 'object') return input;
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (PII_KEY_RE.test(k)) continue;
    out[k] = stripPiiDeep(v);
  }
  return out;
}

/**
 * Definisi izin tiap tool berdasarkan permission di `public.app_roles`
 * (bukan nama role hardcoded).
 */
export const TOOL_REGISTRY = {
  read_sales_summary: {
    name: 'read_sales_summary',
    requiredAnyPermissions: ['manage_sales', 'view_finance'],
    description:
      'Membaca ringkasan penjualan (sales_invoices) dari seluruh halaman data aktif (mengecualikan Draft/Void/Dibatalkan) pada rentang tanggal opsional (zona waktu Asia/Jakarta).'
  },
  read_purchase_summary: {
    name: 'read_purchase_summary',
    requiredAnyPermissions: ['create_purchase', 'approve_purchase', 'pay_purchase', 'view_finance'],
    description:
      'Membaca ringkasan pengajuan & pembelian (purchase_requests) dari seluruh halaman data aktif (mengecualikan Ditolak/Void/Dibatalkan). Untuk user tanpa approve/pay/view_finance, RLS membatasi ke PR miliknya sendiri.'
  },
  read_receivables_aging: {
    name: 'read_receivables_aging',
    requiredAnyPermissions: ['manage_sales', 'view_finance'],
    description:
      'Menghitung laporan umur piutang (AR Aging: belum jatuh tempo, 1-30, 31-60, 61-90, >90 hari) menggunakan buildAgingReport terhadap seluruh invoice aktif per tanggal Asia/Jakarta.'
  },
  audit_data: {
    name: 'audit_data',
    requiredAnyPermissions: ['view_audit', 'view_finance'],
    description:
      'Audit baca-saja (tidak mengubah data): (1) invoice ganda (nomor sama = error; customer+nominal+tanggal sama = diduga ganda), (2) jurnal Posted tidak seimbang, (3) harga jual di bawah HPP tertaut (harga katalog hanya peringatan), (4) tanggal tidak logis (due_date < invoice_date; tanggal keberangkatan jauh di depan adalah normal).'
  },
  draft_purchase_request: {
    name: 'draft_purchase_request',
    requiredAnyPermissions: ['create_purchase'],
    description:
      'Membuat DRAF Pengajuan Pembelian (PR) sementara yang menunggu konfirmasi eksplisit pengguna (tidak langsung menyimpan ke purchase_requests dan tidak auto-approve). Wajib menanyakan user jika vendor, judul, atau nominal belum jelas.'
  }
};

export const GEMINI_TOOL_DECLARATIONS = [
  {
    functionDeclarations: [
      {
        name: 'read_sales_summary',
        description: TOOL_REGISTRY.read_sales_summary.description,
        parameters: {
          type: 'OBJECT',
          properties: {
            startDate: { type: 'STRING', description: 'Tanggal awal YYYY-MM-DD (opsional)' },
            endDate: { type: 'STRING', description: 'Tanggal akhir YYYY-MM-DD (opsional)' },
            status: { type: 'STRING', description: 'Filter status invoice opsional' },
            customerName: { type: 'STRING', description: 'Kata kunci nama pelanggan (opsional)' }
          }
        }
      },
      {
        name: 'read_purchase_summary',
        description: TOOL_REGISTRY.read_purchase_summary.description,
        parameters: {
          type: 'OBJECT',
          properties: {
            startDate: { type: 'STRING', description: 'Tanggal awal YYYY-MM-DD (opsional)' },
            endDate: { type: 'STRING', description: 'Tanggal akhir YYYY-MM-DD (opsional)' },
            status: { type: 'STRING', description: 'Filter status PR opsional' },
            vendorName: { type: 'STRING', description: 'Kata kunci nama vendor (opsional)' }
          }
        }
      },
      {
        name: 'read_receivables_aging',
        description: TOOL_REGISTRY.read_receivables_aging.description,
        parameters: {
          type: 'OBJECT',
          properties: {
            asOfDate: { type: 'STRING', description: 'Tanggal posisi aging YYYY-MM-DD (default hari ini Asia/Jakarta)' },
            customerName: { type: 'STRING', description: 'Kata kunci nama pelanggan (opsional)' }
          }
        }
      },
      {
        name: 'audit_data',
        description: TOOL_REGISTRY.audit_data.description,
        parameters: {
          type: 'OBJECT',
          properties: {
            startDate: { type: 'STRING', description: 'Tanggal awal audit opsional YYYY-MM-DD' },
            endDate: { type: 'STRING', description: 'Tanggal akhir audit opsional YYYY-MM-DD' }
          }
        }
      },
      {
        name: 'draft_purchase_request',
        description: TOOL_REGISTRY.draft_purchase_request.description,
        parameters: {
          type: 'OBJECT',
          properties: {
            vendorName: { type: 'STRING', description: 'Nama vendor/supplier (wajib)' },
            title: { type: 'STRING', description: 'Judul singkat kebutuhan pembelian (wajib)' },
            subtotal: { type: 'NUMBER', description: 'Nominal DPP/subtotal Rupiah sebelum PPN (wajib, > 0)' },
            discount: { type: 'NUMBER', description: 'Diskon Rupiah opsional (default 0)' },
            ppnRate: { type: 'NUMBER', description: 'Tarif PPN % opsional (0 atau 11, default 0)' },
            department: { type: 'STRING', description: 'Departemen pemohon opsional' },
            requestDate: { type: 'STRING', description: 'Tanggal pengajuan YYYY-MM-DD opsional (default hari ini WIB)' },
            dueDate: { type: 'STRING', description: 'Tanggal jatuh tempo YYYY-MM-DD opsional' },
            description: { type: 'STRING', description: 'Catatan atau rincian tambahan opsional' }
          },
          required: ['vendorName', 'title', 'subtotal']
        }
      }
    ]
  }
];

/**
 * Mengambil permission otoritatif user dari `public.user_roles` -> `public.app_roles`
 * menggunakan client Supabase ber-JWT user.
 */
export async function loadServerUserPermissions(supabase, authUserId) {
  const { data: ur, error: urErr } = await supabase
    .from('user_roles')
    .select('role_id, role_name, is_active')
    .eq('user_id', authUserId)
    .maybeSingle();

  if (urErr || !ur || ur.is_active === false) {
    return { ok: false, permissions: [], roleName: null };
  }

  let roleQuery = supabase.from('app_roles').select('id, name, permissions');
  if (ur.role_id) {
    roleQuery = roleQuery.eq('id', ur.role_id);
  } else {
    roleQuery = roleQuery.eq('name', ur.role_name);
  }
  const { data: roleRow, error: roleErr } = await roleQuery.maybeSingle();
  if (roleErr || !roleRow) {
    return { ok: false, permissions: [], roleName: ur.role_name };
  }

  const perms = Array.isArray(roleRow.permissions) ? roleRow.permissions : [];
  return { ok: true, permissions: perms, roleName: roleRow.name };
}

export function hasAnyToolPermission(userPermissions = [], toolName) {
  const def = TOOL_REGISTRY[toolName];
  if (!def) return false;
  const set = new Set(userPermissions);
  return def.requiredAnyPermissions.some((p) => set.has(p));
}

/**
 * Membaca seluruh baris dari tabel dengan pagination penuh menggunakan allowlist kolom.
 */
async function fetchAllRows(supabase, table, columns, { dateColumn, startDate, endDate } = {}) {
  const rows = [];
  let offset = 0;
  for (;;) {
    let q = supabase.from(table).select(columns).range(offset, offset + PAGE_SIZE - 1);
    if (dateColumn && startDate) q = q.gte(dateColumn, startDate);
    if (dateColumn && endDate) q = q.lte(dateColumn, endDate);
    const { data, error } = await q;
    if (error) throw new Error(`Gagal membaca ${table}: ${error.message}`);
    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return rows;
}

const EXCLUDED_SALES_STATUSES = new Set(['Draft', 'Void', 'Void/Cancelled', 'Dibatalkan', 'Cancelled']);
const EXCLUDED_PURCHASE_STATUSES = new Set(['Ditolak', 'Void', 'Dibatalkan', 'Cancelled']);

function isValidIsoDate(val) {
  return !val || /^\d{4}-\d{2}-\d{2}$/.test(String(val));
}

/**
 * Audit log fail-closed tanpa PII.
 * Jika RPC gagal, data TIDAK boleh dikembalikan ke pemanggil.
 */
async function writeAuditOrThrow(supabase, { action, toolName, args, status, rowCount }) {
  const safeArgs = stripPiiDeep(args || {});
  const { error } = await supabase.rpc('log_audit_event', {
    p_action: action,
    p_entity_type: 'ai_agent_tool',
    p_entity_id: toolName,
    p_reference_no: toolName,
    p_before_data: null,
    p_after_data: {
      tool: toolName,
      status,
      row_count: Number(rowCount || 0),
      filters: safeArgs
    },
    p_reason: `AI Agent read-only tool: ${toolName} (${status})`
  });
  if (error) {
    const err = new Error(`Audit log gagal dicatat (${error.message}). Akses data dibatalkan (fail-closed).`);
    err.statusCode = 500;
    throw err;
  }
}

/**
 * Eksekutor utama tool baca AI Agent (server-side, JWT-scoped, fail-closed audit).
 */
export async function executeAiAgentTool({
  supabase,
  authUserId,
  toolName,
  args = {},
  now = new Date()
}) {
  if (!TOOL_REGISTRY[toolName]) {
    const err = new Error(`Tool "${String(toolName || '')}" tidak diizinkan.`);
    err.statusCode = 400;
    throw err;
  }

  const permInfo = await loadServerUserPermissions(supabase, authUserId);
  const allowed = permInfo.ok && hasAnyToolPermission(permInfo.permissions, toolName);

  if (!allowed) {
    await writeAuditOrThrow(supabase, {
      action: 'AI_AGENT_ACCESS_DENIED',
      toolName,
      args,
      status: 'denied',
      rowCount: 0
    });
    const err = new Error(`Forbidden: Anda tidak memiliki izin pada app_roles untuk tool ${toolName}.`);
    err.statusCode = 403;
    throw err;
  }

  if (args?.startDate && !isValidIsoDate(args.startDate)) {
    return {
      status: 'needs_clarification',
      question: 'Format startDate tidak valid. Gunakan format YYYY-MM-DD (contoh: 2026-12-01).'
    };
  }
  if (args?.endDate && !isValidIsoDate(args.endDate)) {
    return {
      status: 'needs_clarification',
      question: 'Format endDate tidak valid. Gunakan format YYYY-MM-DD (contoh: 2026-12-31).'
    };
  }
  if (args?.asOfDate && !isValidIsoDate(args.asOfDate)) {
    return {
      status: 'needs_clarification',
      question: 'Format asOfDate tidak valid. Gunakan format YYYY-MM-DD.'
    };
  }

  let result;
  let rowCount = 0;

  if (toolName === 'read_sales_summary') {
    // Allowlist kolom ketat — TANPA partner_npwp, email, phone, address, nik, passport, dll.
    const rawRows = await fetchAllRows(
      supabase,
      'sales_invoices',
      'id, invoice_number, invoice_date, due_date, customer_name, subtotal, dpp, ppn_amount, total_amount, paid_amount, status',
      { dateColumn: 'invoice_date', startDate: args.startDate, endDate: args.endDate }
    );
    let active = rawRows.filter((r) => !EXCLUDED_SALES_STATUSES.has(String(r.status || '')));

    if (args.status) {
      active = active.filter((r) => String(r.status || '').toLowerCase() === String(args.status).toLowerCase());
    }
    if (args.customerName) {
      const kw = String(args.customerName).toLowerCase().trim();
      const matches = active.filter((r) => String(r.customer_name || '').toLowerCase().includes(kw));
      const distinctNames = [...new Set(matches.map((m) => sanitizeUntrustedText(m.customer_name)))];
      if (distinctNames.length > 1) {
        await writeAuditOrThrow(supabase, { action: 'AI_AGENT_TOOL_CALL', toolName, args, status: 'needs_clarification', rowCount: 0 });
        return {
          status: 'needs_clarification',
          question: `Ditemukan ${distinctNames.length} pelanggan berbeda yang cocok dengan "${sanitizeUntrustedText(args.customerName)}". Pelanggan mana yang Anda maksud?`,
          options: distinctNames.slice(0, 10)
        };
      }
      active = matches;
    }

    rowCount = active.length;
    const summary = active.reduce(
      (acc, r) => {
        const total = Math.round(Number(r.total_amount || 0));
        const paid = Math.round(Number(r.paid_amount || 0));
        acc.totalDpp += Math.round(Number(r.dpp || 0));
        acc.totalPpn += Math.round(Number(r.ppn_amount || 0));
        acc.totalSales += total;
        acc.totalPaid += paid;
        acc.totalRemaining += Math.max(0, total - paid);
        return acc;
      },
      { totalDpp: 0, totalPpn: 0, totalSales: 0, totalPaid: 0, totalRemaining: 0 }
    );

    result = {
      status: 'ok',
      timezone: TIMEZONE_WIB,
      asOfDate: getJakartaToday(now),
      count: rowCount,
      summary,
      sample: active.slice(0, 10).map((r) => ({
        invoiceNumber: sanitizeUntrustedText(r.invoice_number, 50),
        invoiceDate: r.invoice_date,
        dueDate: r.due_date || null,
        customerLabel: sanitizeUntrustedText(r.customer_name, 80),
        totalAmount: Math.round(Number(r.total_amount || 0)),
        remainingAmount: Math.max(0, Math.round(Number(r.total_amount || 0) - Number(r.paid_amount || 0))),
        status: sanitizeUntrustedText(r.status, 40)
      }))
    };
  } else if (toolName === 'read_purchase_summary') {
    // Allowlist kolom ketat — TANPA rekening vendor, NPWP, NIK, telepon, email, alamat
    const rawRows = await fetchAllRows(
      supabase,
      'purchase_requests',
      'id, request_number, request_date, vendor_name, title, dpp, ppn_amount, pph_amount, total_payable, paid_amount, status',
      { dateColumn: 'request_date', startDate: args.startDate, endDate: args.endDate }
    );
    let active = rawRows.filter((r) => !EXCLUDED_PURCHASE_STATUSES.has(String(r.status || '')));

    if (args.status) {
      active = active.filter((r) => String(r.status || '').toLowerCase() === String(args.status).toLowerCase());
    }
    if (args.vendorName) {
      const kw = String(args.vendorName).toLowerCase().trim();
      const matches = active.filter((r) => String(r.vendor_name || '').toLowerCase().includes(kw));
      const distinctVendors = [...new Set(matches.map((m) => sanitizeUntrustedText(m.vendor_name)))];
      if (distinctVendors.length > 1) {
        await writeAuditOrThrow(supabase, { action: 'AI_AGENT_TOOL_CALL', toolName, args, status: 'needs_clarification', rowCount: 0 });
        return {
          status: 'needs_clarification',
          question: `Ditemukan ${distinctVendors.length} vendor berbeda yang cocok dengan "${sanitizeUntrustedText(args.vendorName)}". Vendor mana yang Anda maksud?`,
          options: distinctVendors.slice(0, 10)
        };
      }
      active = matches;
    }

    rowCount = active.length;
    const summary = active.reduce(
      (acc, r) => {
        const total = Math.round(Number(r.total_payable || 0));
        const paid = Math.round(Number(r.paid_amount || 0));
        acc.totalDpp += Math.round(Number(r.dpp || 0));
        acc.totalPpn += Math.round(Number(r.ppn_amount || 0));
        acc.totalPph += Math.round(Number(r.pph_amount || 0));
        acc.totalPayable += total;
        acc.totalPaid += paid;
        acc.totalRemaining += Math.max(0, total - paid);
        return acc;
      },
      { totalDpp: 0, totalPpn: 0, totalPph: 0, totalPayable: 0, totalPaid: 0, totalRemaining: 0 }
    );

    result = {
      status: 'ok',
      timezone: TIMEZONE_WIB,
      asOfDate: getJakartaToday(now),
      count: rowCount,
      summary,
      sample: active.slice(0, 10).map((r) => ({
        requestNumber: sanitizeUntrustedText(r.request_number, 50),
        requestDate: r.request_date,
        vendorLabel: sanitizeUntrustedText(r.vendor_name, 80),
        title: sanitizeUntrustedText(r.title, 80),
        totalPayable: Math.round(Number(r.total_payable || 0)),
        remainingAmount: Math.max(0, Math.round(Number(r.total_payable || 0) - Number(r.paid_amount || 0))),
        status: sanitizeUntrustedText(r.status, 40)
      }))
    };
  } else if (toolName === 'read_receivables_aging') {
    const asOfDate = args.asOfDate || getJakartaToday(now);
    const rawRows = await fetchAllRows(
      supabase,
      'sales_invoices',
      'id, invoice_number, invoice_date, due_date, customer_name, total_amount, paid_amount, status'
    );
    let mapped = rawRows.map((r) => ({
      id: r.id,
      invoiceNumber: sanitizeUntrustedText(r.invoice_number, 50),
      invoiceDate: r.invoice_date,
      dueDate: r.due_date || r.invoice_date,
      customerName: sanitizeUntrustedText(r.customer_name, 80),
      totalAmount: Number(r.total_amount || 0),
      paidAmount: Number(r.paid_amount || 0),
      status: r.status
    }));

    if (args.customerName) {
      const kw = String(args.customerName).toLowerCase().trim();
      const matches = mapped.filter((r) => r.customerName.toLowerCase().includes(kw));
      const distinctNames = [...new Set(matches.map((m) => m.customerName))];
      if (distinctNames.length > 1) {
        await writeAuditOrThrow(supabase, { action: 'AI_AGENT_TOOL_CALL', toolName, args, status: 'needs_clarification', rowCount: 0 });
        return {
          status: 'needs_clarification',
          question: `Ditemukan ${distinctNames.length} pelanggan berbeda yang cocok dengan "${sanitizeUntrustedText(args.customerName)}". Pelanggan mana yang Anda maksud?`,
          options: distinctNames.slice(0, 10)
        };
      }
      mapped = matches;
    }

    // Reuse service yang sudah ada (buildAgingReport)
    const aging = buildAgingReport({ items: mapped, asOfDate, type: 'AR' });
    rowCount = aging.rows.length;

    result = {
      status: 'ok',
      timezone: TIMEZONE_WIB,
      asOfDate,
      count: rowCount,
      buckets: aging.buckets,
      topOverdue: aging.rows
        .filter((r) => r.overdueDays > 0)
        .sort((a, b) => b.overdueDays - a.overdueDays)
        .slice(0, 10)
        .map((r) => ({
          docNumber: r.docNumber,
          partnerLabel: sanitizeUntrustedText(r.partnerName, 80),
          dueDate: r.dueDate,
          overdueDays: r.overdueDays,
          bucket: r.bucket,
          remaining: r.remaining
        }))
    };
  } else if (toolName === 'audit_data') {
    const [invoices, purchases, journals, journalLines, products] = await Promise.all([
      fetchAllRows(
        supabase,
        'sales_invoices',
        'id, invoice_number, invoice_date, due_date, customer_name, dpp, total_amount, status, items',
        { dateColumn: 'invoice_date', startDate: args.startDate, endDate: args.endDate }
      ),
      fetchAllRows(
        supabase,
        'purchase_requests',
        'id, request_number, request_date, dpp, subtotal, status, items'
      ),
      fetchAllRows(
        supabase,
        'journal_entries',
        'id, entry_number, entry_date, status',
        { dateColumn: 'entry_date', startDate: args.startDate, endDate: args.endDate }
      ),
      fetchAllRows(
        supabase,
        'journal_lines',
        'journal_entry_id, debit, credit'
      ),
      fetchAllRows(
        supabase,
        'products',
        'id, code, name, purchase_price'
      )
    ]);

    const activeInvoices = invoices.filter((i) => !EXCLUDED_SALES_STATUSES.has(String(i.status || '')));
    const activePurchases = purchases.filter((p) => !EXCLUDED_PURCHASE_STATUSES.has(String(p.status || '')));

    const errors = [];
    const warnings = [];

    // 1. Invoice ganda: nomor sama = ERROR; customer + nominal + tanggal sama = "diduga ganda" (WARNING)
    const invNoMap = new Map();
    const invComboMap = new Map();
    for (const inv of activeInvoices) {
      const noKey = String(inv.invoice_number || '').trim().toUpperCase();
      if (noKey) {
        const list = invNoMap.get(noKey) || [];
        list.push(inv.id);
        invNoMap.set(noKey, list);
      }
      const comboKey = `${String(inv.customer_name || '').trim().toLowerCase()}|${Math.round(Number(inv.total_amount || 0))}|${String(inv.invoice_date || '')}`;
      const cList = invComboMap.get(comboKey) || [];
      cList.push(sanitizeUntrustedText(inv.invoice_number, 50));
      invComboMap.set(comboKey, cList);
    }
    for (const [noKey, ids] of invNoMap.entries()) {
      if (ids.length > 1) {
        errors.push({
          type: 'duplicate_invoice_number',
          severity: 'error',
          message: `Nomor faktur ganda terdeteksi: ${sanitizeUntrustedText(noKey, 50)} (${ids.length} dokumen).`
        });
      }
    }
    for (const [comboKey, nos] of invComboMap.entries()) {
      if (nos.length > 1) {
        const [, amt, dt] = comboKey.split('|');
        warnings.push({
          type: 'suspected_duplicate_invoice',
          severity: 'warning',
          label: 'diduga ganda',
          message: `Diduga ganda: ${nos.join(', ')} (tanggal ${dt}, nominal Rp ${Number(amt).toLocaleString('id-ID')}).`
        });
      }
    }

    // 2. Jurnal Posted tidak seimbang
    const linesByJe = new Map();
    for (const jl of journalLines) {
      const cur = linesByJe.get(jl.journal_entry_id) || { d: 0, c: 0 };
      cur.d += Number(jl.debit || 0);
      cur.c += Number(jl.credit || 0);
      linesByJe.set(jl.journal_entry_id, cur);
    }
    for (const je of journals) {
      if (String(je.status || '') !== 'Posted') continue;
      const tot = linesByJe.get(je.id) || { d: 0, c: 0 };
      if (Math.abs(tot.d - tot.c) > 0.01) {
        errors.push({
          type: 'unbalanced_journal',
          severity: 'error',
          message: `Jurnal tidak seimbang: ${sanitizeUntrustedText(je.entry_number, 50)} (Debit ${Math.round(tot.d)} != Kredit ${Math.round(tot.c)}).`
        });
      }
    }

    // 3. Harga jual di bawah modal (HPP tertaut = ERROR; harga katalog = WARNING)
    const linkedHppByInvoiceId = new Map();
    for (const pr of activePurchases) {
      const items = Array.isArray(pr.items) ? pr.items : [];
      for (const it of items) {
        const linkedInvId = it.linkedSalesInvoiceId || it.linked_sales_invoice_id;
        if (!linkedInvId) continue;
        const lineHpp = Number(it.amount ?? it.dpp ?? (Number(it.qty || 1) * Number(it.unitPrice || it.price || 0)));
        linkedHppByInvoiceId.set(linkedInvId, (linkedHppByInvoiceId.get(linkedInvId) || 0) + lineHpp);
      }
    }
    const catalogCostByCode = new Map(products.map((p) => [String(p.code || '').toUpperCase(), Number(p.purchase_price || 0)]));

    for (const inv of activeInvoices) {
      const rev = Number(inv.dpp || inv.total_amount || 0);
      const linkedHpp = linkedHppByInvoiceId.get(inv.id) || 0;
      if (linkedHpp > 0 && rev < linkedHpp) {
        errors.push({
          type: 'below_linked_hpp',
          severity: 'error',
          message: `Invoice ${sanitizeUntrustedText(inv.invoice_number, 50)} dijual di bawah HPP tertaut (DPP ${Math.round(rev)} < HPP ${Math.round(linkedHpp)}).`
        });
      }

      const invItems = Array.isArray(inv.items) ? inv.items : [];
      for (const it of invItems) {
        const code = String(it.productCode || it.code || '').toUpperCase();
        const catCost = catalogCostByCode.get(code) || 0;
        const sellUnit = Number(it.unitPrice ?? it.price ?? 0);
        if (catCost > 0 && sellUnit > 0 && sellUnit < catCost) {
          warnings.push({
            type: 'below_catalog_cost',
            severity: 'warning',
            message: `Peringatan katalog: item ${sanitizeUntrustedText(code, 30)} pada ${sanitizeUntrustedText(inv.invoice_number, 50)} dijual di bawah harga katalog (${Math.round(sellUnit)} < ${Math.round(catCost)}).`
          });
        }
      }
    }

    // 4. Tanggal tidak logis (due_date < invoice_date; tanggal keberangkatan jauh di depan adalah NORMAL)
    for (const inv of activeInvoices) {
      if (inv.due_date && inv.invoice_date && inv.due_date < inv.invoice_date) {
        errors.push({
          type: 'illogical_date',
          severity: 'error',
          message: `Tanggal jatuh tempo (${inv.due_date}) lebih awal dari tanggal invoice (${inv.invoice_date}) pada ${sanitizeUntrustedText(inv.invoice_number, 50)}.`
        });
      }
    }

    rowCount = errors.length + warnings.length;
    result = {
      status: 'ok',
      readOnly: true,
      timezone: TIMEZONE_WIB,
      asOfDate: getJakartaToday(now),
      summary: {
        invoicesChecked: activeInvoices.length,
        journalsChecked: journals.filter((j) => j.status === 'Posted').length,
        errorCount: errors.length,
        warningCount: warnings.length
      },
      errors: errors.slice(0, 50),
      warnings: warnings.slice(0, 50)
    };
  } else if (toolName === 'draft_purchase_request') {
    const vendorName = sanitizeUntrustedText(args.vendorName || '', 150);
    const title = sanitizeUntrustedText(args.title || '', 180);
    const subtotal = Number(args.subtotal || 0);
    const discount = Math.max(0, Number(args.discount || 0));
    const ppnRate = Math.min(100, Math.max(0, Number(args.ppnRate || 0)));
    const requestDate = isValidIsoDate(args.requestDate) && args.requestDate ? args.requestDate : getJakartaToday(now);
    const dueDate = isValidIsoDate(args.dueDate) && args.dueDate ? args.dueDate : null;
    const department = sanitizeUntrustedText(args.department || 'Operasional', 100) || 'Operasional';
    const description = sanitizeUntrustedText(args.description || '', 400);

    if (!vendorName || !title || !Number.isFinite(subtotal) || subtotal <= 0) {
      return {
        status: 'needs_clarification',
        question: 'Untuk menyiapkan Draft PR, mohon lengkapi: **nama vendor**, **judul kebutuhan pembelian**, dan **nominal subtotal (Rp)**.',
        missing: [
          ...(!vendorName ? ['vendorName'] : []),
          ...(!title ? ['title'] : []),
          ...(!Number.isFinite(subtotal) || subtotal <= 0 ? ['subtotal'] : [])
        ]
      };
    }

    const dpp = Math.max(0, subtotal - discount);
    const ppnAmount = Math.round(dpp * (ppnRate / 100));
    const totalPayable = dpp + ppnAmount;
    const draftPayload = {
      vendorName,
      title,
      department,
      requestDate,
      dueDate,
      description,
      subtotal,
      discount,
      dpp,
      ppnRate,
      ppnAmount,
      totalPayable,
      items: [
        {
          description: title,
          qty: 1,
          unitPrice: subtotal,
          discount,
          ppnRate,
          amount: dpp
        }
      ]
    };
    const summary = `Draft PR: ${title} — ${vendorName} (Total Rp ${Math.round(totalPayable).toLocaleString('id-ID')})`;

    const { data: createdDraft, error: draftErr } = await supabase.rpc('create_ai_agent_draft', {
      p_action_type: 'draft_purchase_request',
      p_payload: draftPayload,
      p_summary: summary,
      p_ttl_minutes: 15
    });
    if (draftErr) {
      const err = new Error(`Gagal membuat draf PR: ${draftErr.message}`);
      err.statusCode = /forbidden/i.test(draftErr.message) ? 403 : 400;
      throw err;
    }

    rowCount = 1;
    result = {
      status: 'draft_pending_confirmation',
      message: 'Draf PR telah disiapkan dan menunggu Anda menekan tombol Konfirmasi (berlaku 15 menit). Belum ada perubahan pada data PR maupun jurnal.',
      draft: createdDraft
    };
  }

  // Fail-closed: audit log wajib berhasil sebelum mengembalikan data
  await writeAuditOrThrow(supabase, {
    action: 'AI_AGENT_TOOL_CALL',
    toolName,
    args,
    status: 'ok',
    rowCount
  });

  return stripPiiDeep(result);
}

