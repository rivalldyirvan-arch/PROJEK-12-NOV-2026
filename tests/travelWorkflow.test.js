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
  saveTour,
  saveTourBooking,
  fetchJournalEntries,
  fetchAuditLogs
} from '../src/lib/databaseService.js';
import {
  calculateBalancesFromJournals,
  buildTrialBalance,
  buildBalanceSheet,
  buildIncomeStatement
} from '../src/lib/accountingService.js';
import {
  saveCommercialPricing,
  reviewDiscountRequest,
  createOrReviseProformaInvoice,
  updateProformaStatus,
  convertBookingToSalesOrder,
  issueTourSalesInvoice,
  recordTourPayment,
  verifyCompletionAndRecognizeRevenue,
  computeTourClosingProfitability,
  closeTourProject,
  cancelBookingWorkflow
} from '../src/lib/travelWorkflowService.js';

describe('Travel ERP Integrated Sales & Accounting Workflow (20-Point E2E Acceptance)', () => {
  const staffAdmin = { id: 'u-staff', fullName: 'Ahmad Fauzi', role: 'Staff / Requester' };
  const manager = { id: 'u-mgr', fullName: 'Irfan Hakim', role: 'Manager' };
  const finance = { id: 'u-fin', fullName: 'Siti Rahmawati', role: 'Finance & Accounting' };

  const sampleTour = {
    id: 'tour-e2e-1',
    tourCode: 'JPN-2026-01',
    name: 'Autumn Japan Golden Route 7D6N',
    category: 'International',
    departureDate: '2026-12-10',
    returnDate: '2026-12-17',
    quota: 20,
    status: 'Open Booking'
  };

  const sampleBudget = {
    tourCode: 'JPN-2026-01',
    paxCount: 10,
    targetMarginPercent: 25,
    lines: [
      { id: 'l1', category: 'Transport', productName: 'Tiket Pesawat', costingMethod: 'Per Pax', qty: 10, unitPrice: 5000000 },
      { id: 'l2', category: 'Hotel', productName: 'Hotel Tokyo', costingMethod: 'Per Room', qty: 5, nights: 4, unitPrice: 1000000 }
    ]
  }; // Budget Cost = 50jt + 20jt = 70jt

  beforeEach(() => {
    store.clear();
  });

  it('Skenario A (Poin 1-8, 11-18, 20): Full E2E Mekanisme A (Client Approval -> Invoice -> Payment -> Completion -> Revenue Recognition -> Closing)', async () => {
    await saveTour(sampleTour);

    // 1. Booking Confirmed -> ZERO journal
    const booking = await saveTourBooking({
      id: 'bk-e2e-a',
      bookingNumber: 'BK-202612-001',
      tourCode: sampleTour.tourCode,
      customerId: 'cust-1',
      customerName: 'PT Global Mandiri',
      seats: 10,
      pricePerPax: 11000000, // Initial Total = 110.000.000
      totalAmount: 110000000,
      bookingDate: '2026-12-01',
      status: 'Confirmed'
    });
    assert.equal((await fetchJournalEntries()).length, 0, 'Booking Confirmed tidak boleh membentuk jurnal');

    // 2. Admin mengajukan diskon Rp 10.000.000 -> Pending Approval (Harga final target = 100jt)
    const pendingDisc = await saveCommercialPricing(
      booking,
      {
        discountMode: 'nominal',
        discountAmount: 10000000,
        additionalFee: 0,
        taxRate: 0,
        paymentTermType: 'CLIENT_APPROVAL',
        estimatedTotalModal: 70000000,
        discountReason: 'Corporate group 10 pax'
      },
      staffAdmin
    );
    assert.equal(pendingDisc.discountStatus, 'Pending Approval');
    assert.equal(pendingDisc.priceFinalized, false);

    // RBAC: Staff tidak boleh menyetujui diskon sendiri
    await assert.rejects(
      () => reviewDiscountRequest(pendingDisc, { decision: 'APPROVE', note: 'Self approve' }, staffAdmin),
      /Manager atau Admin/i
    );

    // Proforma tidak boleh dibuat saat diskon masih Pending Approval
    await assert.rejects(
      () => createOrReviseProformaInvoice(pendingDisc, sampleTour, null, {}, staffAdmin),
      /Harga final belum disetujui/i
    );

    // 3-4. Manager menolak diskon -> Admin revisi -> Manager menyetujui diskon
    const rejectedDisc = await reviewDiscountRequest(pendingDisc, { decision: 'REJECT', note: 'Terlalu besar' }, manager);
    assert.equal(rejectedDisc.discountStatus, 'Rejected');
    assert.equal(rejectedDisc.priceFinalized, false);

    const revisedDisc = await saveCommercialPricing(
      rejectedDisc,
      {
        discountMode: 'nominal',
        discountAmount: 10000000,
        paymentTermType: 'CLIENT_APPROVAL',
        estimatedTotalModal: 70000000,
        discountReason: 'Revisi dengan konfirmasi repeat corporate client'
      },
      staffAdmin
    );
    const approvedDisc = await reviewDiscountRequest(revisedDisc, { decision: 'APPROVE', note: 'Disetujui untuk corporate' }, manager);
    assert.equal(approvedDisc.discountStatus, 'Approved');
    assert.equal(approvedDisc.priceFinalized, true);
    assert.equal(approvedDisc.totalAmount, 100000000);

    // 6-7. Proforma Invoice dibuat (ZERO journal) & disetujui klien
    const withProforma = await createOrReviseProformaInvoice(approvedDisc, sampleTour, { id: 'cust-1', name: 'PT Global Mandiri', address: 'Jakarta' }, {}, staffAdmin);
    assert.ok(withProforma.proforma.proformaNumber.startsWith('PI-'));
    assert.equal((await fetchJournalEntries()).length, 0, 'Proforma Invoice tidak boleh membentuk jurnal');

    const clientApproved = await updateProformaStatus(withProforma, 'Approved by Client', 'Klien setuju via email', staffAdmin);
    assert.equal(clientApproved.proforma.status, 'Approved by Client');

    // Convert to Sales Order (idempoten, cegah duplikasi)
    const soRes1 = await convertBookingToSalesOrder(clientApproved, sampleTour, { id: 'cust-1', name: 'PT Global Mandiri' }, {}, staffAdmin);
    assert.equal(soRes1.alreadyConverted, false);
    const soRes2 = await convertBookingToSalesOrder(soRes1.booking, sampleTour, null, {}, staffAdmin);
    assert.equal(soRes2.alreadyConverted, true);

    // 8. Sales Invoice diterbitkan berdasarkan Mekanisme A (tanpa DP) -> Dr Piutang 100jt / Cr Pendapatan Diterima Dimuka 100jt
    const invRes1 = await issueTourSalesInvoice({
      booking: soRes1.booking,
      tour: sampleTour,
      currentUser: finance,
      coaList: INITIAL_COA
    });
    assert.equal(invRes1.alreadyIssued, false);
    assert.equal(invRes1.invoice.totalAmount, 100000000);
    assert.equal(invRes1.invoice.remainingAmount, 100000000);

    // Idempotensi: penerbitan invoice kedua tidak membuat duplikat
    const invRes2 = await issueTourSalesInvoice({
      booking: invRes1.booking,
      tour: sampleTour,
      currentUser: finance,
      coaList: INITIAL_COA
    });
    assert.equal(invRes2.alreadyIssued, true);

    let balances = calculateBalancesFromJournals(INITIAL_COA, await fetchJournalEntries());
    assert.equal(balances['1-1003'].netBalance, 100000000, 'Piutang Usaha harus 100jt');
    assert.equal(balances['2-1003'].netBalance, 100000000, 'Pendapatan Diterima Dimuka harus 100jt');
    assert.equal(balances['4-1005'].netBalance, 0, 'Pendapatan Paket Tour harus masih 0 sebelum tour selesai');

    // 11-12. Pembayaran setelah invoice: DP 30jt + Pelunasan 70jt -> mengurangi Piutang
    const pay1 = await recordTourPayment({
      booking: invRes1.booking,
      invoice: invRes1.invoice,
      amount: 30000000,
      paymentType: 'DP',
      proofRef: 'TRF-A-001',
      currentUser: finance,
      coaList: INITIAL_COA
    });
    assert.equal(pay1.invoice.remainingAmount, 70000000);
    assert.equal(pay1.booking.paymentStatus, 'Partially Paid');

    const pay2 = await recordTourPayment({
      booking: pay1.booking,
      invoice: pay1.invoice,
      amount: 70000000,
      paymentType: 'Pelunasan',
      proofRef: 'TRF-A-002',
      currentUser: finance,
      coaList: INITIAL_COA
    });
    assert.equal(pay2.invoice.remainingAmount, 0);
    assert.equal(pay2.invoice.status, 'Lunas');
    assert.equal(pay2.booking.paymentStatus, 'Paid');

    balances = calculateBalancesFromJournals(INITIAL_COA, await fetchJournalEntries());
    assert.equal(balances['1-1002'].netBalance, 100000000, 'Bank harus 100jt');
    assert.equal(balances['1-1003'].netBalance, 0, 'Piutang harus 0 setelah lunas');
    assert.equal(balances['2-1003'].netBalance, 100000000, 'Kewajiban Kontrak masih 100jt sebelum tour selesai');
    assert.equal(balances['4-1005'].netBalance, 0, 'Pendapatan masih 0 sebelum tour selesai');

    // 13-15. Tour Completed diverifikasi -> Pengakuan Pendapatan (Dr 2-1003 100jt / Cr 4-1005 100jt)
    const revRes1 = await verifyCompletionAndRecognizeRevenue({
      tour: sampleTour,
      booking: pay2.booking,
      invoice: pay2.invoice,
      completionDate: '2026-12-17',
      recognitionPercent: 100,
      currentUser: manager,
      coaList: INITIAL_COA
    });
    assert.equal(revRes1.recognizedNow, 100000000);
    assert.equal(revRes1.booking.completionStatus, 'Completed');

    // Idempotensi: pengakuan pendapatan kedua tidak membuat jurnal ganda
    const revRes2 = await verifyCompletionAndRecognizeRevenue({
      tour: sampleTour,
      booking: revRes1.booking,
      invoice: pay2.invoice,
      completionDate: '2026-12-17',
      recognitionPercent: 100,
      currentUser: manager,
      coaList: INITIAL_COA
    });
    assert.equal(revRes2.alreadyFullyRecognized, true);
    assert.equal(revRes2.recognizedNow, 0);

    // 16-18. Periksa Saldo COA, Neraca Saldo, Neraca, Laba Rugi & Tour Closing (HPP Aktual 68jt vs Budget 70jt)
    const journals = await fetchJournalEntries();
    balances = calculateBalancesFromJournals(INITIAL_COA, journals);
    assert.equal(balances['2-1003'].netBalance, 0, 'Pendapatan Diterima Dimuka menjadi 0 setelah tour selesai');
    assert.equal(balances['4-1005'].netBalance, 100000000, 'Pendapatan Paket Tour diakui 100jt');

    const tb = buildTrialBalance({ coaList: INITIAL_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(tb.isBalanced, true);
    const bs = buildBalanceSheet({ coaList: INITIAL_COA, journalEntries: journals, asOfDate: '2026-12-31' });
    assert.equal(bs.isBalanced, true);
    const is = buildIncomeStatement({ coaList: INITIAL_COA, journalEntries: journals, startDate: '2026-12-01', endDate: '2026-12-31' });
    assert.equal(is.totalRevenue, 100000000);

    const closing = computeTourClosingProfitability({
      tour: sampleTour,
      budget: sampleBudget,
      bookings: [revRes1.booking],
      purchaseRequests: [
        { id: 'pr-act-1', tourCode: sampleTour.tourCode, status: 'Disetujui', dpp: 68000000 },
        { id: 'pr-draft-2', tourCode: sampleTour.tourCode, status: 'Draft', dpp: 99000000 } // Draft diabaikan
      ]
    });
    assert.equal(closing.budgetCost, 70000000);
    assert.equal(closing.actualHpp, 68000000);
    assert.equal(closing.costVariance, -2000000); // hemat 2jt dari budget
    assert.equal(closing.recognizedRevenue, 100000000);
    assert.equal(closing.actualGrossProfit, 32000000);
    assert.equal(closing.actualGrossProfitMargin, 32);

    const closedTour = await closeTourProject({ tour: sampleTour, bookings: [revRes1.booking], currentUser: finance });
    assert.equal(closedTour.status, 'Closed');
  });

  it('Skenario B (Poin 9-10, 19-20): Mekanisme B (DP Pra-Invoice -> Alokasi Uang Muka tanpa double counting) & Pembatalan/Koreksi', async () => {
    await saveTour(sampleTour);

    const booking = await saveTourBooking({
      id: 'bk-e2e-b',
      bookingNumber: 'BK-202612-002',
      tourCode: sampleTour.tourCode,
      customerId: 'cust-2',
      customerName: 'PT Nusantara Jaya',
      seats: 10,
      pricePerPax: 10000000,
      totalAmount: 100000000,
      bookingDate: '2026-12-02',
      status: 'Confirmed'
    });

    // Finalisasi tanpa diskon dengan Mekanisme B (DP 30% = 30jt)
    const finalized = await saveCommercialPricing(
      booking,
      { discountMode: 'nominal', discountAmount: 0, paymentTermType: 'DP_REQUIRED', dpPercent: 30, taxRate: 0 },
      staffAdmin
    );
    const withPi = await createOrReviseProformaInvoice(finalized, sampleTour, null, {}, staffAdmin);
    const approvedPi = await updateProformaStatus(withPi, 'Approved by Client', '', staffAdmin);
    const soRes = await convertBookingToSalesOrder(approvedPi, sampleTour, null, {}, staffAdmin);

    // 9. Terbitkan Invoice sebelum DP masuk -> HARUS DITOLAK
    await assert.rejects(
      () => issueTourSalesInvoice({ booking: soRes.booking, tour: sampleTour, currentUser: finance, coaList: INITIAL_COA }),
      /mensyaratkan DP/i
    );

    // 10. Bayar DP Rp 30jt SEBELUM Invoice -> Dr Bank 30jt / Cr Uang Muka Customer (2-1003) 30jt
    const dpRes = await recordTourPayment({
      booking: soRes.booking,
      invoice: null,
      amount: 30000000,
      paymentType: 'DP',
      proofRef: 'TRF-B-DP01',
      currentUser: finance,
      coaList: INITIAL_COA
    });
    assert.equal(dpRes.booking.advancePaidAmount, 30000000);

    // Terbitkan Sales Invoice Rp 100jt -> Alokasi DP 30jt otomatis, sisa AR hanya 70jt & total 2-1003 tepat 100jt!
    const invRes = await issueTourSalesInvoice({
      booking: dpRes.booking,
      tour: sampleTour,
      currentUser: finance,
      coaList: INITIAL_COA
    });
    assert.equal(invRes.invoice.advanceAllocated, 30000000);
    assert.equal(invRes.invoice.paidAmount, 30000000);
    assert.equal(invRes.invoice.remainingAmount, 70000000);

    let balances = calculateBalancesFromJournals(INITIAL_COA, await fetchJournalEntries());
    assert.equal(balances['1-1002'].netBalance, 30000000, 'Bank = 30jt');
    assert.equal(balances['1-1003'].netBalance, 70000000, 'Piutang = 70jt (tidak double counting DP)');
    assert.equal(balances['2-1003'].netBalance, 100000000, 'Kewajiban Kontrak total tepat 100jt');

    // 19. Pembatalan & Koreksi: Reverse invoice + Refund DP 30jt -> seluruh saldo kembali 0 & histori tetap ada
    const cancelRes = await cancelBookingWorkflow({
      booking: invRes.booking,
      invoice: invRes.invoice,
      reason: 'Klien membatalkan keberangkatan',
      currentUser: finance,
      coaList: INITIAL_COA
    });
    assert.equal(cancelRes.booking.status, 'Cancelled');
    assert.equal(cancelRes.invoice.status, 'Void/Cancelled');
    assert.equal(cancelRes.booking.paymentStatus, 'Refunded');

    balances = calculateBalancesFromJournals(INITIAL_COA, await fetchJournalEntries());
    assert.equal(balances['1-1002'].netBalance, 0, 'Bank kembali 0 setelah refund');
    assert.equal(balances['1-1003'].netBalance, 0, 'Piutang kembali 0 setelah reversal invoice');
    assert.equal(balances['2-1003'].netBalance, 0, 'Uang Muka / Kewajiban Kontrak kembali 0');

    const audits = await fetchAuditLogs();
    assert.ok(audits.some(a => a.action === 'CANCEL_TOUR_BOOKING'));
  });
});
