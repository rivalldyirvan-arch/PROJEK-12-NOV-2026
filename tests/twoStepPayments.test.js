import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// In-memory localStorage shim untuk Node test environment
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

import { INITIAL_COA } from '../src/lib/initialData.js';
import {
  saveSalesInvoice,
  fetchSalesInvoices,
  savePurchaseRequest,
  fetchPurchaseRequests,
  deleteSalesInvoice,
  voidSalesInvoice,
  deletePurchaseRequest,
  fetchJournalEntries,
  fetchAuditLogs,
  saveAccountingPeriod,
  createTwoStepPayment,
  voidTwoStepPayment,
  fetchPayments,
  fetchPaymentAllocations
} from '../src/lib/databaseService.js';

const testUser = { id: 'u-1', fullName: 'Admin Finance', role: 'Admin' };

function assertJournalBalanced(journal) {
  const totalDebit = (journal.lines || []).reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCredit = (journal.lines || []).reduce((s, l) => s + (Number(l.credit) || 0), 0);
  assert.equal(totalDebit, totalCredit, `Jurnal ${journal.journalNumber} tidak seimbang: D=${totalDebit} K=${totalCredit}`);
  assert.ok(totalDebit > 0, `Jurnal ${journal.journalNumber} harus memiliki nilai > 0`);
}

describe('Tahap 6 — Two-Step Payment Workflow (8 Skenario Wajib)', () => {
  beforeEach(() => {
    store.clear();
  });

  const makeSalesInvoice = async (id, invoiceNumber, totalAmount) => {
    return saveSalesInvoice(
      {
        id,
        invoiceNumber,
        invoiceDate: '2026-12-08',
        dueDate: '2026-12-22',
        customerId: 'cust-1',
        customerName: 'PT Pelanggan Jaya',
        title: `Penjualan ${invoiceNumber}`,
        subtotal: totalAmount,
        discount: 0,
        ppnRate: 0,
        dpp: totalAmount,
        ppnAmount: 0,
        totalAmount,
        paidAmount: 0,
        remainingAmount: totalAmount,
        salesAccountCode: '4-1001',
        arAccountCode: '1-1003'
      },
      { postNow: true, currentUser: testUser, coaList: INITIAL_COA }
    );
  };

  const makeApprovedPR = async (id, requestNumber, totalPayable) => {
    const pr = {
      id,
      requestNumber,
      requestDate: '2026-12-08',
      requesterName: 'Staff Ops',
      department: 'Operations',
      vendorId: 'vnd-1',
      vendorName: 'PT Vendor Utama',
      title: `Pembelian ${requestNumber}`,
      dpp: totalPayable,
      ppnAmount: 0,
      pphAmount: 0,
      totalPayable,
      grandTotal: totalPayable,
      paidAmount: 0,
      remainingPayable: totalPayable,
      status: 'Disetujui - Belum Dibayar',
      coaDebitAccount: '5-1001',
      coaCreditAccount: '2-1001'
    };
    await savePurchaseRequest(pr);
    return pr;
  };

  it('1. Bayar penuh -> status invoice menjadi Lunas & jurnal seimbang', async () => {
    const inv = await makeSalesInvoice('inv-1', 'INV-202612-101', 5000000);

    const res = await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentNumber: 'PAY-IN-202612-0001',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      cashAccountName: 'Bank BCA',
      paymentMethod: 'bank',
      partnerId: inv.customerId,
      partnerName: inv.customerName,
      allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 5000000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    assertJournalBalanced(res.journal);
    const updatedList = await fetchSalesInvoices();
    const updated = updatedList.find((s) => s.id === inv.id);
    assert.equal(updated.status, 'Lunas');
    assert.equal(updated.paidAmount, 5000000);
    assert.equal(updated.remainingAmount, 0);
  });

  it('2. Bayar sebagian dua kali -> Dibayar Sebagian lalu Lunas', async () => {
    const pr = await makeApprovedPR('pr-2', 'PR-202612-201', 10000000);

    const p1 = await createTwoStepPayment({
      paymentType: 'pengiriman',
      paymentNumber: 'PAY-OUT-202612-0001',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      cashAccountName: 'Bank BCA',
      paymentMethod: 'bank',
      partnerId: pr.vendorId,
      partnerName: pr.vendorName,
      allocations: [{ invoiceId: pr.id, invoiceNumber: pr.requestNumber, amount: 4000000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });
    assertJournalBalanced(p1.journal);

    let prs = await fetchPurchaseRequests();
    let cur = prs.find((x) => x.id === pr.id);
    assert.equal(cur.status, 'Dibayar Sebagian');
    assert.equal(cur.paidAmount, 4000000);
    assert.equal(cur.remainingPayable, 6000000);

    const p2 = await createTwoStepPayment({
      paymentType: 'pengiriman',
      paymentNumber: 'PAY-OUT-202612-0002',
      paymentDate: '2026-12-09',
      cashAccountCode: '1-1001',
      cashAccountName: 'Kas Kecil',
      paymentMethod: 'kas',
      partnerId: pr.vendorId,
      partnerName: pr.vendorName,
      allocations: [{ invoiceId: pr.id, invoiceNumber: pr.requestNumber, amount: 6000000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });
    assertJournalBalanced(p2.journal);

    prs = await fetchPurchaseRequests();
    cur = prs.find((x) => x.id === pr.id);
    assert.equal(cur.status, 'Lunas');
    assert.equal(cur.paidAmount, 10000000);
    assert.equal(cur.remainingPayable, 0);
  });

  it('3. Satu pembayaran untuk dua invoice sekaligus -> kedua invoice Lunas & jurnal seimbang', async () => {
    const invA = await makeSalesInvoice('inv-3a', 'INV-202612-301', 3000000);
    const invB = await makeSalesInvoice('inv-3b', 'INV-202612-302', 2000000);

    const res = await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentNumber: 'PAY-IN-202612-0002',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      cashAccountName: 'Bank BCA',
      paymentMethod: 'bank',
      partnerId: 'cust-1',
      partnerName: 'PT Pelanggan Jaya',
      allocations: [
        { invoiceId: invA.id, invoiceNumber: invA.invoiceNumber, amount: 3000000 },
        { invoiceId: invB.id, invoiceNumber: invB.invoiceNumber, amount: 2000000 }
      ],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    assertJournalBalanced(res.journal);
    assert.equal(res.payment.totalAmount, 5000000);

    const allAlloc = await fetchPaymentAllocations();
    assert.equal(allAlloc.filter((a) => a.paymentId === res.payment.id).length, 2);

    const sinvs = await fetchSalesInvoices();
    assert.equal(sinvs.find((s) => s.id === invA.id).status, 'Lunas');
    assert.equal(sinvs.find((s) => s.id === invB.id).status, 'Lunas');
  });

  it('4. Batalkan (Void) pembayaran -> status invoice kembali & jurnal pembalik seimbang terbentuk', async () => {
    const inv = await makeSalesInvoice('inv-4', 'INV-202612-401', 7500000);
    const created = await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentNumber: 'PAY-IN-202612-0003',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      paymentMethod: 'bank',
      partnerId: inv.customerId,
      partnerName: inv.customerName,
      allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 7500000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    const voidRes = await voidTwoStepPayment(created.payment, 'Salah transfer bank', testUser);
    assert.equal(voidRes.payment.status, 'Void');
    assertJournalBalanced(voidRes.reversalEntry);

    const sinvs = await fetchSalesInvoices();
    const reverted = sinvs.find((s) => s.id === inv.id);
    assert.equal(reverted.status, 'Belum Dibayar');
    assert.equal(reverted.paidAmount, 0);
    assert.equal(reverted.remainingAmount, 7500000);

    const logs = await fetchAuditLogs();
    assert.ok(logs.some((l) => l.action === 'VOID_PAYMENT' && l.entityId === created.payment.id));
  });

  it('5. Hapus/Void invoice yang masih punya pembayaran aktif -> ditolak dengan pesan jelas', async () => {
    const inv = await makeSalesInvoice('inv-5', 'INV-202612-501', 4000000);
    await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentNumber: 'PAY-IN-202612-0004',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      paymentMethod: 'bank',
      partnerId: inv.customerId,
      partnerName: inv.customerName,
      allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 2000000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    await assert.rejects(
      () => voidSalesInvoice(inv, 'Coba void paksa', testUser),
      /Invoice ini memiliki pembayaran PAY-IN-202612-0004\. Batalkan pembayaran terlebih dahulu\./
    );
    await assert.rejects(
      () => deleteSalesInvoice(inv.id, testUser),
      /Invoice ini memiliki pembayaran PAY-IN-202612-0004\. Batalkan pembayaran terlebih dahulu\./
    );

    const pr = await makeApprovedPR('pr-5', 'PR-202612-501', 3000000);
    await createTwoStepPayment({
      paymentType: 'pengiriman',
      paymentNumber: 'PAY-OUT-202612-0005',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      paymentMethod: 'bank',
      partnerId: pr.vendorId,
      partnerName: pr.vendorName,
      allocations: [{ invoiceId: pr.id, invoiceNumber: pr.requestNumber, amount: 1500000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    await assert.rejects(
      () => deletePurchaseRequest(pr.id, { pr, currentUser: testUser }),
      /Invoice ini memiliki pembayaran PAY-OUT-202612-0005\. Batalkan pembayaran terlebih dahulu\./
    );
  });

  it('6. Bayar melebihi sisa tagihan & nomor pembayaran duplikat -> ditolak', async () => {
    const inv = await makeSalesInvoice('inv-6', 'INV-202612-601', 2500000);

    await assert.rejects(
      () =>
        createTwoStepPayment({
          paymentType: 'penerimaan',
          paymentNumber: 'PAY-IN-202612-0006',
          paymentDate: '2026-12-08',
          cashAccountCode: '1-1002',
          paymentMethod: 'bank',
          partnerId: inv.customerId,
          partnerName: inv.customerName,
          allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 3000000 }],
          currentUser: testUser,
          coaList: INITIAL_COA
        }),
      /melebihi sisa tagihan/i
    );

    await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentNumber: 'PAY-IN-202612-DUP',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      paymentMethod: 'bank',
      partnerId: inv.customerId,
      partnerName: inv.customerName,
      allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 1000000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    await assert.rejects(
      () =>
        createTwoStepPayment({
          paymentType: 'penerimaan',
          paymentNumber: 'PAY-IN-202612-DUP',
          paymentDate: '2026-12-08',
          cashAccountCode: '1-1002',
          paymentMethod: 'bank',
          partnerId: inv.customerId,
          partnerName: inv.customerName,
          allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 1000000 }],
          currentUser: testUser,
          coaList: INITIAL_COA
        }),
      /sudah digunakan/i
    );
  });

  it('7. Periode akuntansi Locked/Closed -> buat dan batal pembayaran ditolak', async () => {
    const inv = await makeSalesInvoice('inv-7', 'INV-202612-701', 5000000);
    const created = await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentNumber: 'PAY-IN-202612-0007',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      paymentMethod: 'bank',
      partnerId: inv.customerId,
      partnerName: inv.customerName,
      allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 2500000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    await saveAccountingPeriod({
      id: 'per-2026-12',
      periodCode: '2026-12',
      periodName: 'Desember 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'Locked'
    });

    await assert.rejects(
      () =>
        createTwoStepPayment({
          paymentType: 'penerimaan',
          paymentNumber: 'PAY-IN-202612-0008',
          paymentDate: '2026-12-09',
          cashAccountCode: '1-1002',
          paymentMethod: 'bank',
          partnerId: inv.customerId,
          partnerName: inv.customerName,
          allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 2500000 }],
          currentUser: testUser,
          coaList: INITIAL_COA
        }),
      /Periode akuntansi 2026-12 sudah berstatus Locked/
    );

    await assert.rejects(
      () => voidTwoStepPayment(created.payment, 'Coba void di periode terkunci', testUser),
      /Periode akuntansi 2026-12 sudah berstatus Locked/
    );
  });

  it('8. Semua jurnal otomatis (Pengiriman, Penerimaan, dan Pembalik) memiliki Total Debit === Total Credit', async () => {
    const inv = await makeSalesInvoice('inv-8', 'INV-202612-801', 6000000);
    const pr = await makeApprovedPR('pr-8', 'PR-202612-801', 4500000);

    const pIn = await createTwoStepPayment({
      paymentType: 'penerimaan',
      paymentNumber: 'PAY-IN-202612-0009',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      paymentMethod: 'bank',
      partnerId: inv.customerId,
      partnerName: inv.customerName,
      allocations: [{ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: 6000000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });
    await createTwoStepPayment({
      paymentType: 'pengiriman',
      paymentNumber: 'PAY-OUT-202612-0009',
      paymentDate: '2026-12-08',
      cashAccountCode: '1-1002',
      paymentMethod: 'bank',
      partnerId: pr.vendorId,
      partnerName: pr.vendorName,
      allocations: [{ invoiceId: pr.id, invoiceNumber: pr.requestNumber, amount: 4500000 }],
      currentUser: testUser,
      coaList: INITIAL_COA
    });
    await voidTwoStepPayment(pIn.payment, 'Audit test balance', testUser);

    const allJournals = await fetchJournalEntries();
    assert.ok(allJournals.length >= 4);
    allJournals.forEach(assertJournalBalanced);
  });
});
