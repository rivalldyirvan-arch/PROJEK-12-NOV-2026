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
import { calculateBalancesFromJournals } from '../src/lib/accountingService.js';
import {
  calculateEmployeeBpjs,
  calculateTerPph21,
  calculateDecemberReconciliationPph21,
  calculateEmployeePayrollSlip,
  calculateEmployeeTenure,
  isEmployeeEligibleForPayrollPeriod,
  buildPayrollJournalLines,
  buildSeparatedPayrollJournals
} from '../src/lib/payrollService.js';
import {
  saveEmployee,
  createAndDisburseEmployeeLoan,
  fetchEmployeeLoans,
  postPayrollRun,
  voidPayrollRun,
  fetchPurchaseRequests,
  fetchJournalEntries
} from '../src/lib/databaseService.js';

const testUser = { id: 'u-1', fullName: 'Admin HR & Finance', role: 'Admin' };

function assertJournalBalanced(journal) {
  const d = (journal.lines || []).reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const c = (journal.lines || []).reduce((s, l) => s + (Number(l.credit) || 0), 0);
  assert.equal(d, c, `Jurnal ${journal.entryNumber} tidak seimbang: D=${d} C=${c}`);
  assert.ok(d > 0);
}

describe('Modul Karyawan, BPJS, PPh 21 (TER & Ps 17), Pinjaman & Integrasi Pembukuan', () => {
  beforeEach(() => {
    store.clear();
  });

  it('1. BPJS Kesehatan & Ketenagakerjaan mematuhi batas atas upah terbaru & toggle kepesertaan', () => {
    const bpjs = calculateEmployeeBpjs({
      baseSalary: 15000000,
      fixedAllowances: 0,
      ikutBpjsKes: true,
      ikutBpjsTk: true,
      ikutJp: true
    });

    // Batas upah BPJS Kes = 12.000.000 -> 4% = 480.000, 1% = 120.000
    assert.equal(bpjs.bpjsKesCompany, 480000);
    assert.equal(bpjs.bpjsKesEmp, 120000);
    // JHT tanpa batas atas -> 3.7% x 15jt = 555.000, 2% x 15jt = 300.000
    assert.equal(bpjs.bpjsJhtCompany, 555000);
    assert.equal(bpjs.bpjsJhtEmp, 300000);
    // Batas upah JP = 10.547.400 -> 2% = 210.948, 1% = 105.474
    assert.equal(bpjs.bpjsJpCompany, 210948);
    assert.equal(bpjs.bpjsJpEmp, 105474);
  });

  it('2. PPh 21 TER (PP 58/2023) Kategori A, B, C & metode Gross-Up akurat', () => {
    const terA = calculateTerPph21(10000000, 'TK/0');
    assert.equal(terA.category, 'A');
    assert.equal(terA.rate, 2);
    assert.equal(terA.tax, 200000);

    const terB = calculateTerPph21(10000000, 'K/1');
    assert.equal(terB.category, 'B');
    assert.equal(terB.rate, 1.5);
    assert.equal(terB.tax, 150000);

    const terC = calculateTerPph21(10000000, 'K/3');
    assert.equal(terC.category, 'C');
    assert.equal(terC.rate, 1.5);
    assert.equal(terC.tax, 150000);

    const empGrossUp = {
      id: 'e-gu',
      employeeCode: 'EMP-001',
      fullName: 'Budi',
      ptkpStatus: 'TK/0',
      taxMethod: 'Gross-Up',
      baseSalary: 10000000,
      fixedAllowances: [],
      ikutBpjsKes: false,
      ikutBpjsTk: false,
      ikutJp: false
    };
    const slip = calculateEmployeePayrollSlip({ employee: empGrossUp, periodMonth: 5 });
    assert.ok(slip.taxAllowance > 0);
    assert.equal(slip.taxAllowance, slip.pph21Amount);
    assert.equal(slip.netPay, 10000000);
  });

  it('3. Rekonsiliasi Desember PPh 21 Pasal 17 PMK 168/2023', () => {
    const rec = calculateDecemberReconciliationPph21({
      annualGrossIncome: 120000000,
      annualBpjsEmpRetirement: 2400000,
      monthsWorked: 12,
      ptkpStatus: 'TK/0',
      pph21PaidJanNov: 2200000
    });
    // Bruto 120jt - Biaya Jabatan 6jt - Iuran 2.4jt = Neto 111.6jt - PTKP 54jt = PKP 57.6jt
    // 5% x 57.6jt = 2.880.000 -> Des = 2.880.000 - 2.200.000 = 680.000
    assert.equal(rec.annualTax, 2880000);
    assert.equal(rec.decemberTax, 680000);
  });

  it('4. Pinjaman Karyawan + Posting Payroll -> Jurnal Seimbang + PR-PAYROLL (Disetujui - Belum Dibayar) + Void Payroll', async () => {
    const emp = await saveEmployee({
      id: 'emp-1',
      employeeCode: 'EMP-001',
      fullName: 'Siti Aminah',
      ptkpStatus: 'TK/0',
      taxMethod: 'Gross',
      baseSalary: 8000000,
      fixedAllowances: [{ name: 'Tunjangan', amount: 1000000 }],
      ikutBpjsKes: true,
      ikutBpjsTk: true,
      ikutJp: true
    });

    const loanRes = await createAndDisburseEmployeeLoan({
      employee: emp,
      loanNumber: 'LOAN-202612-001',
      loanDate: '2026-12-05',
      principalAmount: 3000000,
      tenorMonths: 3,
      cashAccountCode: '1-1002',
      currentUser: testUser,
      coaList: INITIAL_COA
    });
    assertJournalBalanced(loanRes.journal);

    const slip = calculateEmployeePayrollSlip({
      employee: emp,
      periodMonth: 11,
      overtimeBonus: 500000,
      otherAdditions: 200000,
      otherDeductions: 100000,
      loanDeduction: loanRes.loan.monthlyInstallment
    });

    const postRes = await postPayrollRun({
      payrollNumber: 'PAYROLL-202611-001',
      periodMonth: 11,
      periodYear: 2026,
      payrollDate: '2026-11-28',
      items: [slip],
      currentUser: testUser,
      coaList: INITIAL_COA
    });

    assertJournalBalanced(postRes.journal);
    assert.equal(postRes.journals.length, 3, 'Harus terbentuk 3 jurnal terpisah: Gaji, BPJS, PPh 21');
    postRes.journals.forEach(assertJournalBalanced);
    assert.ok(postRes.journals.some(j => String(j.referenceNo || '').endsWith('-GAJI')));
    assert.ok(postRes.journals.some(j => String(j.referenceNo || '').endsWith('-BPJS')));
    assert.ok(postRes.journals.some(j => String(j.referenceNo || '').endsWith('-PPH21')));

    // Cek saldo neto Hutang Gaji (2-1004) dari gabungan 3 jurnal == Take Home Pay (netPay)
    const netHutangGaji = postRes.journals
      .flatMap(j => j.lines)
      .filter(l => l.accountCode === '2-1004')
      .reduce((s, l) => s + (Number(l.credit) || 0) - (Number(l.debit) || 0), 0);
    assert.equal(netHutangGaji, slip.netPay, 'Saldo neto Hutang Gaji harus sama dengan Take Home Pay');

    assert.equal(postRes.purchaseRequest.status, 'Disetujui - Belum Dibayar');
    assert.equal(postRes.purchaseRequest.totalPayable, slip.netPay);

    let loans = await fetchEmployeeLoans();
    assert.equal(loans[0].paidAmount, 1000000);
    assert.equal(loans[0].remainingAmount, 2000000);

    // Void Payroll -> Seluruh 3 Jurnal Pembalik + PR dibatalkan + Saldo Pinjaman kembali 3jt
    const voidRes = await voidPayrollRun(postRes.payrollRun, 'Koreksi lembur', testUser);
    assert.equal(voidRes.payrollRun.status, 'Void');
    assert.equal(voidRes.reversalEntries.length, 3, 'Void harus membalik seluruh 3 jurnal payroll');
    voidRes.reversalEntries.forEach(assertJournalBalanced);

    loans = await fetchEmployeeLoans();
    assert.equal(loans[0].remainingAmount, 3000000);

    const prs = await fetchPurchaseRequests();
    assert.equal(prs.find(p => p.id === postRes.purchaseRequest.id).status, 'Ditolak');

    const journals = await fetchJournalEntries();
    journals.forEach(assertJournalBalanced);

    // Pastikan saldo COA payroll kembali 0 setelah void (kecuali jurnal pencairan pinjaman)
    const bal = calculateBalancesFromJournals(INITIAL_COA, journals);
    assert.equal(bal['2-1004']?.netBalance || 0, 0, 'Saldo Hutang Gaji harus kembali 0 setelah void');
    assert.equal(bal['2-1005']?.netBalance || 0, 0, 'Saldo Hutang BPJS Kes harus kembali 0 setelah void');
    assert.equal(bal['2-1006']?.netBalance || 0, 0, 'Saldo Hutang BPJS TK harus kembali 0 setelah void');
    assert.equal(bal['2-1007']?.netBalance || 0, 0, 'Saldo Hutang PPh 21 harus kembali 0 setelah void');
    assert.equal(bal['6-1001']?.netBalance || 0, 0, 'Saldo Beban Gaji harus kembali 0 setelah void');
    assert.equal(bal['6-1002']?.netBalance || 0, 0, 'Saldo Beban BPJS harus kembali 0 setelah void');
  });

  it('5. BPJS + PPh 21 Ditanggung Perusahaan (Full Gross-Up) -> Gaji utuh diterima & Jurnal Seimbang', () => {
    const emp = {
      id: 'emp-full-gu',
      employeeCode: 'EMP-999',
      fullName: 'Andi Wijaya',
      ptkpStatus: 'TK/0',
      taxMethod: 'Gross-Up',
      bpjsBorneByCompany: true,
      baseSalary: 10000000,
      fixedAllowances: [{ name: 'Tunjangan', amount: 2000000 }],
      ikutBpjsKes: true,
      ikutBpjsTk: true,
      ikutJp: true
    };
    const slip = calculateEmployeePayrollSlip({ employee: emp, periodMonth: 6 });
    assert.equal(slip.bpjsBorneByCompany, true);
    assert.equal(slip.bpjsAllowance, slip.totalBpjsEmp);
    assert.ok(slip.taxAllowance > 0);
    assert.equal(slip.taxAllowance, slip.pph21Amount);
    assert.equal(slip.netPay, 12000000);

    const lines = buildPayrollJournalLines({
      payrollNumber: 'PAYROLL-TEST',
      periodLabel: '06/2026',
      items: [slip],
      coaList: INITIAL_COA
    });
    const d = lines.reduce((s, l) => s + l.debit, 0);
    const c = lines.reduce((s, l) => s + l.credit, 0);
    assert.equal(d, c);

    // Cek juga 3 jurnal terpisah untuk Full Gross-Up
    const separated = buildSeparatedPayrollJournals({
      payrollNumber: 'PAYROLL-TEST',
      periodLabel: '06/2026',
      items: [slip],
      coaList: INITIAL_COA
    });
    assert.equal(separated.length, 3);
    separated.forEach(j => {
      const jd = j.lines.reduce((s, l) => s + l.debit, 0);
      const jc = j.lines.reduce((s, l) => s + l.credit, 0);
      assert.equal(jd, jc);
    });
    const netHutang = separated
      .flatMap(j => j.lines)
      .filter(l => l.accountCode === '2-1004')
      .reduce((s, l) => s + l.credit - l.debit, 0);
    assert.equal(netHutang, 12000000);
  });

  it('6. Lama Kerja & Filter Periode Karyawan (Join Nov tidak muncul di Okt; Resign/Berakhir tidak muncul bulan berikutnya)', () => {
    // Hitung lama kerja
    const tenure2y3m = calculateEmployeeTenure('2024-07-01', '', '2026-10-01');
    assert.equal(tenure2y3m.years, 2);
    assert.equal(tenure2y3m.months, 3);
    assert.equal(tenure2y3m.label, '2 Thn 3 Bln');

    const tenureFuture = calculateEmployeeTenure('2026-11-01', '', '2026-10-15');
    assert.equal(tenureFuture.isFuture, true);
    assert.equal(tenureFuture.label, 'Belum mulai kerja');

    const empLama = { id: 'e1', fullName: 'Andi', joinDate: '2025-01-10', endDate: '', employmentStatus: 'Tetap', isActive: true };
    const empJoinNov = { id: 'e2', fullName: 'Budi', joinDate: '2026-11-01', endDate: '', employmentStatus: 'Kontrak', isActive: true };
    const empResignOkt = { id: 'e3', fullName: 'Citra', joinDate: '2025-03-01', endDate: '2026-10-25', employmentStatus: 'Resign', isActive: true };
    const empResignTanpaTgl = { id: 'e4', fullName: 'Deni', joinDate: '2025-02-01', endDate: '', employmentStatus: 'Resign', isActive: true };
    const allEmps = [empLama, empJoinNov, empResignOkt, empResignTanpaTgl];

    // Periode Oktober 2026: hanya Andi & Citra (Budi baru masuk Nov, Deni sudah resign tanpa tanggal)
    const eligibleOkt = allEmps.filter(e => isEmployeeEligibleForPayrollPeriod(e, 10, 2026));
    assert.deepEqual(eligibleOkt.map(e => e.id), ['e1', 'e3']);

    // Periode November 2026: Andi & Budi (Citra berakhir di Okt -> tidak keluar di Nov)
    const eligibleNov = allEmps.filter(e => isEmployeeEligibleForPayrollPeriod(e, 11, 2026));
    assert.deepEqual(eligibleNov.map(e => e.id), ['e1', 'e2']);
  });

  it('7. Checkbox Uncheck Karyawan & Pembentukan Jurnal Kondisional (Hanya muncul jika ada angkanya)', async () => {
    // Karyawan A: Gaji 4jt, tanpa BPJS, PPh 21 = 0 (di bawah PTKP TER 5.4jt) -> Hanya 1 jurnal (-GAJI)
    const empNoTaxNoBpjs = {
      id: 'emp-a',
      employeeCode: 'EMP-A',
      fullName: 'Eka',
      joinDate: '2026-01-01',
      ptkpStatus: 'TK/0',
      taxMethod: 'Gross',
      baseSalary: 4000000,
      fixedAllowances: [],
      ikutBpjsKes: false,
      ikutBpjsTk: false,
      ikutJp: false
    };
    // Karyawan B: Gaji 4jt, ikut BPJS, PPh 21 = 0 -> Hanya 2 jurnal (-GAJI & -BPJS)
    const empBpjsOnly = {
      id: 'emp-b',
      employeeCode: 'EMP-B',
      fullName: 'Fajar',
      joinDate: '2026-01-01',
      ptkpStatus: 'TK/0',
      taxMethod: 'Gross',
      baseSalary: 4000000,
      fixedAllowances: [],
      ikutBpjsKes: true,
      ikutBpjsTk: true,
      ikutJp: true
    };

    const slipA = calculateEmployeePayrollSlip({ employee: empNoTaxNoBpjs, periodMonth: 10 });
    const slipB = calculateEmployeePayrollSlip({ employee: empBpjsOnly, periodMonth: 10 });
    assert.equal(slipA.pph21Amount, 0);
    assert.equal(slipA.totalBpjsCompany + slipA.totalBpjsEmp, 0);
    assert.equal(slipB.pph21Amount, 0);
    assert.ok(slipB.totalBpjsCompany + slipB.totalBpjsEmp > 0);

    // Simulasi uncheck Karyawan B -> hanya Karyawan A yang diposting
    const res1 = await postPayrollRun({
      payrollNumber: 'PAYROLL-202610-001',
      periodMonth: 10,
      periodYear: 2026,
      payrollDate: '2026-10-28',
      items: [slipA],
      currentUser: testUser,
      coaList: INITIAL_COA
    });
    assert.equal(res1.journals.length, 1, 'Tanpa BPJS & PPh 21 hanya boleh terbuat 1 jurnal (-GAJI)');
    assert.ok(String(res1.journals[0].referenceNo || '').endsWith('-GAJI'));
    assert.equal(res1.purchaseRequest.totalPayable, 4000000);

    // Posting Karyawan B di periode 11/2026 (ada BPJS, PPh 21 = 0) -> hanya 2 jurnal (-GAJI & -BPJS, tidak ada -PPH21)
    const res2 = await postPayrollRun({
      payrollNumber: 'PAYROLL-202611-002',
      periodMonth: 11,
      periodYear: 2026,
      payrollDate: '2026-11-28',
      items: [slipB],
      currentUser: testUser,
      coaList: INITIAL_COA
    });
    assert.equal(res2.journals.length, 2, 'Ada BPJS tanpa PPh 21 hanya boleh terbuat 2 jurnal (-GAJI & -BPJS)');
    assert.ok(res2.journals.some(j => String(j.referenceNo || '').endsWith('-GAJI')));
    assert.ok(res2.journals.some(j => String(j.referenceNo || '').endsWith('-BPJS')));
    assert.ok(!res2.journals.some(j => String(j.referenceNo || '').endsWith('-PPH21')));
    res2.journals.forEach(assertJournalBalanced);
  });
});

