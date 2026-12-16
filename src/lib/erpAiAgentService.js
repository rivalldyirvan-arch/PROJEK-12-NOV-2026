import { formatRupiah } from './taxRules.js';
import {
  calculateBalancesFromJournals,
  buildTrialBalance,
  buildBalanceSheet,
  buildCashFlowStatement
} from './accountingService.js';
import { filterCashBankAccounts } from './paymentService.js';

/**
 * Diagnostik mendalam kesehatan akuntansi:
 * 1. Rekonsiliasi Laporan Arus Kas (Hitung per Jurnal vs Saldo GL)
 * 2. Keseimbangan Neraca Saldo + deteksi kode COA Orphan
 * 3. Keseimbangan Neraca (Aset vs Liabilitas + Ekuitas)
 * 4. Deteksi Jurnal Posted yang Debit !== Kredit
 */
export function diagnoseAccountingAndCashFlow(erpData = {}) {
  const { coaList = [], journalEntries = [] } = erpData;
  const today = new Date().toISOString().slice(0, 10);
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const tb = buildTrialBalance({ coaList, journalEntries });
  const bs = buildBalanceSheet({ coaList, journalEntries, asOfDate: today });
  const cf = buildCashFlowStatement({
    coaList,
    journalEntries,
    startDate: yearStart,
    endDate: today
  });

  const unbalancedJournals = (journalEntries || [])
    .filter(j => j.status === 'Posted')
    .map(j => {
      const d = (j.lines || []).reduce((s, l) => s + (Number(l.debit) || 0), 0);
      const c = (j.lines || []).reduce((s, l) => s + (Number(l.credit) || 0), 0);
      return { entryNumber: j.entryNumber, entryDate: j.entryDate, debit: d, credit: c, diff: d - c };
    })
    .filter(x => Math.abs(x.diff) >= 1);

  const orphanLines = (tb.orphanLines || []).slice(0, 10);
  const issues = [];

  if (!cf.reconciled) {
    issues.push(
      `Rekonsiliasi Arus Kas selisih ${formatRupiah(Math.abs(cf.difference))} (Hitung per Jurnal: ${formatRupiah(cf.calculatedEndingCash)} vs Saldo GL: ${formatRupiah(cf.closingCash)}).`
    );
  }
  if (!tb.isBalanced) {
    issues.push(
      `Neraca Saldo belum seimbang (Debit: ${formatRupiah(tb.totals?.endDebit || 0)} vs Kredit: ${formatRupiah(tb.totals?.endCredit || 0)}).`
    );
  }
  if (!bs.isBalanced) {
    issues.push(
      `Neraca belum seimbang (Aset: ${formatRupiah(bs.totalAssets)} vs Liabilitas+Ekuitas: ${formatRupiah(bs.totalLiabilitiesAndEquity)}, selisih ${formatRupiah(bs.difference)}).`
    );
  }
  if (orphanLines.length > 0) {
    const orphanCodes = [...new Set(orphanLines.map(o => o.accountCode))].join(', ');
    issues.push(`Ditemukan ${tb.orphanLines.length} baris jurnal memakai kode COA tidak terdaftar di Master COA: ${orphanCodes}.`);
  }
  if (unbalancedJournals.length > 0) {
    const jList = unbalancedJournals.slice(0, 5).map(j => `${j.entryNumber} (selisih ${formatRupiah(j.diff)})`).join(', ');
    issues.push(`Ditemukan ${unbalancedJournals.length} jurnal Posted tidak seimbang: ${jList}.`);
  }

  return {
    period: { startDate: yearStart, endDate: today },
    cashFlow: {
      reconciled: cf.reconciled,
      openingCash: cf.openingCash,
      operatingCashFlow: cf.operatingCashFlow,
      investingCashFlow: cf.investingCashFlow,
      financingCashFlow: cf.financingCashFlow,
      netCashChange: cf.netCashChange,
      calculatedEndingCash: cf.calculatedEndingCash,
      closingCash: cf.closingCash,
      difference: cf.difference
    },
    trialBalance: {
      isBalanced: tb.isBalanced,
      orphanCount: (tb.orphanLines || []).length,
      orphanCodes: [...new Set(orphanLines.map(o => o.accountCode))]
    },
    balanceSheet: {
      isBalanced: bs.isBalanced,
      totalAssets: bs.totalAssets,
      totalLiabilitiesAndEquity: bs.totalLiabilitiesAndEquity,
      difference: bs.difference
    },
    unbalancedJournals,
    issues,
    allHealthy: issues.length === 0
  };
}

/**
 * Bangun ringkasan data ERP real-time (100% akurat & terverifikasi dari state live)
 * Digunakan baik oleh Mode Smart ERP (lokal tanpa API Key) maupun sebagai Grounded Context
 * untuk Mode Gemini AI Pro agar AI tidak pernah mengarang angka keuangan.
 */
export function buildErpLiveSnapshot(erpData = {}) {
  const {
    coaList = [],
    journalEntries = [],
    salesInvoices = [],
    purchaseRequests = [],
    tourList = [],
    tourBookings = [],
    employees = [],
    employeeLoans = [],
    payrollRuns = [],
    payments = [],
    paymentAllocations = []
  } = erpData;

  const today = new Date().toISOString().slice(0, 10);

  // 1. Saldo COA & Neraca Saldo
  const balancesMap = calculateBalancesFromJournals(coaList, journalEntries);
  const tb = buildTrialBalance({ coaList, journalEntries });

  // 2. Kas & Bank
  const cashBankCoas = filterCashBankAccounts(coaList);
  const cashBankDetails = cashBankCoas.map(c => ({
    code: c.code,
    name: c.name,
    balance: Number(balancesMap[c.code]?.netBalance || 0)
  }));
  const totalCashBank = cashBankDetails.reduce((s, c) => s + c.balance, 0);

  // 3. Penjualan & Piutang
  const activeSales = salesInvoices.filter(inv => !['Void', 'Dibatalkan', 'Draft'].includes(inv.status));
  const totalSalesRevenue = activeSales.reduce((s, inv) => s + Number(inv.totalAmount || inv.grandTotal || 0), 0);
  const paidBySalesId = new Map();
  (paymentAllocations || []).forEach(a => {
    const p = (payments || []).find(pay => pay.id === a.paymentId && pay.status !== 'Void' && pay.paymentType === 'penerimaan');
    if (p && a.invoiceId) {
      paidBySalesId.set(a.invoiceId, (paidBySalesId.get(a.invoiceId) || 0) + Number(a.amount || 0));
    }
  });

  const unpaidSales = activeSales
    .map(inv => {
      const total = Number(inv.totalAmount || inv.grandTotal || 0);
      const paid = Math.max(Number(inv.paidAmount || 0), paidBySalesId.get(inv.id) || 0);
      const remaining = Math.max(0, total - paid);
      const isOverdue = Boolean(inv.dueDate && inv.dueDate < today && remaining > 0.01);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName || '-',
        dueDate: inv.dueDate || '-',
        total,
        paid,
        remaining,
        isOverdue
      };
    })
    .filter(x => x.remaining > 0.01 && !['Lunas'].includes(salesInvoices.find(i => i.id === x.id)?.status));

  const totalReceivable = unpaidSales.reduce((s, x) => s + x.remaining, 0);
  const overdueSales = unpaidSales.filter(x => x.isOverdue);

  // 4. Pembelian & Pengajuan (PR)
  const pendingApprovalPrs = purchaseRequests.filter(p => p.status === 'Menunggu Persetujuan');
  const approvedUnpaidPrs = purchaseRequests.filter(p =>
    ['Disetujui - Belum Dibayar', 'Disetujui', 'Dibayar Sebagian', 'Sebagian Dibayar'].includes(p.status)
  );
  const totalPayablePr = approvedUnpaidPrs.reduce((s, p) => {
    const total = Number(p.totalPayable || p.totalAmount || 0);
    const paid = Number(p.paidAmount || 0);
    return s + Math.max(0, total - paid);
  }, 0);

  // 5. Laba Rugi Ringkas dari Saldo COA
  let totalIncome = 0;
  let totalExpense = 0;
  coaList.forEach(c => {
    const bal = Number(balancesMap[c.code]?.netBalance || 0);
    const cat = String(c.category || '').toLowerCase();
    if (cat === 'revenue' || cat === 'pendapatan' || String(c.code || '').startsWith('4-')) {
      totalIncome += bal;
    } else if (
      cat === 'expense' ||
      cat === 'beban' ||
      cat === 'cogs' ||
      cat === 'hpp' ||
      String(c.code || '').startsWith('5-') ||
      String(c.code || '').startsWith('6-') ||
      String(c.code || '').startsWith('7-')
    ) {
      totalExpense += bal;
    }
  });
  const netProfit = totalIncome - totalExpense;

  // 6. Travel ERP (Tour & Booking)
  const confirmedBookings = tourBookings.filter(b => b.status === 'Confirmed');
  const totalTourBookingValue = confirmedBookings.reduce(
    (s, b) => s + Number(b.finalTotalPrice || b.totalPrice || (Number(b.paxCount || 0) * Number(b.pricePerPax || 0))),
    0
  );
  const pendingDiscountBookings = tourBookings.filter(b => b.discountStatus === 'Pending Approval');

  // 7. Karyawan & Payroll
  const activeEmployees = employees.filter(e => e.isActive !== false && !['Resign', 'Berakhir'].includes(e.employmentStatus));
  const postedPayrolls = payrollRuns.filter(r => r.status === 'Posted');
  const latestPayroll = postedPayrolls[0] || null;
  const activeLoans = employeeLoans.filter(l => l.status === 'Active' && Number(l.remainingAmount || 0) > 0);
  const totalEmployeeLoanRemaining = activeLoans.reduce((s, l) => s + Number(l.remainingAmount || 0), 0);

  // 8. Pajak Ringkas
  const ppnMasukanBal = Number(balancesMap['1-1008']?.netBalance || balancesMap['1-1007']?.netBalance || 0);
  const ppnKeluaranBal = Number(balancesMap['2-1008']?.netBalance || balancesMap['2-1006']?.netBalance || 0);
  const pph21PayableBal = Number(balancesMap['2-1007']?.netBalance || 0);
  const pph23PayableBal = Number(balancesMap['2-1011']?.netBalance || 0);

  // 9. Diagnostik Akuntansi & Arus Kas
  const diagnostics = diagnoseAccountingAndCashFlow(erpData);

  return {
    asOfDate: today,
    diagnostics,
    accounting: {
      isTrialBalanceBalanced: tb.isBalanced,
      totalDebit: tb.totals?.endDebit || 0,
      totalCredit: tb.totals?.endCredit || 0,
      postedJournalCount: journalEntries.filter(j => j.status === 'Posted').length,
      totalIncome,
      totalExpense,
      netProfit
    },
    cashBank: {
      totalCashBank,
      accounts: cashBankDetails
    },
    sales: {
      activeInvoiceCount: activeSales.length,
      totalSalesRevenue,
      unpaidCount: unpaidSales.length,
      totalReceivable,
      overdueCount: overdueSales.length,
      topUnpaid: unpaidSales.slice(0, 5)
    },
    purchases: {
      totalCount: purchaseRequests.length,
      pendingApprovalCount: pendingApprovalPrs.length,
      pendingApprovalList: pendingApprovalPrs.slice(0, 5).map(p => ({
        requestNumber: p.requestNumber,
        vendorName: p.vendorName || '-',
        title: p.title || '-',
        amount: Number(p.totalPayable || p.totalAmount || 0)
      })),
      approvedUnpaidCount: approvedUnpaidPrs.length,
      totalPayablePr
    },
    travel: {
      tourCount: tourList.length,
      confirmedBookingCount: confirmedBookings.length,
      totalTourBookingValue,
      pendingDiscountCount: pendingDiscountBookings.length,
      recentTours: tourList.slice(0, 5).map(t => ({
        tourCode: t.tourCode,
        name: t.name,
        departureDate: t.departureDate || '-'
      }))
    },
    hrPayroll: {
      activeEmployeeCount: activeEmployees.length,
      postedPayrollCount: postedPayrolls.length,
      latestPayroll: latestPayroll
        ? {
            payrollNumber: latestPayroll.payrollNumber,
            period: `${latestPayroll.periodMonth}/${latestPayroll.periodYear}`,
            totalNetPay: Number(latestPayroll.totalNetPay || 0),
            totalPph21: Number(latestPayroll.totalPph21 || 0)
          }
        : null,
      activeLoanCount: activeLoans.length,
      totalEmployeeLoanRemaining
    },
    tax: {
      ppnMasukanBal,
      ppnKeluaranBal,
      pph21PayableBal,
      pph23PayableBal
    }
  };
}

/**
 * Mesin AI ERP Lokal (Deterministic, 0 biaya API, 100% bebas halusinasi angka)
 * Langsung menjawab pertanyaan keuangan, tour, pembelian, penjualan, payroll & pajak.
 */
export function answerWithLocalErpEngine(query, erpData = {}) {
  const q = String(query || '').toLowerCase().trim();
  const snap = buildErpLiveSnapshot(erpData);

  // Intent 0: Diagnostik Arus Kas, Rekonsiliasi, Selisih, Orphan, atau Audit Laporan Keuangan
  if (/(arus kas|cash flow|rekonsiliasi|selisih|tidak seimbang|masalah|eror|error|audit|orphan|cek laporan)/.test(q)) {
    const diag = snap.diagnostics;
    const cf = diag.cashFlow;
    const issueLines = diag.issues.length
      ? diag.issues.map((iss, i) => `${i + 1}. ⚠️ ${iss}`).join('\n')
      : '• ✅ Tidak ditemukan masalah — Arus Kas, Neraca Saldo, Neraca, dan seluruh Jurnal Posted seimbang sempurna!';
    return {
      text:
        `**Hasil Audit & Diagnostik Laporan Keuangan (YTD ${diag.period.startDate} s/d ${diag.period.endDate})**\n` +
        `• **Rekonsiliasi Arus Kas**: ${cf.reconciled ? '✅ SEIMBANG' : `⚠️ SELISIH ${formatRupiah(Math.abs(cf.difference))}`}\n` +
        `  - Kas Awal: ${formatRupiah(cf.openingCash)} | Operasi: ${formatRupiah(cf.operatingCashFlow)} | Investasi: ${formatRupiah(cf.investingCashFlow)} | Pendanaan: ${formatRupiah(cf.financingCashFlow)}\n` +
        `  - Hitung per Jurnal: **${formatRupiah(cf.calculatedEndingCash)}** vs Saldo GL: **${formatRupiah(cf.closingCash)}**\n` +
        `• **Neraca Saldo**: ${diag.trialBalance.isBalanced ? '✅ SEIMBANG' : '⚠️ TIDAK SEIMBANG'} (Akun Orphan: ${diag.trialBalance.orphanCount})\n` +
        `• **Neraca (Balance Sheet)**: ${diag.balanceSheet.isBalanced ? '✅ SEIMBANG' : `⚠️ SELISIH ${formatRupiah(diag.balanceSheet.difference)}`}\n` +
        `• **Jurnal Posted Bermasalah**: ${diag.unbalancedJournals.length} jurnal\n\n` +
        `**Temuan & Rekomendasi:**\n${issueLines}`,
      actions: [
        { label: 'Buka Laporan Keuangan', tab: 'financial-statements' },
        { label: 'Buka Jurnal Umum', tab: 'journals' },
        { label: 'Validasi Sistem (10 Tes)', tab: 'system-validation' }
      ]
    };
  }

  // Intent 1: Neraca Saldo / Laba Rugi / Jurnal / Keseimbangan (cek sebelum kata 'saldo' umum)
  if (/(neraca|seimbang|balance|laba|rugi|profit|jurnal|buku besar)/.test(q)) {
    return {
      text:
        `**Status Kesehatan Akuntansi & Laba Rugi**\n` +
        `• Status Neraca Saldo: **${snap.accounting.isTrialBalanceBalanced ? '✅ SEIMBANG' : '⚠️ PERLU PENGECEKAN'}**\n` +
        `• Total Debit / Kredit: **${formatRupiah(snap.accounting.totalDebit)}** / **${formatRupiah(snap.accounting.totalCredit)}**\n` +
        `• Jumlah Jurnal Posted: **${snap.accounting.postedJournalCount} jurnal**\n` +
        `• Total Pendapatan: **${formatRupiah(snap.accounting.totalIncome)}**\n` +
        `• Total Beban/HPP: **${formatRupiah(snap.accounting.totalExpense)}**\n` +
        `• Laba Bersih Berjalan: **${formatRupiah(snap.accounting.netProfit)}**`,
      actions: [
        { label: 'Buka Neraca Saldo', tab: 'trial-balance' },
        { label: 'Buka Laporan Keuangan', tab: 'financial-statements' }
      ]
    };
  }

  // Intent 2: Kas & Bank
  if (/(kas|bank|saldo|likuiditas|rekening|uang tunai)/.test(q)) {
    const lines = snap.cashBank.accounts
      .map(a => `• **${a.code} — ${a.name}**: ${formatRupiah(a.balance)}`)
      .join('\n');
    return {
      text: `**Ringkasan Saldo Kas & Bank (per ${snap.asOfDate})**\nTotal Likuiditas: **${formatRupiah(snap.cashBank.totalCashBank)}**\n\n${lines || '• Belum ada akun Kas/Bank aktif.'}`,
      actions: [{ label: 'Buka Kas & Bank', tab: 'expenses' }]
    };
  }

  // Intent 2: Piutang / Invoice / Penjualan / Jatuh Tempo
  if (/(piutang|invoice|tagihan|jatuh tempo|overdue|penjualan|omzet|customer)/.test(q)) {
    const topLines = snap.sales.topUnpaid.length
      ? snap.sales.topUnpaid
          .map(
            inv =>
              `• **${inv.invoiceNumber}** (${inv.customerName}) — Sisa **${formatRupiah(inv.remaining)}**${inv.isOverdue ? ' ⚠️ Jatuh Tempo' : ` (JT: ${inv.dueDate})`}`
          )
          .join('\n')
      : '• Tidak ada invoice belum lunas saat ini.';
    return {
      text:
        `**Ringkasan Penjualan & Piutang**\n` +
        `• Total Omzet Faktur Aktif (${snap.sales.activeInvoiceCount} inv): **${formatRupiah(snap.sales.totalSalesRevenue)}**\n` +
        `• Total Piutang Belum Lunas (${snap.sales.unpaidCount} inv): **${formatRupiah(snap.sales.totalReceivable)}**\n` +
        `• Invoice Jatuh Tempo (Overdue): **${snap.sales.overdueCount} invoice**\n\n` +
        `**Daftar Tagihan Belum Lunas:**\n${topLines}`,
      actions: [{ label: 'Buka Penjualan & Piutang', tab: 'sales' }]
    };
  }

  // Intent 3: Pembelian / PR / Approval / Hutang Vendor
  if (/(pembelian|pengajuan|\bpr\b|approval|persetujuan|hutang|vendor|supplier)/.test(q)) {
    const pendingLines = snap.purchases.pendingApprovalList.length
      ? snap.purchases.pendingApprovalList
          .map(p => `• **${p.requestNumber}** — ${p.vendorName}: ${p.title} (**${formatRupiah(p.amount)}**)`)
          .join('\n')
      : '• Tidak ada PR yang menunggu persetujuan.';
    return {
      text:
        `**Ringkasan Pengajuan & Pembelian (PR)**\n` +
        `• PR Menunggu Persetujuan: **${snap.purchases.pendingApprovalCount} pengajuan**\n` +
        `• PR Disetujui Belum Lunas: **${snap.purchases.approvedUnpaidCount} pengajuan** (Total Sisa Hutang: **${formatRupiah(snap.purchases.totalPayablePr)}**)\n\n` +
        `**Antrean Approval:**\n${pendingLines}`,
      actions: [{ label: 'Buka Pengajuan & Pembelian', tab: 'purchases' }]
    };
  }

  // Intent 4: Tour / Budget / Booking / Margin
  if (/(tour|paket|booking|peserta|budget|itinerary|diskon|margin)/.test(q)) {
    const tourLines = snap.travel.recentTours.length
      ? snap.travel.recentTours.map(t => `• **${t.tourCode}** — ${t.name} (Berangkat: ${t.departureDate})`).join('\n')
      : '• Belum ada data Master Tour.';
    return {
      text:
        `**Ringkasan Travel ERP (Master Tour & Booking)**\n` +
        `• Jumlah Paket Tour Terdaftar: **${snap.travel.tourCount} Tour Code**\n` +
        `• Booking Confirmed: **${snap.travel.confirmedBookingCount} booking** (Nilai: **${formatRupiah(snap.travel.totalTourBookingValue)}**)\n` +
        `• Pengajuan Diskon Menunggu Approval Manager: **${snap.travel.pendingDiscountCount}**\n\n` +
        `**Tour Terbaru:**\n${tourLines}`,
      actions: [
        { label: 'Buka Master Tour & Budget', tab: 'tours' },
        { label: 'Buka Profitabilitas Tour', tab: 'tour-reports' }
      ]
    };
  }

  // Intent 5: Karyawan / Gaji / Payroll / BPJS
  if (/(karyawan|gaji|payroll|bpjs|pinjaman|slip|resign)/.test(q)) {
    const latestTxt = snap.hrPayroll.latestPayroll
      ? `• Payroll Terakhir: **${snap.hrPayroll.latestPayroll.payrollNumber}** (${snap.hrPayroll.latestPayroll.period}) — Take Home Pay **${formatRupiah(snap.hrPayroll.latestPayroll.totalNetPay)}**, PPh 21 **${formatRupiah(snap.hrPayroll.latestPayroll.totalPph21)}**`
      : '• Belum ada riwayat posting payroll.';
    return {
      text:
        `**Ringkasan Karyawan, BPJS & Penggajian**\n` +
        `• Karyawan Aktif: **${snap.hrPayroll.activeEmployeeCount} orang**\n` +
        `• Pinjaman Karyawan Aktif: **${snap.hrPayroll.activeLoanCount}** (Sisa Piutang: **${formatRupiah(snap.hrPayroll.totalEmployeeLoanRemaining)}**)\n` +
        `${latestTxt}`,
      actions: [{ label: 'Buka Karyawan, BPJS & Gaji', tab: 'employees' }]
    };
  }

  // Intent 6: Pajak PPN / PPh
  if (/(pajak|ppn|pph|djp|faktur pajak)/.test(q)) {
    return {
      text:
        `**Ringkasan Posisi Akun Pajak (dari Jurnal Umum)**\n` +
        `• PPN Masukan: **${formatRupiah(snap.tax.ppnMasukanBal)}**\n` +
        `• PPN Keluaran: **${formatRupiah(snap.tax.ppnKeluaranBal)}**\n` +
        `• Hutang PPh 21: **${formatRupiah(snap.tax.pph21PayableBal)}**\n` +
        `• Hutang PPh 23: **${formatRupiah(snap.tax.pph23PayableBal)}**`,
      actions: [
        { label: 'Buka Rekap Pajak', tab: 'taxes' },
        { label: 'Pengaturan Pajak & COA', tab: 'tax-settings' }
      ]
    };
  }

  // Default: Ringkasan Eksekutif Lengkap
  return {
    text:
      `**Ringkasan Eksekutif ERP (per ${snap.asOfDate})**\n` +
      `• **Kas & Bank**: ${formatRupiah(snap.cashBank.totalCashBank)}\n` +
      `• **Piutang Belum Lunas**: ${formatRupiah(snap.sales.totalReceivable)} (${snap.sales.overdueCount} jatuh tempo)\n` +
      `• **PR Menunggu Approval**: ${snap.purchases.pendingApprovalCount} pengajuan | Sisa Hutang PR: ${formatRupiah(snap.purchases.totalPayablePr)}\n` +
      `• **Laba Bersih Berjalan**: ${formatRupiah(snap.accounting.netProfit)} (Neraca: ${snap.accounting.isTrialBalanceBalanced ? '✅ Seimbang' : '⚠️ Cek Selisih'})\n` +
      `• **Travel ERP**: ${snap.travel.tourCount} Tour Code | ${snap.travel.confirmedBookingCount} Booking Confirmed\n` +
      `• **HR & Payroll**: ${snap.hrPayroll.activeEmployeeCount} Karyawan Aktif\n\n` +
      `_Ketik pertanyaan spesifik (misal: "saldo kas", "piutang jatuh tempo", "PR pending", "status tour", "pajak PPN", atau upload foto nota untuk buat Draft PR otomatis)._`,
    actions: [
      { label: 'Dashboard', tab: 'dashboard' },
      { label: 'Penjualan', tab: 'sales' },
      { label: 'Pembelian', tab: 'purchases' }
    ]
  };
}

/**
 * Konversi hasil ekstraksi OCR Nota/Invoice dari AI menjadi payload Draft PR yang aman
 * (selalu berstatus Draft agar direview manusia sebelum di-Approve).
 */
export function buildDraftPrPayloadFromOcr(extracted = {}, { vendorList = [], productList = [], purchaseRequests = [], currentUser = null } = {}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const reqDate = extracted.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(extracted.invoiceDate)
    ? extracted.invoiceDate
    : todayStr;
  const ym = reqDate.replace(/-/g, '').slice(0, 6);
  const seq = String((purchaseRequests || []).length + 1).padStart(3, '0');
  const requestNumber = `PR-${ym}-${seq}`;

  const matchedVendor = (vendorList || []).find(
    v => extracted.vendorName && String(v.name || '').toLowerCase().includes(String(extracted.vendorName).toLowerCase())
  );
  const defaultProduct = (productList || []).find(p => p.isPurchased !== false && p.purchaseAccountCode) || productList[0];

  const rawItems = Array.isArray(extracted.items) && extracted.items.length > 0
    ? extracted.items
    : [{ description: extracted.title || 'Pembelian dari Nota OCR AI', qty: 1, unitPrice: Number(extracted.totalAmount || 0), ppnRate: 0 }];

  const items = rawItems.map((it, idx) => {
    const qty = Math.max(1, Number(it.qty) || 1);
    const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
    const ppnRate = Number(it.ppnRate) || 0;
    const subtotal = qty * unitPrice;
    const ppnAmount = Math.round(subtotal * (ppnRate / 100));
    return {
      id: `item-ocr-${Date.now()}-${idx}`,
      productId: defaultProduct?.id || '',
      productCode: defaultProduct?.code || '',
      productName: defaultProduct?.name || '',
      description: String(it.description || extracted.title || 'Item Nota').trim(),
      qty,
      unit: 'Unit',
      unitPrice,
      subtotal,
      ppnRate,
      ppnAmount,
      coaCode: defaultProduct?.purchaseAccountCode || '6-1006'
    };
  });

  const dppAmount = items.reduce((s, i) => s + i.subtotal, 0);
  const ppnAmount = items.reduce((s, i) => s + i.ppnAmount, 0);
  const totalPayable = dppAmount + ppnAmount;

  return {
    id: `pr-ocr-${Date.now()}`,
    requestNumber,
    requestDate: reqDate,
    dueDate: '',
    requesterName: currentUser?.fullName || 'AI Agent OCR',
    department: 'Finance & Accounting',
    vendorId: matchedVendor?.id || '',
    vendorName: matchedVendor?.name || extracted.vendorName || 'Vendor (Hasil OCR AI)',
    title: extracted.title || `Pengadaan dari Nota ${extracted.invoiceNumber || requestNumber}`,
    status: 'Draft',
    items,
    dppAmount,
    ppnAmount,
    pphAmount: 0,
    totalAmount: totalPayable,
    totalPayable,
    coaDebitAccount: items[0]?.coaCode || '6-1006',
    notes: `[Draft Otomatis AI OCR] ${extracted.invoiceNumber ? `Ref Nota: ${extracted.invoiceNumber}. ` : ''}${extracted.notes || ''}`.trim()
  };
}
