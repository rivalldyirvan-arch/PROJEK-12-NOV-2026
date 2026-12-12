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
  calculateEmployeeBpjs,
  calculateTerPph21,
  calculateDecemberReconciliationPph21,
  calculateEmployeePayrollSlip,
  buildPayrollJournalLines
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
    assert.equal(postRes.purchaseRequest.status, 'Disetujui - Belum Dibayar');
    assert.equal(postRes.purchaseRequest.totalPayable, slip.netPay);

    let loans = await fetchEmployeeLoans();
    assert.equal(loans[0].paidAmount, 1000000);
    assert.equal(loans[0].remainingAmount, 2000000);

    // Void Payroll -> Jurnal Pembalik + PR dibatalkan + Saldo Pinjaman kembali 3jt
    const voidRes = await voidPayrollRun(postRes.payrollRun, 'Koreksi lembur', testUser);
    assert.equal(voidRes.payrollRun.status, 'Void');
    assertJournalBalanced(voidRes.reversalEntry);

    loans = await fetchEmployeeLoans();
    assert.equal(loans[0].remainingAmount, 3000000);

    const prs = await fetchPurchaseRequests();
    assert.equal(prs.find(p => p.id === postRes.purchaseRequest.id).status, 'Ditolak');

    const journals = await fetchJournalEntries();
    journals.forEach(assertJournalBalanced);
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
  });
});

