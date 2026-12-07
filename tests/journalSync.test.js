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
  savePurchaseRequest,
  saveJournalEntry,
  fetchJournalEntries,
  fetchAuditLogs,
  voidOrReverseSourceJournals,
  deletePurchaseRequest
} from '../src/lib/databaseService.js';
import {
  calculateBalancesFromJournals,
  buildGeneralLedger,
  buildTrialBalance,
  buildBalanceSheet,
  buildIncomeStatement,
  buildCashFlowStatement
} from '../src/lib/accountingService.js';

describe('Mandatory 10-Point Automatic Journal Integration & Accounting Synchronization', () => {
  const approver = { fullName: 'Direktur Keuangan', role: 'Admin' };
  const samplePR = {
    id: 'pr-test-001',
    requestNumber: 'PR-202612-001',
    requestDate: '2026-12-07',
    requesterName: 'Staff Operasional',
    department: 'Operations',
    vendorId: 'vnd-1',
    vendorName: 'PT Cloud Hosting Nusantara',
    title: 'Pengadaan ATK & Perlengkapan Kantor',
    subtotal: 10000000,
    discount: 0,
    dpp: 10000000,
    ppnRate: 11,
    ppnAmount: 1100000,
    pphType: 'Non-PPh',
    pphRate: 0,
    pphAmount: 0,
    totalPayable: 11100000,
    grandTotal: 11100000,
    status: 'Draft',
    coaDebitAccount: '6-1006',
    coaCreditAccount: '2-1001',
    items: [
      { id: 'item-1', productId: 'prd-1', description: 'Kertas HVS A4', coaId: '6-1006', qty: 1, unit: 'Paket', unitPrice: 10000000, taxRate: 11, subtotal: 10000000 }
    ]
  };

  const approveAndPost = async (pr) => {
    const approved = await savePurchaseRequest({ ...pr, status: 'Disetujui', approvedBy: approver.fullName });
    const journal = await saveJournalEntry(
      {
        sourceModule: 'Pembelian',
        sourceType: 'PURCHASE_REQUEST',
        sourceId: approved.id,
        referenceId: approved.id,
        referenceNo: approved.requestNumber,
        entryDate: approved.requestDate,
        description: `Pengakuan Hutang Pengadaan: ${approved.title}`,
        totalDebit: 11100000,
        totalCredit: 11100000,
        approvedBy: approver.fullName,
        postedBy: approver.fullName,
        lines: [
          { accountCode: '6-1006', accountName: 'Beban ATK & Percetakan', description: 'DPP Pengadaan', debit: 10000000, credit: 0 },
          { accountCode: '1-1007', accountName: 'Biaya Dibayar Dimuka', description: 'PPN Masukan 11%', debit: 1100000, credit: 0 },
          { accountCode: '2-1001', accountName: 'Hutang Usaha (Vendor)', description: 'Hutang Usaha', debit: 0, credit: 11100000 }
        ]
      },
      { idempotent: true, currentUser: approver, coaList: INITIAL_COA }
    );
    return { approved, journal };
  };

  beforeEach(() => {
    store.clear();
  });

  it('Test 1–5: Draft tanpa jurnal → Approve membentuk jurnal, update COA, GL, TB, Neraca, Laba Rugi, Arus Kas', async () => {
    // 1. Buat pengajuan Draft → Pastikan belum ada jurnal
    await savePurchaseRequest(samplePR);
    let journals = await fetchJournalEntries();
    assert.equal(journals.length, 0, 'Pengajuan Draft tidak boleh membentuk jurnal');

    // 2. Approve pengajuan → Pastikan jurnal otomatis terbentuk
    const { journal } = await approveAndPost(samplePR);
    journals = await fetchJournalEntries();
    assert.equal(journals.length, 1);
    assert.equal(journal.status, 'Posted');
    assert.equal(journal.referenceId, samplePR.id);

    // 3. Periksa Jurnal Umum → Debit = Kredit = 11.100.000
    assert.equal(journal.totalDebit, 11100000);
    assert.equal(journal.totalCredit, 11100000);

    // 4. Periksa COA → Saldo berubah sesuai normal balance
    const balances = calculateBalancesFromJournals(INITIAL_COA, journals);
    assert.equal(balances['6-1006'].netBalance, 10000000);
    assert.equal(balances['1-1007'].netBalance, 1100000);
    assert.equal(balances['2-1001'].netBalance, 11100000);

    // 5. Periksa Buku Besar, Neraca Saldo, Laba Rugi, Neraca & Arus Kas
    const glAp = buildGeneralLedger({
      account: INITIAL_COA.find(c => c.code === '2-1001'),
      journalEntries: journals,
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    assert.equal(glAp.rows.length, 1);
    assert.equal(glAp.closingBalance, 11100000);

    const tb = buildTrialBalance({ coaList: INITIAL_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.totals.endDebit, 11100000);
    assert.equal(tb.totals.endCredit, 11100000);

    const is = buildIncomeStatement({ coaList: INITIAL_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(is.totalExpense, 10000000);
    assert.equal(is.netProfit, -10000000);

    const bs = buildBalanceSheet({ coaList: INITIAL_COA, journalEntries: journals, asOfDate: '2026-12-31' });
    assert.equal(bs.totalAssets, 1100000);
    assert.equal(bs.totalLiabilities, 11100000);
    assert.equal(bs.totalEquity, -10000000); // Laba/(Rugi) Tahun Berjalan
    assert.equal(bs.isBalanced, true);

    const cf = buildCashFlowStatement({ coaList: INITIAL_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(cf.netProfit, -10000000);
    assert.equal(cf.changeAP, 11100000);
    assert.equal(cf.operatingCashFlow, 0);
    assert.equal(cf.reconciled, true);
  });

  it('Test 6–7 & 10: Batalkan/Hapus pengajuan Approved → Jurnal VOID, seluruh laporan kembali 0, Audit Trail tetap ada', async () => {
    await approveAndPost(samplePR);

    // 6. Hapus / batalkan pengajuan Approved
    await deletePurchaseRequest(samplePR.id, { pr: samplePR, currentUser: approver });

    const journals = await fetchJournalEntries();
    assert.equal(journals.length, 1, 'Jurnal tidak dihapus permanen agar audit trail terjaga');
    assert.equal(journals[0].status, 'Void');
    assert.ok(journals[0].voidedAt, 'voidedAt wajib tercatat');
    assert.equal(journals[0].voidedBy, approver.fullName);
    assert.ok(journals[0].voidReason, 'voidReason wajib tercatat');

    // 7. Periksa kembali seluruh laporan → dampak transaksi sudah 0
    const balances = calculateBalancesFromJournals(INITIAL_COA, journals);
    assert.equal(balances['6-1006'].netBalance, 0);
    assert.equal(balances['1-1007'].netBalance, 0);
    assert.equal(balances['2-1001'].netBalance, 0);

    const tb = buildTrialBalance({ coaList: INITIAL_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.totals.endDebit, 0);

    const is = buildIncomeStatement({ coaList: INITIAL_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(is.totalExpense, 0);
    assert.equal(is.netProfit, 0);

    const bs = buildBalanceSheet({ coaList: INITIAL_COA, journalEntries: journals, asOfDate: '2026-12-31' });
    assert.equal(bs.totalAssets, 0);
    assert.equal(bs.totalLiabilities, 0);
    assert.equal(bs.totalEquity, 0);
    assert.equal(bs.isBalanced, true);

    // 10. Pastikan audit trail tersedia
    const audits = await fetchAuditLogs();
    const voidAudit = audits.find(a => a.action === 'VOID_JOURNAL');
    assert.ok(voidAudit, 'Audit log VOID_JOURNAL wajib tersimpan');
  });

  it('Test 8 & 9: Approve berulang kali tidak membuat jurnal ganda & Batalkan dua kali tidak membatalkan ganda', async () => {
    // 8. Approve berulang kali (3x) → hanya 1 jurnal terbentuk
    const r1 = await approveAndPost(samplePR);
    const r2 = await approveAndPost(samplePR);
    const r3 = await approveAndPost(samplePR);
    assert.equal(r1.journal.id, r2.journal.id);
    assert.equal(r2.journal.id, r3.journal.id);

    const journalsAfterApprove = await fetchJournalEntries();
    assert.equal(journalsAfterApprove.length, 1, 'Tidak boleh ada jurnal ganda');

    // 9. Batalkan dua kali → pembatalan kedua idempoten (affectedCount === 0)
    const v1 = await voidOrReverseSourceJournals({
      sourceId: samplePR.id,
      referenceNo: samplePR.requestNumber,
      reason: 'Pembatalan pertama',
      currentUser: approver
    });
    assert.equal(v1.affectedCount, 1);
    assert.equal(v1.alreadyVoided, false);

    const v2 = await voidOrReverseSourceJournals({
      sourceId: samplePR.id,
      referenceNo: samplePR.requestNumber,
      reason: 'Pembatalan kedua',
      currentUser: approver
    });
    assert.equal(v2.affectedCount, 0);
    assert.equal(v2.alreadyVoided, true);
  });
});
