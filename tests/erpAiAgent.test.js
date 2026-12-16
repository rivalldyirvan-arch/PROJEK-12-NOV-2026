import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_COA } from '../src/lib/initialData.js';
import { buildCashFlowStatement } from '../src/lib/accountingService.js';
import {
  buildErpLiveSnapshot,
  answerWithLocalErpEngine,
  diagnoseAccountingAndCashFlow,
  buildDraftPrPayloadFromOcr
} from '../src/lib/erpAiAgentService.js';

describe('Built-in AI Agent Finance & Travel ERP (Grounded Snapshot, Local Engine & OCR Draft PR)', () => {
  const sampleErpData = {
    coaList: INITIAL_COA,
    journalEntries: [
      {
        id: 'j-1',
        entryNumber: 'JU-202612-0001',
        entryDate: '2026-12-01',
        status: 'Posted',
        lines: [
          { accountCode: '1-1002', accountName: 'Bank', debit: 25000000, credit: 0 },
          { accountCode: '4-1001', accountName: 'Pendapatan Penjualan', debit: 0, credit: 25000000 }
        ]
      },
      {
        id: 'j-2',
        entryNumber: 'JU-202612-0002',
        entryDate: '2026-12-02',
        status: 'Posted',
        lines: [
          { accountCode: '6-1001', accountName: 'Beban Gaji', debit: 5000000, credit: 0 },
          { accountCode: '1-1002', accountName: 'Bank', debit: 0, credit: 5000000 }
        ]
      }
    ],
    salesInvoices: [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-202612-001',
        customerName: 'PT Maju Jaya',
        dueDate: '2020-01-01',
        totalAmount: 10000000,
        paidAmount: 4000000,
        status: 'Dibayar Sebagian'
      }
    ],
    purchaseRequests: [
      {
        id: 'pr-1',
        requestNumber: 'PR-202612-001',
        vendorName: 'PT Hotel Nusantara',
        title: 'Booking Hotel Group',
        totalPayable: 7500000,
        status: 'Menunggu Persetujuan'
      }
    ],
    tourList: [
      { id: 't-1', tourCode: 'JP-2026-001', name: 'Japan Autumn 7D', departureDate: '2026-11-10' }
    ],
    tourBookings: [
      { id: 'b-1', status: 'Confirmed', finalTotalPrice: 120000000, discountStatus: 'Pending Approval' }
    ],
    employees: [
      { id: 'e-1', fullName: 'Siti', isActive: true, employmentStatus: 'Tetap' },
      { id: 'e-2', fullName: 'Budi', isActive: true, employmentStatus: 'Resign' }
    ],
    employeeLoans: [],
    payrollRuns: [],
    payments: [],
    paymentAllocations: []
  };

  it('1. buildErpLiveSnapshot menghitung saldo Kas/Bank, Piutang Overdue, PR Pending, Neraca & Tour secara akurat', () => {
    const snap = buildErpLiveSnapshot(sampleErpData);
    assert.equal(snap.cashBank.totalCashBank, 20000000);
    assert.equal(snap.accounting.isTrialBalanceBalanced, true);
    assert.equal(snap.accounting.totalIncome, 25000000);
    assert.equal(snap.accounting.totalExpense, 5000000);
    assert.equal(snap.accounting.netProfit, 20000000);
    assert.equal(snap.sales.totalReceivable, 6000000);
    assert.equal(snap.sales.overdueCount, 1);
    assert.equal(snap.purchases.pendingApprovalCount, 1);
    assert.equal(snap.travel.tourCount, 1);
    assert.equal(snap.travel.pendingDiscountCount, 1);
    assert.equal(snap.hrPayroll.activeEmployeeCount, 1);
  });

  it('2. answerWithLocalErpEngine menjawab berbagai intent keuangan dengan angka persis & tombol navigasi', () => {
    const resCash = answerWithLocalErpEngine('Berapa saldo kas dan bank saat ini?', sampleErpData);
    assert.ok(resCash.text.includes('20.000.000'));
    assert.equal(resCash.actions[0].tab, 'expenses');

    const resAr = answerWithLocalErpEngine('Cek piutang jatuh tempo', sampleErpData);
    assert.ok(resAr.text.includes('INV-202612-001'));
    assert.ok(resAr.text.includes('6.000.000'));
    assert.equal(resAr.actions[0].tab, 'sales');

    const resPr = answerWithLocalErpEngine('Ada PR menunggu approval?', sampleErpData);
    assert.ok(resPr.text.includes('PR-202612-001'));
    assert.equal(resPr.actions[0].tab, 'purchases');

    const resTb = answerWithLocalErpEngine('Cek neraca saldo dan laba rugi', sampleErpData);
    assert.ok(resTb.text.includes('SEIMBANG'));
    assert.ok(resTb.text.includes('20.000.000'));
  });

  it('3. buildDraftPrPayloadFromOcr menghasilkan Draft PR yang aman (status Draft) dengan hitung DPP & PPN tepat', () => {
    const draft = buildDraftPrPayloadFromOcr(
      {
        vendorName: 'PT Garuda Indonesia',
        invoiceNumber: 'INV-GA-998',
        invoiceDate: '2026-12-15',
        title: 'Tiket Pesawat Group',
        items: [{ description: 'Tiket CGK-HND', qty: 2, unitPrice: 5000000, ppnRate: 11 }]
      },
      {
        vendorList: [{ id: 'v-1', name: 'PT Garuda Indonesia Tbk' }],
        productList: [{ id: 'p-1', code: 'PRD-001', name: 'Tiket Pesawat', isPurchased: true, purchaseAccountCode: '5-1001' }],
        purchaseRequests: sampleErpData.purchaseRequests,
        currentUser: { fullName: 'Irvan' }
      }
    );

    assert.equal(draft.status, 'Draft');
    assert.equal(draft.vendorId, 'v-1');
    assert.equal(draft.dppAmount, 10000000);
    assert.equal(draft.ppnAmount, 1100000);
    assert.equal(draft.totalPayable, 11100000);
    assert.equal(draft.coaDebitAccount, '5-1001');
  });

  it('4. Rekonsiliasi Laporan Arus Kas seimbang 100% untuk transaksi Tour (Pendapatan Diterima di Muka), Payroll & Pajak + Diagnostik AI Agent', () => {
    const complexJournals = [
      // Invoice Tour sebelum selesai (Piutang vs Pendapatan Diterima di Muka 2-1003)
      {
        id: 'j-tour-inv',
        entryNumber: 'JU-202612-0010',
        entryDate: '2026-12-05',
        status: 'Posted',
        lines: [
          { accountCode: '1-1003', accountName: 'Piutang Usaha (Customer)', debit: 531692320, credit: 0 },
          { accountCode: '2-1003', accountName: 'Uang Muka Customer (Pendapatan Diterima Dimuka)', debit: 0, credit: 531692320 }
        ]
      },
      // Penerimaan DP Bank
      {
        id: 'j-dp',
        entryNumber: 'JU-202612-0011',
        entryDate: '2026-12-06',
        status: 'Posted',
        lines: [
          { accountCode: '1-1002', accountName: 'Bank', debit: 58892500, credit: 0 },
          { accountCode: '1-1003', accountName: 'Piutang Usaha (Customer)', debit: 0, credit: 58892500 }
        ]
      },
      // Payroll (Beban Gaji & BPJS vs Hutang Gaji, BPJS, PPh 21)
      {
        id: 'j-pay',
        entryNumber: 'JU-202612-0012',
        entryDate: '2026-12-10',
        status: 'Posted',
        lines: [
          { accountCode: '6-1001', accountName: 'Beban Gaji & Tunjangan', debit: 10000000, credit: 0 },
          { accountCode: '2-1004', accountName: 'Hutang Gaji', debit: 0, credit: 9200000 },
          { accountCode: '2-1006', accountName: 'Hutang Lain-lain', debit: 0, credit: 500000 },
          { accountCode: '2-1010', accountName: 'Hutang Pajak PPh 21', debit: 0, credit: 300000 }
        ]
      }
    ];

    const cf = buildCashFlowStatement({
      coaList: INITIAL_COA,
      journalEntries: complexJournals,
      startDate: '2026-01-01',
      endDate: '2026-12-31'
    });
    assert.equal(cf.reconciled, true, `Arus kas harus seimbang, selisih=${cf.difference}`);
    assert.equal(cf.closingCash, 58892500);
    assert.equal(cf.calculatedEndingCash, 58892500);
    assert.equal(cf.changeUnearnedRevenue, 531692320);

    // Cek AI Agent diagnostik menjawab pertanyaan arus kas & mendeteksi jurnal bermasalah
    const diagHealthy = diagnoseAccountingAndCashFlow({ coaList: INITIAL_COA, journalEntries: complexJournals });
    assert.equal(diagHealthy.allHealthy, true);

    const resDiag = answerWithLocalErpEngine('Kenapa rekonsiliasi arus kas tidak seimbang?', {
      coaList: INITIAL_COA,
      journalEntries: complexJournals
    });
    assert.ok(resDiag.text.includes('Rekonsiliasi Arus Kas'));
    assert.ok(resDiag.text.includes('SEIMBANG'));
    assert.equal(resDiag.actions[0].tab, 'financial-statements');

    // Uji deteksi jurnal bermasalah (kode COA orphan + jurnal tidak seimbang)
    const brokenDiag = diagnoseAccountingAndCashFlow({
      coaList: INITIAL_COA,
      journalEntries: [
        {
          id: 'j-bad',
          entryNumber: 'JU-BAD-01',
          entryDate: '2026-12-10',
          status: 'Posted',
          lines: [
            { accountCode: '9-9999', accountName: 'Kode Tidak Ada', debit: 500000, credit: 0 },
            { accountCode: '1-1002', accountName: 'Bank', debit: 0, credit: 300000 }
          ]
        }
      ]
    });
    assert.equal(brokenDiag.allHealthy, false);
    assert.equal(brokenDiag.unbalancedJournals.length, 1);
    assert.equal(brokenDiag.trialBalance.orphanCount, 1);
  });
});
