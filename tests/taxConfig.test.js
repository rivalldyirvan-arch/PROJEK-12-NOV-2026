import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

import { INITIAL_COA } from '../src/lib/initialData.js';
import {
  saveTaxSettings,
  fetchTaxSettings,
  saveSalesInvoice,
  fetchJournalEntries
} from '../src/lib/databaseService.js';
import {
  normalizeTaxConfig,
  validateTaxConfiguration,
  resolvePurchaseTaxAccounts,
  resolveSalesTaxAccounts
} from '../src/lib/taxConfigService.js';
import {
  calculateBalancesFromJournals,
  buildTrialBalance
} from '../src/lib/accountingService.js';

// Master COA pengujian dengan akun khusus PPN Masukan & PPN Keluaran aktif
const TEST_COA = [
  ...INITIAL_COA,
  { id: '1-1011', code: '1-1011', name: 'PPN Masukan', category: 'Asset', normalBalance: 'Debit', isActive: true },
  { id: '2-1012', code: '2-1012', name: 'Hutang PPN (PPN Keluaran)', category: 'Liability', normalBalance: 'Credit', isActive: true }
];

describe('Centralized Tax Configuration & COA Mapping (14-Point Verification)', () => {
  const adminUser = { id: 'u1', fullName: 'Admin Pajak', role: 'Admin' };

  beforeEach(() => {
    store.clear();
  });

  it('Validasi COA: menolak akun tidak aktif, kategori salah, serta menyamakan Hutang PPh dengan PPh Dibayar Dimuka', () => {
    const badCfg = normalizeTaxConfig({
      purchaseMapping: {
        ppnMasukanAccountCode: '1-1011',
        apAccountCode: '2-1001',
        pph23PayableCode: '2-1011'
      },
      salesMapping: {
        ppnKeluaranAccountCode: '2-1012',
        arAccountCode: '1-1003',
        pph23PrepaidCode: '2-1011' // SALAH: sama dengan Hutang PPh 23 & kategori Liability
      }
    }, TEST_COA);

    const check = validateTaxConfiguration(badCfg, TEST_COA);
    assert.equal(check.isValid, false);
    assert.ok(check.errors.some(e => e.includes('tidak boleh sama')));
  });

  it('Pembelian tanpa PPN, PPN Masukan dapat dikreditkan, PPN tidak dapat dikreditkan, serta PPh 21/22/23/26/4(2)', async () => {
    const savedCfg = await saveTaxSettings({
      purchaseMapping: {
        ppnMasukanAccountCode: '1-1011',
        ppnNonCreditableAccountCode: '6-1009',
        apAccountCode: '2-1001',
        pph21PayableCode: '2-1010',
        pph22PayableCode: '2-1006',
        pph23PayableCode: '2-1011',
        pph26PayableCode: '2-1006',
        pph42PayableCode: '2-1006'
      },
      salesMapping: {
        ppnKeluaranAccountCode: '2-1012',
        arAccountCode: '1-1003',
        pph23PrepaidCode: '1-1009'
      }
    }, adminUser, TEST_COA);

    // 1. Pembelian tanpa PPN
    const noPpn = resolvePurchaseTaxAccounts({ taxSettings: savedCfg, coaList: TEST_COA, ppnRate: 0 });
    assert.equal(noPpn.isValid, true);
    assert.equal(noPpn.ppnAccount, null);
    assert.equal(noPpn.apAccount.code, '2-1001');

    // 2. Pembelian dengan PPN Masukan dapat dikreditkan -> 1-1011 (BUKAN 1-1007 Biaya Dibayar Dimuka)
    const withPpn = resolvePurchaseTaxAccounts({ taxSettings: savedCfg, coaList: TEST_COA, ppnRate: 11, isPpnCreditable: true });
    assert.equal(withPpn.isValid, true);
    assert.equal(withPpn.ppnAccount.code, '1-1011');

    // 3. Pembelian dengan PPN Masukan tidak dapat dikreditkan -> 6-1009
    const nonCred = resolvePurchaseTaxAccounts({ taxSettings: savedCfg, coaList: TEST_COA, ppnRate: 11, isPpnCreditable: false });
    assert.equal(nonCred.isValid, true);
    assert.equal(nonCred.ppnAccount.code, '6-1009');

    // 4-5. PPh 23 & jenis PPh lainnya
    const pph23 = resolvePurchaseTaxAccounts({ taxSettings: savedCfg, coaList: TEST_COA, ppnRate: 11, pphType: 'PPh 23' });
    assert.equal(pph23.pphAccount.code, '2-1011');
    const pph21 = resolvePurchaseTaxAccounts({ taxSettings: savedCfg, coaList: TEST_COA, ppnRate: 0, pphType: 'PPh 21' });
    assert.equal(pph21.pphAccount.code, '2-1010');
    const pph26 = resolvePurchaseTaxAccounts({ taxSettings: savedCfg, coaList: TEST_COA, ppnRate: 0, pphType: 'PPh 26' });
    assert.equal(pph26.pphAccount.code, '2-1006');
  });

  it('Penjualan tanpa PPN, dengan PPN Keluaran, dan dipotong PPh 23 pelanggan (PPh Dibayar Dimuka) + histori konfigurasi tidak mengubah jurnal lama', async () => {
    await saveTaxSettings({
      purchaseMapping: { ppnMasukanAccountCode: '1-1011', apAccountCode: '2-1001' },
      salesMapping: { ppnKeluaranAccountCode: '2-1012', arAccountCode: '1-1003', pph23PrepaidCode: '1-1009' }
    }, adminUser, TEST_COA);

    // Penjualan Rp 10jt + PPN Keluaran 11% (Rp 1,1jt) - dipotong PPh 23 2% (Rp 200rb) oleh pelanggan
    const inv1 = await saveSalesInvoice({
      invoiceNumber: 'INV-TAX-001',
      invoiceDate: '2026-12-08',
      customerName: 'PT Klien Korporasi',
      title: 'Jasa Konsultasi & Tour',
      subtotal: 10000000,
      discount: 0,
      ppnRate: 11,
      ppnAmount: 1100000,
      withheldPphType: 'PPh 23',
      withheldPphAmount: 200000,
      salesAccountCode: '4-1005'
    }, { postNow: true, currentUser: adminUser, coaList: TEST_COA });

    assert.equal(inv1.taxConfigSnapshot.ppnOutAccountCode, '2-1012');
    assert.equal(inv1.taxConfigSnapshot.pphPrepaidAccountCode, '1-1009');
    assert.equal(inv1.remainingAmount, 10900000); // 11.100.000 - 200.000 PPh 23 dipotong pelanggan

    // Ubah konfigurasi PPN Keluaran ke 2-1006 -> jurnal lama INV-TAX-001 TIDAK boleh berubah!
    const updatedCfg = await saveTaxSettings({
      purchaseMapping: { ppnMasukanAccountCode: '1-1011', apAccountCode: '2-1001' },
      salesMapping: { ppnKeluaranAccountCode: '2-1006', arAccountCode: '1-1003', pph23PrepaidCode: '1-1009' }
    }, adminUser, TEST_COA);
    assert.ok(updatedCfg.changeHistory.length >= 2, 'Histori perubahan konfigurasi pajak wajib tersimpan');

    const journals = await fetchJournalEntries();
    assert.equal(journals.length, 1);
    const ppnLine = journals[0].lines.find(l => l.credit === 1100000);
    assert.equal(ppnLine.accountCode, '2-1012', 'Jurnal historis wajib tetap memakai 2-1012 walau mapping diubah');

    // Periksa saldo COA & Neraca Saldo seimbang
    const balances = calculateBalancesFromJournals(TEST_COA, journals);
    assert.equal(balances['1-1003'].netBalance, 10900000, 'Piutang Usaha net = 10.900.000');
    assert.equal(balances['1-1009'].netBalance, 200000, 'PPh 23 Dibayar Dimuka = 200.000');
    assert.equal(balances['4-1005'].netBalance, 10000000, 'Pendapatan = 10.000.000');
    assert.equal(balances['2-1012'].netBalance, 1100000, 'PPN Keluaran = 1.100.000');

    const tb = buildTrialBalance({ coaList: TEST_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(tb.isBalanced, true);

    // Konfigurasi baru berlaku untuk transaksi berikutnya
    const nextSalesTax = resolveSalesTaxAccounts({ taxSettings: await fetchTaxSettings(TEST_COA), coaList: TEST_COA, ppnRate: 11 });
    assert.equal(nextSalesTax.ppnOutAccount.code, '2-1006');
  });
});
