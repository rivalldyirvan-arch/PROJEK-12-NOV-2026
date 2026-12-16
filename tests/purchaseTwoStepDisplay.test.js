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
import { resolveInvoicePaymentRecords } from '../src/lib/paymentService.js';
import {
  savePurchaseRequest,
  fetchPurchaseRequests,
  createTwoStepPayment,
  voidTwoStepPayment,
  fetchPayments,
  fetchPaymentAllocations,
  fetchJournalEntries
} from '../src/lib/databaseService.js';

describe('SOP 2 Langkah Pengajuan Pembelian — Riwayat Tanggal Bayar, No. Transaksi, Bank/Kas, & Nominal', () => {
  it('1. Mencatat Pengiriman Bayaran (Bank BCA & Kas) pada Pengajuan Pembelian & menampilkan detail pembayaran lengkap, serta bersih saat di-Void', async () => {
    globalThis.localStorage.clear();

    const customCoa = [
      ...INITIAL_COA,
      { id: '1-1002-01', code: '1-1002-01', name: 'Bank BCA Operasional', category: 'Asset', subCategory: 'Kas & Bank', normalBalance: 'Debit', isActive: true }
    ];

    const pr = await savePurchaseRequest({
      id: 'pr-sop-01',
      requestNumber: 'PR-202612-777',
      requestDate: '2026-12-10',
      requesterName: 'Irvan Kholik',
      department: 'Finance & Accounting',
      vendorId: 'vnd-1',
      vendorName: 'PT Maskapai Nusantara',
      title: 'Pembelian Tiket Group',
      subtotal: 10000000,
      discount: 0,
      dpp: 10000000,
      ppnRate: 0,
      ppnAmount: 0,
      pphType: 'Non-PPh',
      pphRate: 0,
      pphAmount: 0,
      totalPayable: 10000000,
      grandTotal: 10000000,
      status: 'Disetujui - Belum Dibayar',
      coaDebitAccount: '5-1001',
      coaCreditAccount: '2-1001',
      items: [{ id: 'it-1', description: 'Tiket Group', qty: 10, unit: 'Pax', unitPrice: 1000000, subtotal: 10000000 }]
    });

    // Tahap 1 Pembayaran Sebagian Rp 6.000.000 via Bank BCA (1-1002-01)
    const pay1 = await createTwoStepPayment({
      paymentType: 'pengiriman',
      paymentNumber: 'PAY-OUT-BCA-202612-0001',
      paymentDate: '2026-12-15',
      cashAccountCode: '1-1002-01',
      cashAccountName: 'Bank BCA Operasional',
      paymentMethod: 'bank',
      partnerId: 'vnd-1',
      partnerName: 'PT Maskapai Nusantara',
      notes: 'DP Pembelian Tiket',
      allocations: [{ invoiceId: pr.id, invoiceNumber: pr.requestNumber, amount: 6000000 }],
      coaList: customCoa
    });

    // Tahap 2 Pelunasan Rp 4.000.000 via Kas (1-1001)
    await createTwoStepPayment({
      paymentType: 'pengiriman',
      paymentNumber: 'PAY-OUT-KAS-202612-0002',
      paymentDate: '2026-12-16',
      cashAccountCode: '1-1001',
      cashAccountName: 'Kas',
      paymentMethod: 'kas',
      partnerId: 'vnd-1',
      partnerName: 'PT Maskapai Nusantara',
      notes: 'Pelunasan Sisa Tiket',
      allocations: [{ invoiceId: pr.id, invoiceNumber: pr.requestNumber, amount: 4000000 }],
      coaList: customCoa
    });

    const prsAfter = await fetchPurchaseRequests();
    const updatedPr = prsAfter.find((x) => x.id === pr.id);
    assert.equal(updatedPr.status, 'Lunas');

    const payments = await fetchPayments();
    const allocations = await fetchPaymentAllocations();
    const journals = await fetchJournalEntries();

    const records = resolveInvoicePaymentRecords({
      invoice: updatedPr,
      invoiceType: 'purchase',
      payments,
      allocations,
      journalEntries: journals,
      coaList: customCoa,
      includeVoid: false
    });

    assert.equal(records.length, 2);

    const recKas = records.find((r) => r.paymentNumber === 'PAY-OUT-KAS-202612-0002');
    assert.equal(recKas.paymentDate, '2026-12-16');
    assert.equal(recKas.methodLabel, 'Kas / Tunai');
    assert.equal(recKas.accountLabel, '1-1001 - Kas');
    assert.equal(recKas.allocatedAmount, 4000000);
    assert.equal(recKas.isTwoStep, true);

    const recBca = records.find((r) => r.paymentNumber === 'PAY-OUT-BCA-202612-0001');
    assert.equal(recBca.paymentDate, '2026-12-15');
    assert.equal(recBca.methodLabel, 'Transfer Bank');
    assert.equal(recBca.accountLabel, '1-1002-01 - Bank BCA Operasional');
    assert.equal(recBca.allocatedAmount, 6000000);

    // Void pembayaran pertama -> sisa aktif tinggal 1 pembayaran (Rp 4.000.000) & status PR kembali Dibayar Sebagian
    await voidTwoStepPayment(pay1.payment, 'Salah pilih rekening bank');
    const prsAfterVoid = await fetchPurchaseRequests();
    const prAfterVoid = prsAfterVoid.find((x) => x.id === pr.id);
    assert.equal(prAfterVoid.status, 'Dibayar Sebagian');

    const activeRecordsAfterVoid = resolveInvoicePaymentRecords({
      invoice: prAfterVoid,
      invoiceType: 'purchase',
      payments: await fetchPayments(),
      allocations: await fetchPaymentAllocations(),
      journalEntries: await fetchJournalEntries(),
      coaList: customCoa,
      includeVoid: false
    });
    assert.equal(activeRecordsAfterVoid.length, 1);
    assert.equal(activeRecordsAfterVoid[0].paymentNumber, 'PAY-OUT-KAS-202612-0002');
  });
});
