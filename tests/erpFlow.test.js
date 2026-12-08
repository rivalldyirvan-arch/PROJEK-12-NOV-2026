import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { INITIAL_COA, INITIAL_PRODUCTS } from '../src/lib/initialData.js';
import {
  buildTrialBalance,
  buildIncomeStatement,
  buildBalanceSheet
} from '../src/lib/accountingService.js';
import {
  calculateBudgetSummary,
  buildTourAnalytics
} from '../src/lib/tourCostingService.js';

describe('1. Master COA & Produk Integrasi', () => {
  it('memiliki tepat 57 akun COA unik dengan kategori & saldo normal valid', () => {
    assert.equal(INITIAL_COA.length, 57);
    const codes = new Set(INITIAL_COA.map(c => c.code));
    assert.equal(codes.size, 57, 'Semua kode COA harus unik');

    const validCategories = new Set([
      'Asset', 'Liability', 'Equity', 'Revenue', 'COGS', 'Expense', 'Other Revenue', 'Other Expense'
    ]);
    for (const acc of INITIAL_COA) {
      assert.ok(validCategories.has(acc.category), `Kategori tidak valid pada ${acc.code}: ${acc.category}`);
      assert.ok(['Debit', 'Credit'].includes(acc.normalBalance), `Saldo normal tidak valid pada ${acc.code}`);
    }
  });

  it('seluruh produk bawaan merujuk pada kode COA yang ada di Master COA', () => {
    const codeSet = new Set(INITIAL_COA.map(c => c.code));
    for (const prod of INITIAL_PRODUCTS) {
      assert.ok(codeSet.has(prod.purchaseAccountCode), `Produk ${prod.code} purchaseAccountCode ${prod.purchaseAccountCode} tidak ada di COA`);
      assert.ok(codeSet.has(prod.salesAccountCode), `Produk ${prod.code} salesAccountCode ${prod.salesAccountCode} tidak ada di COA`);
      assert.ok(codeSet.has(prod.discountAccountCode), `Produk ${prod.code} discountAccountCode ${prod.discountAccountCode} tidak ada di COA`);
    }
  });
});

describe('2. Alur Akuntansi End-to-End: Pembelian, Penjualan, Neraca Saldo, Laba Rugi & Neraca', () => {
  const sampleJournals = [
    // 1. Setoran Modal Awal: Debit Bank 1-1002 Rp100.000.000, Kredit Modal 3-1001 Rp100.000.000
    {
      id: 'je-1',
      entryNumber: 'JU-202612-001',
      entryDate: '2026-12-01',
      status: 'Posted',
      lines: [
        { accountCode: '1-1002', accountName: 'Bank', debit: 100000000, credit: 0 },
        { accountCode: '3-1001', accountName: 'Modal Pemilik', debit: 0, credit: 100000000 }
      ]
    },
    // 2. Pengakuan Hutang Pembelian (PR Disetujui): DPP Rp10.000.000 + PPN 11% Rp1.100.000 = Hutang Usaha Rp11.100.000
    {
      id: 'je-2',
      entryNumber: 'PUR-202612-001',
      entryDate: '2026-12-02',
      status: 'Posted',
      referenceId: 'pr-1',
      referenceNo: 'PR-202612-001',
      lines: [
        { accountCode: '6-1006', accountName: 'Beban ATK & Percetakan', debit: 10000000, credit: 0 },
        { accountCode: '1-1007', accountName: 'Biaya Dibayar Dimuka', debit: 1100000, credit: 0 },
        { accountCode: '2-1001', accountName: 'Hutang Usaha (Vendor)', debit: 0, credit: 11100000 }
      ]
    },
    // 3. Faktur Penjualan dengan PPN 1.1% & Diskon Penjualan 4-1100
    // Subtotal 20.000.000, Diskon 1.000.000 -> DPP 19.000.000, PPN 1.1% = 209.000 -> Piutang 19.209.000
    {
      id: 'je-3',
      entryNumber: 'SLS-202612-001',
      entryDate: '2026-12-03',
      status: 'Posted',
      lines: [
        { accountCode: '1-1003', accountName: 'Piutang Usaha (Customer)', debit: 19209000, credit: 0 },
        { accountCode: '4-1100', accountName: 'Diskon Penjualan', debit: 1000000, credit: 0 },
        { accountCode: '4-1001', accountName: 'Pendapatan Tiket (Ticketing)', debit: 0, credit: 20000000 },
        { accountCode: '2-1006', accountName: 'Hutang Lain-lain', debit: 0, credit: 209000 }
      ]
    },
    // 4. Penyusutan Peralatan (Contra-Asset 1-1502) & Prive (Contra-Equity 3-1002)
    {
      id: 'je-4',
      entryNumber: 'ADJ-202612-001',
      entryDate: '2026-12-05',
      status: 'Posted',
      lines: [
        { accountCode: '6-1007', accountName: 'Beban Penyusutan', debit: 500000, credit: 0 },
        { accountCode: '1-1502', accountName: 'Akumulasi Penyusutan Peralatan', debit: 0, credit: 500000 }
      ]
    },
    {
      id: 'je-5',
      entryNumber: 'JU-202612-002',
      entryDate: '2026-12-06',
      status: 'Posted',
      lines: [
        { accountCode: '3-1002', accountName: 'Prive Pemilik', debit: 2000000, credit: 0 },
        { accountCode: '1-1002', accountName: 'Bank', debit: 0, credit: 2000000 }
      ]
    }
  ];

  it('Neraca Saldo (Trial Balance) seimbang sempurna tanpa orphanLines', () => {
    const tb = buildTrialBalance({
      coaList: INITIAL_COA,
      journalEntries: sampleJournals,
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.diffEnd, 0);
    assert.equal(tb.orphanLines.length, 0);
    assert.equal(tb.totals.mutDebit, tb.totals.mutCredit);
  });

  it('Neraca Saldo mendeteksi kode COA orphan jika ada jurnal dengan kode akun lama', () => {
    const withOrphan = [
      ...sampleJournals,
      {
        id: 'je-orphan',
        entryNumber: 'OLD-001',
        entryDate: '2026-12-07',
        status: 'Posted',
        lines: [
          { accountCode: '1153', accountName: 'PPN Masukan Lama', debit: 110000, credit: 0 },
          { accountCode: '2-1001', accountName: 'Hutang Usaha', debit: 0, credit: 110000 }
        ]
      }
    ];
    const tb = buildTrialBalance({
      coaList: INITIAL_COA,
      journalEntries: withOrphan,
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    assert.equal(tb.isBalanced, false);
    assert.equal(tb.orphanLines.length, 1);
    assert.equal(tb.orphanLines[0].accountCode, '1153');
  });

  it('Laba Rugi menghitung Diskon Penjualan 4-1100 sebagai pengurang pendapatan & Laba Bersih akurat', () => {
    const is = buildIncomeStatement({
      coaList: INITIAL_COA,
      journalEntries: sampleJournals,
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    // Pendapatan 20.000.000 - Diskon 1.000.000 = 19.000.000
    assert.equal(is.totalRevenue, 19000000);
    // Beban = 10.000.000 (ATK) + 500.000 (Penyusutan) = 10.500.000
    assert.equal(is.totalExpense, 10500000);
    // Laba Bersih = 19.000.000 - 10.500.000 = 8.500.000
    assert.equal(is.netProfit, 8500000);
  });

  it('Neraca seimbang (Aset = Liabilitas + Ekuitas termasuk Laba Tahun Berjalan, Contra-Asset & Prive)', () => {
    const bs = buildBalanceSheet({
      coaList: INITIAL_COA,
      journalEntries: sampleJournals,
      asOfDate: '2026-12-31'
    });
    // Aset: Bank 98.000.000 + Piutang 19.209.000 + Biaya Dibayar Dimuka 1.100.000 - Akum. Penyusutan 500.000 = 117.809.000
    assert.equal(bs.totalAssets, 117809000);
    // Liabilitas: Hutang Usaha 11.100.000 + Hutang Lain-lain (PPN) 209.000 = 11.309.000
    assert.equal(bs.totalLiabilities, 11309000);
    // Ekuitas: Modal 100.000.000 - Prive 2.000.000 + Laba Tahun Berjalan 8.500.000 = 106.500.000
    assert.equal(bs.totalEquity, 106500000);
    assert.equal(bs.isBalanced, true, `Neraca harus seimbang, selisih: ${bs.difference}`);
  });
});

describe('3. Alur Travel ERP: Tour Costing & 8 Laporan Profitabilitas', () => {
  const budgetLines = [
    { id: '1', category: 'Transport', productName: 'Tiket Pesawat', costingMethod: 'Per Pax', qty: 25, unitPrice: 7500000 },
    { id: '2', category: 'Transport', productName: 'Bus', costingMethod: 'Per Group', qty: 1, unitPrice: 5000000 },
    { id: '3', category: 'Guide', productName: 'Tour Leader', costingMethod: 'Fixed', qty: 1, unitPrice: 10000000 }
  ];

  it('menghitung Per Pax, Sharing Cost, dan Fixed Cost secara otomatis saat jumlah peserta berubah (25 -> 20)', () => {
    const calc25 = calculateBudgetSummary(budgetLines, 25, 25);
    // Bus 5jt / 25 = 200rb; Fixed 10jt / 25 = 400rb; Tiket 7.5jt -> Modal/pax = 8.1jt
    assert.equal(calc25.modalPerPax, 8100000);
    assert.equal(calc25.sellingPricePerPax, 10125000);

    const lines20 = budgetLines.map(l => (l.costingMethod === 'Per Pax' ? { ...l, qty: 20 } : l));
    const calc20 = calculateBudgetSummary(lines20, 20, 25);
    // Bus 5jt / 20 = 250rb; Fixed 10jt / 20 = 500rb; Tiket 7.5jt -> Modal/pax = 8.25jt
    assert.equal(calc20.modalPerPax, 8250000);
  });

  it('menghasilkan 8 metrik laporan manajerial berbasis Tour Code secara akurat', () => {
    const analytics = buildTourAnalytics({
      tours: [{ id: 't1', tourCode: 'CNY-001', name: 'Wonderful Yunnan', category: 'International', quota: 40, status: 'Open Booking' }],
      budgets: [{ tourCode: 'CNY-001', paxCount: 25, targetMarginPercent: 25, lines: budgetLines }],
      bookings: [{ id: 'b1', tourCode: 'CNY-001', seats: 28, totalAmount: 350000000, status: 'Confirmed' }],
      purchaseRequests: [
        { id: 'pr1', tourCode: 'CNY-001', vendorName: 'Holiday Inn', status: 'Disetujui', dpp: 120000000, items: [{ category: 'Hotel', description: 'Hotel Holiday Inn', subtotal: 120000000 }] }
      ],
      salesInvoices: [],
      vendorList: [],
      productList: []
    });

    assert.equal(analytics.tourMetrics.length, 1);
    const m = analytics.tourMetrics[0];
    assert.equal(m.bookedSeats, 28);
    assert.equal(m.availableSeats, 12);
    assert.equal(m.occupancyPercent, 70);
    assert.equal(m.revenue, 350000000);
    assert.equal(m.actualCost, 120000000);
    assert.equal(m.profit, 230000000);
    assert.equal(analytics.vendorCostAnalysis.length, 1);
    assert.equal(analytics.hotelCostRows.length, 1);
  });

  it('menghitung metode Per Room = Qty Kamar × Malam × Harga/Malam dan tidak mengalikan Malam untuk metode lain', () => {
    const linesWithRoom = [
      { id: 'r1', category: 'Hotel', productName: 'Tiket Hotel', costingMethod: 'Per Room', qty: 2, nights: 4, unitPrice: 750000 },
      { id: 'r2', category: 'Transport', productName: 'Bus', costingMethod: 'Per Group', qty: 1, nights: 4, unitPrice: 5000000 },
      { id: 'r3', category: 'Hotel', productName: 'Hotel Lama Tanpa Nights', costingMethod: 'Per Room', qty: 3, unitPrice: 1000000 }
    ];

    const calc = calculateBudgetSummary(linesWithRoom, 10, 20);
    // r1: 2 kamar × 4 malam × 750.000 = 6.000.000
    assert.equal(calc.computedLines[0].lineTotal, 6000000);
    assert.equal(calc.computedLines[0].nights, 4);
    // r2 (Per Group): nights diabaikan -> 1 × 5.000.000 = 5.000.000
    assert.equal(calc.computedLines[1].lineTotal, 5000000);
    assert.equal(calc.computedLines[1].nights, 1);
    // r3 (Per Room legacy tanpa nights): default nights = 1 -> 3 × 1 × 1.000.000 = 3.000.000
    assert.equal(calc.computedLines[2].lineTotal, 3000000);
    assert.equal(calc.computedLines[2].nights, 1);

    // Total Modal = 6jt + 5jt + 3jt = 14.000.000; Modal/Pax = 1.400.000; Harga Jual/Pax (+20%) = 1.680.000
    assert.equal(calc.totalBudgetCost, 14000000);
    assert.equal(calc.modalPerPax, 1400000);
    assert.equal(calc.sellingPricePerPax, 1680000);
    assert.equal(calc.profitPerPax, 280000);
    assert.equal(calc.projectedProfit, 2800000);

    // Guard jumlah peserta 0 (tidak NaN / Infinity)
    const zeroPax = calculateBudgetSummary(linesWithRoom, 0, 20);
    assert.ok(Number.isFinite(zeroPax.modalPerPax));
    assert.equal(zeroPax.paxCount, 1);
  });
});
