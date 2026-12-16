/**
 * Two-Step Payment Domain & Validation Engine (Pola Jurnal.id)
 * - Pengiriman Bayaran (Pembelian): Dr Hutang Usaha (+ Utang PPh jika ada saat lunas), Cr Kas/Bank
 * - Penerimaan Bayaran (Penjualan): Dr Kas/Bank, Cr Piutang Usaha
 * - Status invoice dihitung murni dari alokasi pembayaran aktif (bukan input manual).
 * - Tidak ada hardcode kode akun COA: membaca dari coaMappings, taxSettings, & COA invoice.
 */

import { getPeriodCodeFromDate } from './accountingService.js';

/**
 * Filter daftar akun Kas & Bank aktif dari Master COA secara akurat.
 * Mendukung kategori 'Asset' (standar DB) maupun 'Aset', termasuk sub-rekening
 * seperti 1-1002-01 Bank BCA, Bank Mandiri, Petty Cash, dsb., tanpa mencampur
 * akun Piutang, Pajak Dibayar Dimuka, Hutang Bank, atau Beban Bank.
 */
export function filterCashBankAccounts(coaList = []) {
  const activeAssets = (coaList || []).filter(
    (c) => c && c.isActive !== false && (c.category === 'Asset' || c.category === 'Aset')
  );

  const cashBankRegex = /\b(kas|bank|petty\s*cash|rekening|giro|tabungan|bca|mandiri|bni|bri|bsi|cimb|permata|danamon|ocbc|panin|maybank|btn)\b/i;

  const filtered = activeAssets.filter((c) => {
    const code = String(c.code || '').trim();
    const name = String(c.name || '').trim();
    const sub = String(c.subCategory || '').trim().toLowerCase();
    return (
      sub === 'kas & bank' ||
      sub === 'kas dan bank' ||
      code === '1-1001' ||
      code === '1-1002' ||
      code.startsWith('1-1001-') ||
      code.startsWith('1-1002-') ||
      code.startsWith('1-1001.') ||
      code.startsWith('1-1002.') ||
      code.startsWith('1101') ||
      code.startsWith('1102') ||
      cashBankRegex.test(name)
    );
  });

  const result = filtered.length > 0 ? filtered : activeAssets;
  return [...result].sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
}

export const DEFAULT_PAYMENT_SEQUENCES = [
  {
    id: 'seq-pay-out',
    journalType: 'Pengiriman Bayaran',
    prefix: 'PAY-OUT',
    formatPattern: '{PREFIX}-{YYYY}{MM}-{SEQ}',
    seqDigits: 4
  },
  {
    id: 'seq-pay-in',
    journalType: 'Penerimaan Bayaran',
    prefix: 'PAY-IN',
    formatPattern: '{PREFIX}-{YYYY}{MM}-{SEQ}',
    seqDigits: 4
  }
];

/**
 * Generate nomor pembayaran otomatis mengikuti format yang dapat dikonfigurasi.
 */
export function generatePaymentNumber({
  paymentType = 'penerimaan',
  paymentDate = new Date().toISOString().slice(0, 10),
  existingPayments = [],
  sequences = []
} = {}) {
  const targetType = paymentType === 'pengiriman' ? 'Pengiriman Bayaran' : 'Penerimaan Bayaran';
  const seqCfg = sequences.find(s => s.journalType === targetType)
    || DEFAULT_PAYMENT_SEQUENCES.find(s => s.journalType === targetType);

  const prefix = seqCfg?.prefix || (paymentType === 'pengiriman' ? 'PAY-OUT' : 'PAY-IN');
  const pattern = seqCfg?.formatPattern || '{PREFIX}-{YYYY}{MM}-{SEQ}';
  const digits = Number(seqCfg?.seqDigits) || 4;

  const cleanDate = paymentDate && paymentDate.length >= 7 ? paymentDate : new Date().toISOString().slice(0, 10);
  const yyyy = cleanDate.slice(0, 4);
  const mm = cleanDate.slice(5, 7);

  const probe = pattern
    .replace('{PREFIX}', prefix)
    .replace('{YYYY}', yyyy)
    .replace('{MM}', mm)
    .replace('{SEQ}', '');

  let maxSeq = 0;
  (existingPayments || []).forEach(p => {
    const no = String(p.paymentNumber || '');
    if (no.startsWith(probe)) {
      const tail = no.slice(probe.length);
      const parsed = parseInt(tail, 10);
      if (!isNaN(parsed) && parsed > maxSeq) maxSeq = parsed;
    }
  });

  const nextSeq = String(maxSeq + 1).padStart(digits, '0');
  return `${probe}${nextSeq}`;
}

/**
 * Cek apakah periode tanggal transaksi masih terbuka (tidak Closed / Locked).
 */
export function validatePeriodNotLocked(dateStr, accountingPeriods = []) {
  const periodCode = getPeriodCodeFromDate(dateStr);
  const period = (accountingPeriods || []).find(p => p.periodCode === periodCode);
  if (period && (period.status === 'Closed' || period.status === 'Locked')) {
    return {
      ok: false,
      periodCode,
      status: period.status,
      message: `Periode akuntansi ${periodCode} sudah berstatus ${period.status}. Gunakan jurnal koreksi pada periode terbuka.`
    };
  }
  return { ok: true, periodCode, status: period?.status || 'Open' };
}

/**
 * Hitung total alokasi aktif (status payment !== 'Void') untuk suatu invoice.
 */
export function getActiveAllocatedAmount(invoiceType, invoiceId, payments = [], allocations = []) {
  const activePaymentIds = new Set(
    (payments || []).filter(p => p.status !== 'Void').map(p => p.id)
  );
  return (allocations || [])
    .filter(a => a.invoiceType === invoiceType && a.invoiceId === invoiceId && activePaymentIds.has(a.paymentId))
    .reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
}

/**
 * Ambil daftar pembayaran & alokasi aktif untuk suatu invoice.
 */
export function getInvoicePaymentsList(invoiceType, invoiceId, payments = [], allocations = []) {
  const paymentMap = new Map((payments || []).map(p => [p.id, p]));
  return (allocations || [])
    .filter(a => a.invoiceType === invoiceType && a.invoiceId === invoiceId)
    .map(a => {
      const p = paymentMap.get(a.paymentId);
      if (!p) return null;
      return {
        ...p,
        allocatedAmount: Number(a.amount || 0),
        allocationId: a.id
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || ''));
}

/**
 * Normalisasi & satukan seluruh catatan pembayaran atas suatu Invoice / Pengajuan Pembelian
 * (menggabungkan Two-Step Payments + paymentHistory + fallback pemulihan dari Jurnal Umum)
 * sehingga selalu menampilkan Tanggal Bayar, Nomor Transaksi, Nama Akun Bank/Kas, dan Nominal.
 */
export function resolveInvoicePaymentRecords({
  invoice,
  invoiceType = 'purchase',
  payments = [],
  allocations = [],
  journalEntries = [],
  coaList = [],
  includeVoid = false
} = {}) {
  if (!invoice) return [];
  const coaMap = new Map((coaList || []).map(c => [c.code, c]));

  const formatBankOrCashInfo = (methodRaw, codeRaw, nameRaw) => {
    const code = String(codeRaw || '').trim();
    const coaObj = code ? coaMap.get(code) : null;
    const name = String(nameRaw || coaObj?.name || '').trim();
    const mLow = String(methodRaw || '').trim().toLowerCase();
    const isKas =
      mLow === 'kas' ||
      code === '1-1001' ||
      code.startsWith('1-1001') ||
      code.startsWith('1101') ||
      /\bkas\b|petty/i.test(name);
    const isDeposit = mLow === 'deposit';

    const methodLabel = isDeposit ? 'Deposit' : isKas ? 'Kas / Tunai' : 'Transfer Bank';
    const accountLabel = code && name
      ? `${code} - ${name}`
      : name || code || (isKas ? '1-1001 - Kas' : '1-1002 - Bank');

    return {
      isKas,
      methodLabel,
      cashAccountCode: code || (isKas ? '1-1001' : '1-1002'),
      cashAccountName: name || (isKas ? 'Kas' : 'Bank'),
      accountLabel
    };
  };

  const results = [];
  const seenNumbers = new Set();

  // 1. Sumber Utama: Two-Step Payments (payments + payment_allocations)
  const twoStep = getInvoicePaymentsList(invoiceType, invoice.id, payments, allocations);
  for (const p of twoStep) {
    if (!includeVoid && p.status === 'Void') continue;
    const info = formatBankOrCashInfo(p.paymentMethod, p.cashAccountCode, p.cashAccountName);
    const num = String(p.paymentNumber || '').trim();
    if (num) seenNumbers.add(num.toLowerCase());
    results.push({
      id: p.id,
      paymentNumber: num || '-',
      paymentDate: p.paymentDate || '',
      paymentMethod: p.paymentMethod || (info.isKas ? 'kas' : 'bank'),
      methodLabel: info.methodLabel,
      cashAccountCode: info.cashAccountCode,
      cashAccountName: info.cashAccountName,
      accountLabel: info.accountLabel,
      allocatedAmount: Number(p.allocatedAmount ?? p.totalAmount ?? 0),
      status: p.status || 'Posted',
      journalEntryNumber: p.journalEntryNumber || '',
      notes: p.notes || '',
      isTwoStep: true,
      rawPayment: p
    });
  }

  // 2. Sumber Kedua: Riwayat pada field paymentHistory (kompatibilitas pembayaran kelompok / lama)
  const legacyHistory = Array.isArray(invoice.paymentHistory) ? invoice.paymentHistory : [];
  for (let i = 0; i < legacyHistory.length; i++) {
    const h = legacyHistory[i];
    const amt = Number(h.allocatedAmount ?? h.amount ?? 0);
    const st = String(h.status || 'Posted');
    if (st === 'Void' && !includeVoid) continue;
    if (amt <= 0) continue;
    const num = String(h.paymentNumber || h.referenceNo || '').trim();
    if (num && seenNumbers.has(num.toLowerCase())) continue;
    if (num) seenNumbers.add(num.toLowerCase());

    const info = formatBankOrCashInfo(h.paymentMethod, h.accountCode || h.cashAccountCode, h.accountName || h.cashAccountName);
    results.push({
      id: h.id || `hist-${invoice.id}-${i}`,
      paymentNumber: num || '-',
      paymentDate: h.paymentDate || '',
      paymentMethod: h.paymentMethod || (info.isKas ? 'kas' : 'bank'),
      methodLabel: info.methodLabel,
      cashAccountCode: info.cashAccountCode,
      cashAccountName: info.cashAccountName,
      accountLabel: info.accountLabel,
      allocatedAmount: amt,
      status: st === 'Void' ? 'Void' : 'Posted',
      journalEntryNumber: h.journalEntryNumber || '',
      notes: h.notes || '',
      isTwoStep: false,
      rawPayment: null
    });
  }

  // 3. Sumber Ketiga (Fallback Pemulihan dari Jurnal Umum jika PR/Invoice sudah Lunas/Sebagian tapi histori belum tersinkron)
  const activeResults = results.filter(r => r.status !== 'Void');
  const invNumber = String(invoiceType === 'purchase' ? (invoice.requestNumber || invoice.prNumber || '') : (invoice.invoiceNumber || '')).trim();
  const isPaidState =
    invoice.status === 'Lunas' ||
    invoice.status === 'Dibayar Sebagian' ||
    invoice.status === 'Sebagian Dibayar' ||
    Number(invoice.paidAmount) > 0;

  if (activeResults.length === 0 && isPaidState && invNumber && Array.isArray(journalEntries) && journalEntries.length > 0) {
    const reversedIds = new Set(
      journalEntries
        .filter(j => j.reversedFromId)
        .map(j => j.reversedFromId)
    );
    const targetModules = invoiceType === 'purchase'
      ? ['Pengiriman Bayaran', 'Pembelian (Pelunasan)', 'Pembelian - Pelunasan', 'Pembelian']
      : ['Penerimaan Bayaran', 'Penjualan'];
    const targetJournalType = invoiceType === 'purchase' ? 'Jurnal Pengeluaran Kas' : 'Jurnal Penerimaan Kas';

    const matchedJournals = journalEntries.filter(j => {
      if (j.status !== 'Posted' || reversedIds.has(j.id)) return false;
      if (String(j.entryNumber || '').startsWith('REV-')) return false;
      const isPayJournal =
        j.journalType === targetJournalType ||
        targetModules.includes(j.sourceModule) && /bayar|pelunasan|penerimaan|pengiriman/i.test(`${j.sourceModule} ${j.description || ''}`);
      if (!isPayJournal) return false;
      const hay = `${j.referenceNo || ''} ${j.description || ''} ${(j.lines || []).map(l => l.description || '').join(' ')}`;
      return hay.includes(invNumber);
    });

    for (const j of matchedJournals) {
      const cashLine = (j.lines || []).find(l => {
        const sideVal = invoiceType === 'purchase' ? Number(l.credit) : Number(l.debit);
        if (sideVal <= 0) return false;
        const c = String(l.accountCode || '');
        const n = String(l.accountName || coaMap.get(c)?.name || '');
        return c.startsWith('1-1001') || c.startsWith('1-1002') || c.startsWith('110') || /kas|bank|bca|mandiri|bni|bri|bsi|cimb/i.test(n);
      });
      const invAllocLine = (j.lines || []).find(l => String(l.description || '').includes(invNumber));
      const allocAmt = Number(
        (invoiceType === 'purchase' ? invAllocLine?.debit : invAllocLine?.credit) ||
        (invoiceType === 'purchase' ? cashLine?.credit : cashLine?.debit) ||
        invoice.paidAmount ||
        invoice.totalPayable ||
        invoice.totalAmount ||
        0
      );
      const txNo = String(j.referenceNo || j.entryNumber || '').trim();
      if (txNo && seenNumbers.has(txNo.toLowerCase())) continue;
      if (txNo) seenNumbers.add(txNo.toLowerCase());

      const info = formatBankOrCashInfo(
        '',
        cashLine?.accountCode || '',
        cashLine?.accountName || ''
      );
      results.push({
        id: `jrec-${j.id}`,
        paymentNumber: txNo || j.entryNumber || '-',
        paymentDate: j.entryDate || '',
        paymentMethod: info.isKas ? 'kas' : 'bank',
        methodLabel: info.methodLabel,
        cashAccountCode: info.cashAccountCode,
        cashAccountName: info.cashAccountName,
        accountLabel: info.accountLabel,
        allocatedAmount: allocAmt,
        status: 'Posted',
        journalEntryNumber: j.entryNumber || '',
        notes: j.description || '',
        isTwoStep: false,
        rawPayment: null
      });
    }
  }

  return results.sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || ''));
}

/**
 * Hitung status, total dibayar, dan sisa tagihan invoice secara murni dari alokasi pembayaran aktif.
 * @param {'purchase'|'sales'} invoiceType
 */
export function calculateInvoiceStatusFromAllocations({
  invoice,
  invoiceType = 'sales',
  payments = [],
  allocations = []
}) {
  if (!invoice) return { status: 'Draft', totalAmount: 0, paidAmount: 0, remainingAmount: 0 };

  const totalAmount = invoiceType === 'sales'
    ? Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.advanceAllocated || 0) - Number(invoice.withheldPphAmount || 0))
    : Number(invoice.totalPayable ?? ((Number(invoice.dpp || invoice.subtotal || 0) + Number(invoice.ppnAmount || 0)) - Number(invoice.pphAmount || 0)));

  const rawStatus = invoice.status || '';
  if (rawStatus === 'Draft' || rawStatus === 'Ditolak' || rawStatus === 'Void/Cancelled') {
    return { status: rawStatus, totalAmount, paidAmount: 0, remainingAmount: rawStatus === 'Void/Cancelled' ? 0 : totalAmount };
  }
  if (invoiceType === 'purchase' && rawStatus === 'Menunggu Persetujuan') {
    return { status: 'Menunggu Persetujuan', totalAmount, paidAmount: 0, remainingAmount: totalAmount };
  }

  const paidFromAlloc = getActiveAllocatedAmount(invoiceType, invoice.id, payments, allocations);
  const paidAmount = Math.min(totalAmount, paidFromAlloc);
  const remainingAmount = Math.max(0, totalAmount - paidAmount);

  let status;
  if (totalAmount > 0 && remainingAmount <= 0.01) {
    status = 'Lunas';
  } else if (paidAmount > 0.01) {
    status = 'Dibayar Sebagian';
  } else {
    status = invoiceType === 'purchase' ? 'Disetujui - Belum Dibayar' : 'Belum Dibayar';
  }

  return { status, totalAmount, paidAmount, remainingAmount };
}

/**
 * Cek apakah invoice boleh dihapus atau di-void (Aturan Tahap 3.1).
 */
export function validateInvoiceCanBeDeletedOrVoided(invoice, invoiceType, payments = [], allocations = []) {
  const linked = getInvoicePaymentsList(invoiceType, invoice?.id, payments, allocations)
    .filter(p => p.status !== 'Void');

  if (linked.length > 0) {
    const numbers = linked.map(p => p.paymentNumber).join(', ');
    return {
      ok: false,
      linkedPayments: linked,
      message: `Invoice ini memiliki pembayaran ${numbers}. Batalkan pembayaran terlebih dahulu.`
    };
  }
  return { ok: true, linkedPayments: [] };
}

/**
 * Validasi lengkap sebelum membuat Transaksi Pengiriman / Penerimaan Bayaran.
 */
export function validatePaymentCreation({
  paymentType,
  paymentNumber,
  paymentDate,
  cashAccountCode,
  allocations = [],
  invoices = [],
  existingPayments = [],
  existingAllocations = [],
  accountingPeriods = [],
  coaList = []
}) {
  const errors = [];
  const trimmedNo = String(paymentNumber || '').trim();

  if (!trimmedNo) {
    errors.push('Nomor pembayaran wajib diisi.');
  } else {
    const dup = (existingPayments || []).find(
      p => String(p.paymentNumber || '').trim().toLowerCase() === trimmedNo.toLowerCase()
    );
    if (dup) {
      errors.push(`Nomor pembayaran "${trimmedNo}" sudah digunakan (duplikat). Gunakan nomor pembayaran lain.`);
    }
  }

  if (!paymentDate) {
    errors.push('Tanggal pembayaran wajib diisi.');
  } else {
    const periodCheck = validatePeriodNotLocked(paymentDate, accountingPeriods);
    if (!periodCheck.ok) {
      errors.push(periodCheck.message);
    }
  }

  if (!cashAccountCode) {
    errors.push('Akun Kas/Bank pembayaran wajib dipilih.');
  } else if (Array.isArray(coaList) && coaList.length > 0) {
    const acc = coaList.find(c => c.code === cashAccountCode);
    if (!acc || acc.isActive === false) {
      errors.push(`Akun Kas/Bank ${cashAccountCode} tidak ditemukan atau nonaktif di Master COA.`);
    }
  }

  if (!Array.isArray(allocations) || allocations.length === 0) {
    errors.push('Minimal satu invoice harus dialokasikan untuk pembayaran.');
  }

  const invoiceType = paymentType === 'pengiriman' ? 'purchase' : 'sales';
  let totalAllocated = 0;

  (allocations || []).forEach(alloc => {
    const amt = Number(alloc.amount) || 0;
    if (amt <= 0) {
      errors.push(`Nominal alokasi untuk invoice ${alloc.invoiceNumber || alloc.invoiceId} harus lebih dari 0.`);
      return;
    }
    const inv = (invoices || []).find(i => i.id === alloc.invoiceId);
    if (!inv) {
      errors.push(`Invoice ${alloc.invoiceNumber || alloc.invoiceId} tidak ditemukan.`);
      return;
    }
    if (inv.status === 'Draft' || inv.status === 'Menunggu Persetujuan' || inv.status === 'Ditolak' || inv.status === 'Void/Cancelled') {
      errors.push(`Invoice ${inv.invoiceNumber || inv.requestNumber} berstatus "${inv.status}" dan belum dapat dibayar.`);
      return;
    }
    const statusInfo = calculateInvoiceStatusFromAllocations({
      invoice: inv,
      invoiceType,
      payments: existingPayments,
      allocations: existingAllocations
    });
    if (amt > statusInfo.remainingAmount + 0.01) {
      errors.push(
        `Nominal pembayaran (${amt.toLocaleString('id-ID')}) untuk ${inv.invoiceNumber || inv.requestNumber} melebihi sisa tagihan (${statusInfo.remainingAmount.toLocaleString('id-ID')}).`
      );
      return;
    }
    totalAllocated += amt;
  });

  return {
    isValid: errors.length === 0,
    errors,
    totalAllocated
  };
}

/**
 * Ambil kode akun Hutang Usaha / Piutang Usaha tanpa hardcode.
 */
export function resolvePartnerControlAccount({
  invoice,
  invoiceType,
  coaList = [],
  coaMappings = [],
  taxSettings = null
}) {
  const findName = (code, fallback) => coaList.find(c => c.code === code)?.name || fallback;

  if (invoiceType === 'purchase') {
    const code = invoice?.coaCreditAccount
      || taxSettings?.purchaseMapping?.apAccountCode
      || coaMappings.find(m => m.mappingKey === 'default_ap')?.accountCode
      || coaList.find(c => c.category === 'Liability' && /utang usaha|hutang usaha/i.test(c.name || ''))?.code
      || '2-1001';
    return { code, name: findName(code, 'Hutang Usaha') };
  }

  const code = invoice?.arAccountCode
    || taxSettings?.salesMapping?.arAccountCode
    || coaMappings.find(m => m.mappingKey === 'default_ar')?.accountCode
    || coaList.find(c => c.category === 'Asset' && /piutang usaha/i.test(c.name || ''))?.code
    || '1-1003';
  return { code, name: findName(code, 'Piutang Usaha') };
}

/**
 * Bangun baris jurnal otomatis seimbang (Debit = Kredit) untuk Transaksi Pembayaran.
 * - Pengiriman Bayaran (Pembelian): Dr Hutang Usaha (per invoice), Cr Kas/Bank
 * - Penerimaan Bayaran (Penjualan): Dr Kas/Bank, Cr Piutang Usaha (per invoice)
 */
export function buildTwoStepPaymentJournalLines({
  paymentType,
  paymentNumber,
  cashAccountCode,
  cashAccountName = '',
  allocations = [],
  invoices = [],
  coaList = [],
  coaMappings = [],
  taxSettings = null
}) {
  const invoiceType = paymentType === 'pengiriman' ? 'purchase' : 'sales';
  const totalAmount = allocations.reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const resolvedCashName = cashAccountName || coaList.find(c => c.code === cashAccountCode)?.name || 'Kas / Bank';

  const lines = [];
  if (paymentType === 'pengiriman') {
    allocations.forEach(alloc => {
      const inv = invoices.find(i => i.id === alloc.invoiceId);
      const ap = resolvePartnerControlAccount({ invoice: inv, invoiceType: 'purchase', coaList, coaMappings, taxSettings });
      lines.push({
        accountCode: ap.code,
        accountName: ap.name,
        description: `Pengiriman Bayaran ${paymentNumber} untuk ${alloc.invoiceNumber || inv?.requestNumber}`,
        debit: Number(alloc.amount),
        credit: 0
      });
    });
    lines.push({
      accountCode: cashAccountCode,
      accountName: resolvedCashName,
      description: `Keluar Kas/Bank ${paymentNumber}`,
      debit: 0,
      credit: totalAmount
    });
  } else {
    lines.push({
      accountCode: cashAccountCode,
      accountName: resolvedCashName,
      description: `Masuk Kas/Bank ${paymentNumber}`,
      debit: totalAmount,
      credit: 0
    });
    allocations.forEach(alloc => {
      const inv = invoices.find(i => i.id === alloc.invoiceId);
      const ar = resolvePartnerControlAccount({ invoice: inv, invoiceType: 'sales', coaList, coaMappings, taxSettings });
      lines.push({
        accountCode: ar.code,
        accountName: ar.name,
        description: `Penerimaan Bayaran ${paymentNumber} atas ${alloc.invoiceNumber || inv?.invoiceNumber}`,
        debit: 0,
        credit: Number(alloc.amount)
      });
    });
  }

  return lines;
}

