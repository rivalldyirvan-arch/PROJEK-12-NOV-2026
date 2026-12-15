import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
if (!globalThis.localStorage) {
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
}

import { INITIAL_COA } from '../src/lib/initialData.js';
import { filterCashBankAccounts } from '../src/lib/paymentService.js';
import { saveSalesInvoice, fetchJournalEntries, fetchSalesInvoices, createTwoStepPayment } from '../src/lib/databaseService.js';
import {
  generateBillingSummaryNumber,
  enrichBillingSummary,
  buildActiveBillingSummaryByInvoiceMap,
  saveBillingSummary,
  fetchBillingSummaries,
  cancelBillingSummary
} from '../src/lib/billingSummaryService.js';

describe('Billing Summary (Pengelompokan Multi-Invoice Penagihan)', () => {
  it('1. Mengelompokkan beberapa invoice aktif ke Billing Summary tanpa membuat jurnal ganda & menghitung total real-time', async () => {
    globalThis.localStorage.clear();

    const inv1 = await saveSalesInvoice(
      {
        invoiceNumber: 'INV-202612-101',
        invoiceDate: '2026-12-10',
        dueDate: '2026-12-25',
        customerId: 'cust-1',
        customerName: 'PT Maju Bersama',
        title: 'Tiket Pesawat Direksi',
        subtotal: 5000000,
        discount: 0,
        ppnRate: 0,
        ppnAmount: 0,
        items: [{ description: 'Tiket CGK-SIN', qty: 2, unit: 'Pax', unitPrice: 2500000, amount: 5000000, salesAccountCode: '4-1001' }]
      },
      { postNow: true, coaList: INITIAL_COA }
    );

    const inv2 = await saveSalesInvoice(
      {
        invoiceNumber: 'INV-202612-102',
        invoiceDate: '2026-12-11',
        dueDate: '2026-12-25',
        customerId: 'cust-1',
        customerName: 'PT Maju Bersama',
        title: 'Pengurusan Visa Bisnis',
        subtotal: 3000000,
        discount: 0,
        ppnRate: 11,
        ppnAmount: 330000,
        items: [{ description: 'Visa Bisnis', qty: 2, unit: 'Pax', unitPrice: 1500000, amount: 3000000, salesAccountCode: '4-1007' }]
      },
      { postNow: true, coaList: INITIAL_COA }
    );

    const journalsBefore = await fetchJournalEntries();
    const journalCountBefore = journalsBefore.length;

    const allInvoices = await fetchSalesInvoices();
    const bs = await saveBillingSummary(
      {
        summaryDate: '2026-12-13',
        dueDate: '2026-12-28',
        customerId: 'cust-1',
        customerName: 'PT Maju Bersama',
        title: 'Rekapitulasi Tagihan Perjalanan Dinas Desember 2026',
        invoiceIds: [inv1.id, inv2.id]
      },
      { salesInvoices: allInvoices, currentUser: { id: 'u-1', fullName: 'Admin Finance' } }
    );

    assert.equal(bs.summaryNumber, 'BS-202612-001');
    assert.equal(bs.invoiceIds.length, 2);

    // Pastikan TIDAK ada jurnal baru saat membuat Billing Summary (anti double-counting)
    const journalsAfter = await fetchJournalEntries();
    assert.equal(journalsAfter.length, journalCountBefore, 'Billing Summary tidak boleh membentuk jurnal penjualan/piutang ganda');

    // Verifikasi perhitungan agregat real-time
    const enriched = enrichBillingSummary(bs, allInvoices);
    assert.equal(enriched.totalDpp, 8000000);
    assert.equal(enriched.totalPpn, 330000);
    assert.equal(enriched.totalAmount, 8330000);
    assert.equal(enriched.totalPaid, 0);
    assert.equal(enriched.totalRemaining, 8330000);
    assert.equal(enriched.computedStatus, 'Belum Dibayar');

    // Nomor urut berikutnya otomatis BS-202612-002
    const nextNo = generateBillingSummaryNumber('2026-12-15', [bs]);
    assert.equal(nextNo, 'BS-202612-002');
  });

  it('2. Mencegah duplikasi invoice di 2 Billing Summary aktif & menolak invoice Draft/Void, serta melepaskan ikatan saat dibatalkan', async () => {
    const allInvoices = await fetchSalesInvoices();
    const existingList = await fetchBillingSummaries();
    const activeBs = existingList[0];

    // Coba masukkan invoice yang sudah ada di BS-202612-001 ke BS baru -> wajib ditolak
    await assert.rejects(
      () =>
        saveBillingSummary(
          {
            summaryDate: '2026-12-14',
            customerName: 'PT Maju Bersama',
            invoiceIds: [activeBs.invoiceIds[0]]
          },
          { salesInvoices: allInvoices }
        ),
      /sudah tergabung di Billing Summary aktif/i
    );

    // Buat invoice Draft -> wajib ditolak masuk Billing Summary
    const draftInv = await saveSalesInvoice(
      {
        invoiceNumber: 'INV-DRAFT-999',
        invoiceDate: '2026-12-14',
        customerName: 'PT Maju Bersama',
        title: 'Invoice Draft',
        subtotal: 1000000,
        items: [{ description: 'Hotel', qty: 1, unit: 'Malam', unitPrice: 1000000, amount: 1000000, salesAccountCode: '4-1003' }]
      },
      { postNow: false, coaList: INITIAL_COA }
    );

    const updatedInvoices = await fetchSalesInvoices();
    await assert.rejects(
      () =>
        saveBillingSummary(
          {
            summaryDate: '2026-12-14',
            customerName: 'PT Maju Bersama',
            invoiceIds: [draftInv.id]
          },
          { salesInvoices: updatedInvoices }
        ),
      /berstatus Draft/i
    );

    // Batalkan BS-202612-001 -> invoice di dalamnya bebas untuk dikelompokkan kembali
    const cancelled = await cancelBillingSummary(activeBs, 'Revisi pengelompokan tagihan');
    assert.equal(cancelled.status, 'Dibatalkan');

    const afterCancelList = await fetchBillingSummaries();
    const activeMap = buildActiveBillingSummaryByInvoiceMap(afterCancelList);
    assert.equal(activeMap.size, 0, 'Setelah dibatalkan, invoice tidak lagi terkunci');

    // Buat BS baru BS-202612-002 dengan kedua invoice tadi -> berhasil
    const bs2 = await saveBillingSummary(
      {
        summaryDate: '2026-12-14',
        dueDate: '2026-12-30',
        customerId: 'cust-1',
        customerName: 'PT Maju Bersama',
        title: 'Billing Summary Revisi',
        invoiceIds: activeBs.invoiceIds
      },
      { salesInvoices: updatedInvoices }
    );
    assert.equal(bs2.summaryNumber, 'BS-202612-002');
  });

  it('3. Pelunasan bertahap & pelunasan sekaligus memperbarui status Billing Summary secara otomatis (Dibayar Sebagian -> Lunas)', async () => {
    const list = await fetchBillingSummaries();
    const bs2 = list.find((x) => x.summaryNumber === 'BS-202612-002');
    assert.ok(bs2);

    // Pembayaran sebagian Rp 5.000.000 (melunasi INV-101)
    await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentDate: '2026-12-15',
      partyType: 'customer',
      partyId: 'cust-1',
      partyName: 'PT Maju Bersama',
      paymentMethod: 'Bank Transfer',
      cashAccountCode: '1-1002',
      notes: `Pembayaran tahap 1 ${bs2.summaryNumber}`,
      allocations: [{ invoiceId: bs2.invoiceIds[0], invoiceNumber: 'INV-202612-101', amount: 5000000 }],
      coaList: INITIAL_COA
    });

    const invAfterPartial = await fetchSalesInvoices();
    const partialEnriched = enrichBillingSummary(bs2, invAfterPartial);
    assert.equal(partialEnriched.totalPaid, 5000000);
    assert.equal(partialEnriched.totalRemaining, 3330000);
    assert.equal(partialEnriched.computedStatus, 'Dibayar Sebagian');

    // Pelunasan sisa Rp 3.330.000 atas INV-102
    await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentDate: '2026-12-16',
      partyType: 'customer',
      partyId: 'cust-1',
      partyName: 'PT Maju Bersama',
      paymentMethod: 'Bank Transfer',
      cashAccountCode: '1-1002',
      notes: `Pelunasan akhir ${bs2.summaryNumber}`,
      allocations: [{ invoiceId: bs2.invoiceIds[1], invoiceNumber: 'INV-202612-102', amount: 3330000 }],
      coaList: INITIAL_COA
    });

    const invAfterFull = await fetchSalesInvoices();
    const fullEnriched = enrichBillingSummary(bs2, invAfterFull);
    assert.equal(fullEnriched.totalPaid, 8330000);
    assert.equal(fullEnriched.totalRemaining, 0);
    assert.equal(fullEnriched.computedStatus, 'Lunas');
  });

  it('4. filterCashBankAccounts menampilkan akun Kas (1-1001), Bank (1-1002), & sub-rekening Bank BCA tanpa mencampur Piutang/Hutang Bank', () => {
    const customCoa = [
      ...INITIAL_COA,
      { id: '1-1002-01', code: '1-1002-01', name: 'Bank BCA - 5420192811', category: 'Asset', subCategory: 'Kas & Bank', normalBalance: 'Debit', isActive: true },
      { id: '1-1002-02', code: '1-1002-02', name: 'Bank Mandiri Operasional', category: 'Aset', subCategory: 'Aset Lancar', normalBalance: 'Debit', isActive: true }
    ];
    const cashBanks = filterCashBankAccounts(customCoa);
    const codes = cashBanks.map((c) => c.code);

    assert.ok(codes.includes('1-1001'), '1-1001 Kas wajib muncul');
    assert.ok(codes.includes('1-1002'), '1-1002 Bank wajib muncul');
    assert.ok(codes.includes('1-1002-01'), 'Sub-rekening Bank BCA wajib muncul');
    assert.ok(codes.includes('1-1002-02'), 'Kategori Aset (Indonesia) juga didukung');

    // Tidak boleh tercampur Piutang Usaha, Pajak Dibayar Dimuka, Hutang Bank, atau Beban Admin Bank
    assert.ok(!codes.includes('1-1003'), 'Piutang Usaha tidak boleh muncul di dropdown Kas/Bank');
    assert.ok(!codes.includes('1-1008'), 'Pajak Dibayar Dimuka tidak boleh muncul');
    assert.ok(!codes.includes('2-1501'), 'Hutang Bank tidak boleh muncul');
    assert.ok(!codes.includes('7-1002'), 'Beban Administrasi Bank tidak boleh muncul');
  });
});
