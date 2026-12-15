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
import {
  canEditManualJournal,
  calculateBalancesFromJournals,
  buildTrialBalance
} from '../src/lib/accountingService.js';
import {
  saveJournalEntry,
  fetchJournalEntries,
  reverseJournalEntry,
  saveAccountingPeriod,
  fetchAccountingPeriods,
  fetchAuditLogs
} from '../src/lib/databaseService.js';

describe('Edit Langsung Jurnal Manual di Jurnal Umum (beserta Pengaman & Audit Trail)', () => {
  it('1. Jurnal Manual Posted dapat diedit, otomatis meng-update Buku Besar/Neraca Saldo tanpa duplikasi, & mencatat Audit Trail before/after', async () => {
    globalThis.localStorage.clear();

    // 1. Buat jurnal manual langsung di Jurnal Umum (Setoran Modal Awal Rp 50.000.000)
    const created = await saveJournalEntry(
      {
        entryNumber: 'JU-202612-0001',
        entryDate: '2026-12-01',
        journalType: 'Jurnal Umum',
        sourceModule: 'Manual',
        referenceNo: 'REF-MODAL-01',
        description: 'Setoran modal awal tunai ke Bank',
        status: 'Posted',
        lines: [
          { accountCode: '1-1002', accountName: 'Bank', debit: 50000000, credit: 0 },
          { accountCode: '3-1001', accountName: 'Modal Pemilik', debit: 0, credit: 50000000 }
        ]
      },
      { validate: true, currentUser: { id: 'u1', fullName: 'Admin Accounting' } }
    );

    let allJournals = await fetchJournalEntries();
    let periods = await fetchAccountingPeriods();
    const check1 = canEditManualJournal({ entry: created, allJournals, periods });
    assert.equal(check1.ok, true);
    assert.equal(check1.isPostedEdit, true);

    // 2. Edit jurnal manual tersebut menjadi Rp 75.000.000 (pecah Kas Rp 15jt + Bank Rp 60jt)
    const updated = await saveJournalEntry(
      {
        ...created,
        description: 'Setoran modal awal (Revisi: Kas Rp 15jt + Bank Rp 60jt)',
        status: 'Posted',
        lines: [
          { accountCode: '1-1001', accountName: 'Kas', debit: 15000000, credit: 0 },
          { accountCode: '1-1002', accountName: 'Bank', debit: 60000000, credit: 0 },
          { accountCode: '3-1001', accountName: 'Modal Pemilik', debit: 0, credit: 75000000 }
        ]
      },
      { validate: true, manualEdit: true, currentUser: { id: 'u1', fullName: 'Admin Accounting' } }
    );

    allJournals = await fetchJournalEntries();
    assert.equal(allJournals.length, 1, 'Tidak boleh terbentuk jurnal ganda saat edit');
    assert.equal(updated.id, created.id);
    assert.equal(updated.totalDebit, 75000000);
    assert.equal(updated.totalCredit, 75000000);

    // 3. Verifikasi saldo COA & Neraca Saldo otomatis berubah ke angka baru dan tetap seimbang
    const balMap = calculateBalancesFromJournals(INITIAL_COA, allJournals);
    assert.equal(balMap['1-1001'].netBalance, 15000000);
    assert.equal(balMap['1-1002'].netBalance, 60000000);
    assert.equal(balMap['3-1001'].netBalance, 75000000);

    const tb = buildTrialBalance({ coaList: INITIAL_COA, journalEntries: allJournals });
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.totals.endDebit, 75000000);
    assert.equal(tb.totals.endCredit, 75000000);

    // 4. Verifikasi Audit Trail menyimpan beforeData (50jt) dan afterData (75jt)
    const logs = await fetchAuditLogs();
    const editLog = logs.find((l) => l.action === 'UPDATE_MANUAL_JOURNAL');
    assert.ok(editLog, 'Audit log UPDATE_MANUAL_JOURNAL wajib tercatat');
    assert.equal(editLog.beforeData.totalDebit, 50000000);
    assert.equal(editLog.afterData.totalDebit, 75000000);
  });

  it('2. Menolak edit langsung untuk jurnal otomatis modul lain, jurnal yang sudah di-reversal, & periode terkunci', async () => {
    // a. Jurnal otomatis dari Penjualan -> tidak boleh diedit langsung di Jurnal Umum
    const autoSalesJournal = await saveJournalEntry({
      entryNumber: 'JP-202612-0001',
      entryDate: '2026-12-05',
      journalType: 'Jurnal Penjualan',
      sourceModule: 'Penjualan',
      referenceId: 'sinv-123',
      referenceNo: 'INV-123',
      description: 'Penjualan Paket Tour',
      status: 'Posted',
      lines: [
        { accountCode: '1-1003', accountName: 'Piutang Usaha', debit: 10000000, credit: 0 },
        { accountCode: '4-1005', accountName: 'Pendapatan Paket Tour', debit: 0, credit: 10000000 }
      ]
    });

    let allJournals = await fetchJournalEntries();
    let periods = await fetchAccountingPeriods();
    const checkAuto = canEditManualJournal({ entry: autoSalesJournal, allJournals, periods });
    assert.equal(checkAuto.ok, false);

    await assert.rejects(
      () =>
        saveJournalEntry(
          { ...autoSalesJournal, description: 'Coba ubah paksa' },
          { validate: true, manualEdit: true }
        ),
      /Jurnal otomatis dari modul/i
    );

    // b. Jurnal manual yang sudah di-reversal -> tidak boleh diedit lagi
    const manualEntry = allJournals.find((j) => j.entryNumber === 'JU-202612-0001');
    await reverseJournalEntry(manualEntry, 'Koreksi penuh');
    allJournals = await fetchJournalEntries();
    const refreshedManual = allJournals.find((j) => j.id === manualEntry.id);
    const checkReversed = canEditManualJournal({ entry: refreshedManual, allJournals, periods });
    assert.equal(checkReversed.ok, false);

    // c. Jurnal manual pada periode Locked -> ditolak
    const novJournal = await saveJournalEntry({
      entryNumber: 'JU-202611-0001',
      entryDate: '2026-11-15',
      journalType: 'Jurnal Umum',
      sourceModule: 'Manual',
      description: 'Jurnal November',
      status: 'Posted',
      lines: [
        { accountCode: '6-1006', accountName: 'Beban ATK', debit: 500000, credit: 0 },
        { accountCode: '1-1001', accountName: 'Kas', debit: 0, credit: 500000 }
      ]
    });

    await saveAccountingPeriod({
      id: 'per-2026-11',
      periodCode: '2026-11',
      periodName: 'November 2026',
      status: 'Locked'
    });

    periods = await fetchAccountingPeriods();
    allJournals = await fetchJournalEntries();
    const checkLocked = canEditManualJournal({ entry: novJournal, allJournals, periods });
    assert.equal(checkLocked.ok, false);

    await assert.rejects(
      () =>
        saveJournalEntry(
          { ...novJournal, entryDate: '2026-12-15', description: 'Pindah tanggal dari periode terkunci' },
          { validate: true, manualEdit: true }
        ),
      /Periode asal jurnal/i
    );
  });
});
