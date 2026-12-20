/**
 * Travel ERP Integrated Commercial, Sales, Payment, Revenue Recognition & Tour Closing Engine
 *
 * Alur terintegrasi:
 * Master Tour & Budget -> Booking Confirmed -> Commercial Pricing & Discount Approval
 * -> Proforma Invoice -> Client Approval -> Sales Order -> Sales Invoice (Trigger A / B)
 * -> Payment & AR (Uang Muka / Piutang) -> Tour Completion Verification
 * -> Revenue Recognition (PSAK 72 / IFRS 15) -> Actual HPP -> Tour Closing & Profitability
 */

import {
  saveTourBooking,
  saveTour,
  saveSalesInvoice,
  fetchSalesInvoices,
  saveJournalEntry,
  fetchJournalEntries,
  reverseJournalEntry,
  recordAuditLog,
  fetchTaxSettings
} from './databaseService.js';
import { calculateBudgetSummary } from './tourCostingService.js';

export const DISCOUNT_STATUSES = [
  'No Discount',
  'Draft Discount',
  'Pending Approval',
  'Approved',
  'Rejected',
  'Revision Required'
];

export const PROFORMA_STATUSES = [
  'Draft',
  'Issued',
  'Sent',
  'Awaiting Client Approval',
  'Approved by Client',
  'Rejected by Client',
  'Revised',
  'Expired',
  'Cancelled'
];

export const COMPLETION_STATUSES = [
  'Not Started',
  'In Progress',
  'Awaiting Completion Verification',
  'Completed',
  'Closed'
];

export const PAYMENT_TERM_OPTIONS = [
  {
    value: 'CLIENT_APPROVAL',
    label: 'Mekanisme A — Invoice setelah Persetujuan Klien (Tanpa syarat DP)',
    requiresDp: false
  },
  {
    value: 'DP_REQUIRED',
    label: 'Mekanisme B — Invoice setelah Pembayaran DP Diterima & Diverifikasi',
    requiresDp: true
  }
];

export const DEFAULT_TOUR_COA = {
  CASH: '1-1001',
  BANK: '1-1002',
  AR: '1-1003',
  DEFERRED_REVENUE: '2-1003', // Uang Muka Customer (Pendapatan Diterima Dimuka)
  PPN_OUT: '2-1006',
  TOUR_REVENUE: '4-1005', // Pendapatan Paket Tour
  SALES_DISCOUNT: '4-1100',
  TOUR_HPP: '5-1005'
};

/**
 * Pemetaan RBAC existing (Admin, Manager, Finance & Accounting, Tax Officer, Staff)
 * ke kapabilitas workflow Travel ERP tanpa membuat sistem autentikasi baru.
 */
export function getTravelRoleCapabilities(user) {
  const role = String(user?.role || '').toLowerCase();
  const isAdmin = role === 'admin' || role.includes('super');
  const isManager = role.includes('manager') || role.includes('direktur');
  const isFinance = role.includes('finance') || role.includes('accounting');
  const isStaff = role.includes('staff') || role.includes('requester');

  return {
    isAdmin,
    isManager,
    isFinance,
    isStaff,
    canManageBooking: isAdmin || isStaff || isManager || isFinance,
    canRequestDiscount: isAdmin || isStaff,
    canApproveDiscount: isAdmin || isManager,
    canIssueProforma: isAdmin || isStaff || isManager || isFinance,
    canConvertToSales: isAdmin || isManager || isFinance,
    canIssueSalesInvoice: isAdmin || isFinance,
    canRecordPayment: isAdmin || isFinance,
    canVerifyCompletion: isAdmin || isManager,
    canRecognizeRevenue: isAdmin || isFinance,
    canCloseTour: isAdmin || isFinance || isManager
  };
}

/**
 * Helper: hitung Commercial Pricing & Margin
 */
export function calculateCommercialPricing({
  basePricePerPax = 0,
  seats = 1,
  discountMode = 'nominal', // 'percent' | 'nominal'
  discountPercent = 0,
  discountAmount = 0,
  additionalFee = 0,
  estimatedTotalModal = 0,
  paymentTermType = 'CLIENT_APPROVAL',
  dpPercent = 30,
  taxRate = 0
} = {}) {
  const safeSeats = Math.max(1, Number(seats) || 1);
  const safeBase = Math.max(0, Number(basePricePerPax) || 0);
  const initialTotal = safeBase * safeSeats;

  let totalDiscount = 0;
  let effectiveDiscountPercent = 0;
  if (discountMode === 'percent') {
    effectiveDiscountPercent = Math.min(100, Math.max(0, Number(discountPercent) || 0));
    totalDiscount = Math.round((initialTotal * effectiveDiscountPercent) / 100);
  } else {
    totalDiscount = Math.min(initialTotal, Math.max(0, Number(discountAmount) || 0));
    effectiveDiscountPercent = initialTotal > 0 ? (totalDiscount / initialTotal) * 100 : 0;
  }

  const safeAdditional = Math.max(0, Number(additionalFee) || 0);
  const finalTotal = Math.max(0, initialTotal - totalDiscount + safeAdditional);
  const finalPricePerPax = Math.round(finalTotal / safeSeats);

  const safeTaxRate = Math.max(0, Number(taxRate) || 0);
  const taxAmount = Math.round((finalTotal * safeTaxRate) / 100);
  const grandTotal = finalTotal + taxAmount;

  const safeDpPercent = paymentTermType === 'DP_REQUIRED'
    ? Math.min(100, Math.max(0, Number(dpPercent) || 0))
    : 0;
  const dpAmount = paymentTermType === 'DP_REQUIRED'
    ? Math.round((grandTotal * safeDpPercent) / 100)
    : 0;
  const remainingAfterDp = Math.max(0, grandTotal - dpAmount);

  const modal = Math.max(0, Number(estimatedTotalModal) || 0);
  const marginBeforeDiscount = initialTotal > 0 ? ((initialTotal - modal) / initialTotal) * 100 : 0;
  const marginAfterDiscount = finalTotal > 0 ? ((finalTotal - modal) / finalTotal) * 100 : 0;

  return {
    basePricePerPax: safeBase,
    seats: safeSeats,
    initialTotal,
    discountMode,
    discountPercent: Number(effectiveDiscountPercent.toFixed(2)),
    totalDiscount,
    additionalFee: safeAdditional,
    finalPricePerPax,
    finalTotal,
    taxRate: safeTaxRate,
    taxAmount,
    grandTotal,
    paymentTermType,
    dpPercent: safeDpPercent,
    dpAmount,
    remainingAfterDp,
    estimatedTotalModal: modal,
    marginBeforeDiscount: Number(marginBeforeDiscount.toFixed(2)),
    marginAfterDiscount: Number(marginAfterDiscount.toFixed(2))
  };
}

/**
 * Normalisasi struktur workflow pada object Booking agar kompatibel dengan data lama
 */
export function ensureBookingWorkflow(booking, fallbackBasePricePerPax = 0) {
  const basePrice = Number(booking.pricing?.basePricePerPax ?? booking.pricePerPax ?? fallbackBasePricePerPax) || 0;
  const seats = Math.max(1, Number(booking.seats) || 1);
  const defaultPricing = calculateCommercialPricing({
    basePricePerPax: basePrice,
    seats,
    discountMode: booking.pricing?.discountMode || 'nominal',
    discountPercent: booking.pricing?.discountPercent || 0,
    discountAmount: booking.pricing?.totalDiscount || 0,
    additionalFee: booking.pricing?.additionalFee || 0,
    estimatedTotalModal: booking.pricing?.estimatedTotalModal || 0,
    paymentTermType: booking.pricing?.paymentTermType || 'CLIENT_APPROVAL',
    dpPercent: booking.pricing?.dpPercent ?? 30,
    taxRate: booking.pricing?.taxRate || 0
  });

  const pricing = {
    ...defaultPricing,
    ...(booking.pricing || {}),
    basePricePerPax: basePrice
  };

  return {
    ...booking,
    pricing,
    discountStatus: booking.discountStatus || 'No Discount',
    discountApproval: booking.discountApproval || null,
    discountHistory: Array.isArray(booking.discountHistory) ? booking.discountHistory : [],
    priceFinalized: Boolean(booking.priceFinalized),
    proforma: booking.proforma || null,
    proformaHistory: Array.isArray(booking.proformaHistory) ? booking.proformaHistory : [],
    salesOrder: booking.salesOrder || null,
    salesOrderId: booking.salesOrderId || booking.salesOrder?.id || null,
    salesInvoiceId: booking.salesInvoiceId || null,
    salesInvoiceNumber: booking.salesInvoiceNumber || '',
    payments: Array.isArray(booking.payments) ? booking.payments : [],
    advancePaidAmount: Number(booking.advancePaidAmount || 0),
    totalPaidAmount: Number(booking.totalPaidAmount || 0),
    paymentStatus: booking.paymentStatus || 'Unpaid',
    completionStatus: booking.completionStatus || 'Not Started',
    completionInfo: booking.completionInfo || null,
    recognizedRevenueAmount: Number(booking.recognizedRevenueAmount || 0),
    revenueJournals: Array.isArray(booking.revenueJournals) ? booking.revenueJournals : []
  };
}

function getCoaName(coaList, code, fallback) {
  return (coaList || []).find(c => c.code === code)?.name || fallback;
}

function buildDocNumber(prefix, existingNumbers = []) {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  const regex = new RegExp(`^${prefix}-${ym}-(\\d+)$`, 'i');
  const maxSeq = existingNumbers.reduce((max, num) => {
    const m = String(num || '').match(regex);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
  return `${prefix}-${ym}-${String(maxSeq + 1).padStart(3, '0')}`;
}

// ==============================================================================
// MODULE 1: COMMERCIAL PRICING & DISCOUNT APPROVAL
// ==============================================================================

export async function saveCommercialPricing(booking, inputPricing, currentUser) {
  const b = ensureBookingWorkflow(booking);
  if (b.status === 'Cancelled') {
    throw new Error('Booking yang sudah dibatalkan tidak dapat diubah harganya.');
  }
  const calc = calculateCommercialPricing({
    ...b.pricing,
    ...inputPricing,
    basePricePerPax: b.pricing.basePricePerPax, // Harga dasar Master Tour tidak boleh berubah oleh diskon
    seats: b.seats
  });

  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Admin';
  const hasDiscount = calc.totalDiscount > 0;

  if (hasDiscount) {
    // Aturan Bisnis 3: Admin tidak boleh menetapkan diskon final tanpa persetujuan Manager
    const approvalMeta = {
      requestedBy: actor,
      requestedAt: nowIso,
      approvedBy: null,
      approvedAt: null,
      rejectionReason: '',
      managerNote: '',
      discountAmount: calc.totalDiscount,
      discountPercent: calc.discountPercent,
      previousPrice: calc.initialTotal,
      finalApprovedPrice: null,
      reason: inputPricing.discountReason || 'Pengajuan diskon komersial'
    };

    const updated = {
      ...b,
      pricing: calc,
      discountStatus: 'Pending Approval',
      discountApproval: approvalMeta,
      discountHistory: [
        {
          id: `dh-${Date.now()}`,
          action: 'REQUESTED',
          status: 'Pending Approval',
          actor,
          timestamp: nowIso,
          discountAmount: calc.totalDiscount,
          discountPercent: calc.discountPercent,
          previousPrice: calc.initialTotal,
          proposedFinalPrice: calc.finalTotal,
          note: approvalMeta.reason
        },
        ...b.discountHistory
      ],
      priceFinalized: false
    };

    const saved = await saveTourBooking(updated);
    await recordAuditLog({
      userId: currentUser?.id || null,
      userName: actor,
      action: 'REQUEST_TOUR_DISCOUNT',
      entityType: 'tour_bookings',
      entityId: saved.id,
      referenceNo: saved.bookingNumber,
      beforeData: { totalAmount: b.totalAmount, discountStatus: b.discountStatus },
      afterData: { proposedTotal: calc.finalTotal, discountAmount: calc.totalDiscount, discountStatus: 'Pending Approval' },
      reason: approvalMeta.reason
    });
    return saved;
  }

  // Tanpa diskon: langsung dapat difinalisasi
  const updated = {
    ...b,
    pricing: calc,
    pricePerPax: calc.finalPricePerPax,
    totalAmount: calc.grandTotal,
    discountStatus: 'No Discount',
    priceFinalized: true
  };
  const saved = await saveTourBooking(updated);
  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'FINALIZE_TOUR_PRICING',
    entityType: 'tour_bookings',
    entityId: saved.id,
    referenceNo: saved.bookingNumber,
    afterData: { finalTotal: calc.finalTotal, grandTotal: calc.grandTotal, paymentTermType: calc.paymentTermType },
    reason: 'Finalisasi harga komersial tanpa diskon'
  });
  return saved;
}

export async function reviewDiscountRequest(booking, { decision, note = '' }, currentUser) {
  const caps = getTravelRoleCapabilities(currentUser);
  if (!caps.canApproveDiscount) {
    throw new Error('Hanya Manager atau Admin yang berwenang menyetujui / menolak pengajuan diskon.');
  }

  const b = ensureBookingWorkflow(booking);
  if (b.discountStatus !== 'Pending Approval') {
    throw new Error('Tidak ada pengajuan diskon berstatus Pending Approval pada booking ini.');
  }

  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Manager';
  const isApproved = decision === 'APPROVE';
  const nextStatus = isApproved
    ? 'Approved'
    : (decision === 'REVISION' ? 'Revision Required' : 'Rejected');

  const approvalMeta = {
    ...(b.discountApproval || {}),
    approvedBy: isApproved ? actor : null,
    approvedAt: isApproved ? nowIso : null,
    reviewedBy: actor,
    reviewedAt: nowIso,
    managerNote: note || '',
    rejectionReason: isApproved ? '' : (note || 'Diskon ditolak oleh Manager'),
    finalApprovedPrice: isApproved ? b.pricing.finalTotal : null
  };

  const updated = {
    ...b,
    discountStatus: nextStatus,
    discountApproval: approvalMeta,
    priceFinalized: isApproved,
    pricePerPax: isApproved ? b.pricing.finalPricePerPax : b.pricePerPax,
    totalAmount: isApproved ? b.pricing.grandTotal : b.totalAmount,
    discountHistory: [
      {
        id: `dh-${Date.now()}`,
        action: isApproved ? 'APPROVED' : (decision === 'REVISION' ? 'REVISION_REQUIRED' : 'REJECTED'),
        status: nextStatus,
        actor,
        timestamp: nowIso,
        discountAmount: b.pricing.totalDiscount,
        previousPrice: b.pricing.initialTotal,
        finalApprovedPrice: isApproved ? b.pricing.finalTotal : null,
        note: note || (isApproved ? 'Disetujui Manager' : 'Ditolak Manager')
      },
      ...b.discountHistory
    ]
  };

  const saved = await saveTourBooking(updated);
  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: isApproved ? 'APPROVE_TOUR_DISCOUNT' : 'REJECT_TOUR_DISCOUNT',
    entityType: 'tour_bookings',
    entityId: saved.id,
    referenceNo: saved.bookingNumber,
    beforeData: { discountStatus: 'Pending Approval' },
    afterData: { discountStatus: nextStatus, finalApprovedPrice: approvalMeta.finalApprovedPrice },
    reason: note || nextStatus
  });
  return saved;
}

// ==============================================================================
// MODULE 2: PROFORMA INVOICE (NON-ACCOUNTING / ZERO JOURNAL)
// ==============================================================================

export async function createOrReviseProformaInvoice(booking, tour, customer = null, options = {}, currentUser = null) {
  const b = ensureBookingWorkflow(booking);
  if (!b.priceFinalized) {
    throw new Error('Harga final belum disetujui. Selesaikan finalisasi harga / persetujuan diskon Manager terlebih dahulu.');
  }
  if (['Pending Approval', 'Rejected', 'Revision Required'].includes(b.discountStatus)) {
    throw new Error(`Diskon berstatus "${b.discountStatus}". Proforma Invoice hanya dapat dibuat setelah diskon disetujui.`);
  }

  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);
  const actor = currentUser?.fullName || 'Admin';
  const prevProforma = b.proforma;
  const revisionNo = prevProforma ? (Number(prevProforma.revisionNo || 1) + 1) : 1;
  const proformaNumber = prevProforma?.proformaNumber
    ? `${prevProforma.proformaNumber.replace(/-R\d+$/, '')}-R${revisionNo}`
    : buildDocNumber('PI', options.existingProformaNumbers || []);

  const proforma = {
    id: prevProforma?.id || `pi-${Date.now()}`,
    proformaNumber,
    revisionNo,
    issueDate: options.issueDate || todayStr,
    validUntil: options.validUntil || todayStr,
    bookingId: b.id,
    bookingNumber: b.bookingNumber,
    tourCode: b.tourCode,
    tourName: tour?.name || b.tourCode,
    departureDate: tour?.departureDate || '',
    returnDate: tour?.returnDate || '',
    customerId: customer?.id || b.customerId || '',
    customerName: customer?.name || b.customerName,
    customerAddress: customer?.address || options.customerAddress || '-',
    seats: b.seats,
    basePricePerPax: b.pricing.basePricePerPax,
    pricePerPax: b.pricing.finalPricePerPax,
    initialTotal: b.pricing.initialTotal,
    discountAmount: b.pricing.totalDiscount,
    additionalFee: b.pricing.additionalFee,
    dpp: b.pricing.finalTotal,
    taxRate: b.pricing.taxRate,
    taxAmount: b.pricing.taxAmount,
    grandTotal: b.pricing.grandTotal,
    paymentTermType: b.pricing.paymentTermType,
    dpPercent: b.pricing.dpPercent,
    dpAmount: b.pricing.dpAmount,
    bankInfo: options.bankInfo || 'Bank Mandiri • 122-00-9988776-5 a/n PT Travel Finance Core',
    notes: options.notes || 'Dokumen ini merupakan PROFORMA INVOICE (penawaran tagihan resmi, bukan faktur pajak & belum membentuk jurnal akuntansi).',
    status: prevProforma ? 'Revised' : 'Issued',
    createdBy: actor,
    createdAt: nowIso
  };

  const updated = {
    ...b,
    customerId: proforma.customerId || b.customerId,
    proforma,
    proformaHistory: [
      {
        proformaNumber: proforma.proformaNumber,
        revisionNo,
        status: proforma.status,
        grandTotal: proforma.grandTotal,
        actor,
        timestamp: nowIso,
        note: options.revisionNote || (prevProforma ? `Revisi ke-${revisionNo}` : 'Penerbitan Proforma Invoice')
      },
      ...b.proformaHistory
    ]
  };

  const saved = await saveTourBooking(updated);
  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: prevProforma ? 'REVISE_PROFORMA_INVOICE' : 'CREATE_PROFORMA_INVOICE',
    entityType: 'tour_bookings',
    entityId: saved.id,
    referenceNo: proforma.proformaNumber,
    afterData: { proformaNumber: proforma.proformaNumber, grandTotal: proforma.grandTotal, status: proforma.status },
    reason: 'Proforma Invoice diterbitkan (tanpa jurnal akuntansi)'
  });
  return saved;
}

export async function updateProformaStatus(booking, newStatus, note = '', currentUser = null) {
  const b = ensureBookingWorkflow(booking);
  if (!b.proforma) {
    throw new Error('Proforma Invoice belum dibuat untuk booking ini.');
  }
  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Admin';

  const updated = {
    ...b,
    proforma: {
      ...b.proforma,
      status: newStatus,
      clientApprovedAt: newStatus === 'Approved by Client' ? nowIso : b.proforma.clientApprovedAt,
      clientDecisionNote: note || b.proforma.clientDecisionNote || ''
    },
    proformaHistory: [
      {
        proformaNumber: b.proforma.proformaNumber,
        revisionNo: b.proforma.revisionNo,
        status: newStatus,
        grandTotal: b.proforma.grandTotal,
        actor,
        timestamp: nowIso,
        note: note || `Status Proforma diubah menjadi ${newStatus}`
      },
      ...b.proformaHistory
    ]
  };

  const saved = await saveTourBooking(updated);
  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'UPDATE_PROFORMA_STATUS',
    entityType: 'tour_bookings',
    entityId: saved.id,
    referenceNo: b.proforma.proformaNumber,
    beforeData: { status: b.proforma.status },
    afterData: { status: newStatus },
    reason: note || `Perubahan status Proforma ke ${newStatus}`
  });
  return saved;
}

// ==============================================================================
// MODULE 3: SALES ORDER & CONVERSION TO SALES (IDEMPOTENT)
// ==============================================================================

export async function convertBookingToSalesOrder(booking, tour, customer = null, options = {}, currentUser = null) {
  const b = ensureBookingWorkflow(booking);
  if (!b.priceFinalized) {
    throw new Error('Harga final belum disetujui.');
  }
  if (!b.proforma || b.proforma.status !== 'Approved by Client') {
    throw new Error('Proforma Invoice harus berstatus "Approved by Client" sebelum konversi ke Sales Order.');
  }

  // Idempotensi: cegah konversi ganda
  if (b.salesOrder && b.salesOrder.status !== 'Cancelled') {
    return { booking: b, salesOrder: b.salesOrder, alreadyConverted: true };
  }

  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Admin';
  const soNumber = buildDocNumber('SO', options.existingSoNumbers || []);

  const salesOrder = {
    id: `so-${Date.now()}`,
    soNumber,
    soDate: nowIso.slice(0, 10),
    bookingId: b.id,
    bookingNumber: b.bookingNumber,
    proformaInvoiceId: b.proforma.id,
    proformaNumber: b.proforma.proformaNumber,
    tourCode: b.tourCode,
    tourName: tour?.name || b.tourCode,
    customerId: customer?.id || b.customerId || '',
    customerName: customer?.name || b.customerName,
    seats: b.seats,
    basePricePerPax: b.pricing.basePricePerPax,
    finalPricePerPax: b.pricing.finalPricePerPax,
    initialTotal: b.pricing.initialTotal,
    discountAmount: b.pricing.totalDiscount,
    additionalFee: b.pricing.additionalFee,
    dpp: b.pricing.finalTotal,
    taxRate: b.pricing.taxRate,
    taxAmount: b.pricing.taxAmount,
    grandTotal: b.pricing.grandTotal,
    paymentTermType: b.pricing.paymentTermType,
    dpAmount: b.pricing.dpAmount,
    status: 'Open',
    createdBy: actor,
    createdAt: nowIso
  };

  const updated = {
    ...b,
    customerId: salesOrder.customerId || b.customerId,
    salesOrder,
    salesOrderId: salesOrder.id
  };

  const saved = await saveTourBooking(updated);
  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'CONVERT_BOOKING_TO_SALES_ORDER',
    entityType: 'tour_bookings',
    entityId: saved.id,
    referenceNo: soNumber,
    afterData: { salesOrderId: salesOrder.id, soNumber, grandTotal: salesOrder.grandTotal },
    reason: `Konversi Booking ${b.bookingNumber} ke Sales Order ${soNumber}`
  });

  return { booking: saved, salesOrder, alreadyConverted: false };
}

// ==============================================================================
// MODULE 4 & 6: SALES INVOICE (DEFERRED REVENUE + ADVANCE ALLOCATION)
// ==============================================================================

export async function issueTourSalesInvoice({
  booking,
  tour,
  customer = null,
  dueDate = '',
  currentUser = null,
  coaList = []
}) {
  const b = ensureBookingWorkflow(booking);
  if (!b.salesOrder || b.salesOrder.status === 'Cancelled') {
    throw new Error('Booking harus dikonversi menjadi Sales Order terlebih dahulu sebelum menerbitkan Sales Invoice.');
  }

  // Idempotensi: cegah invoice ganda untuk booking yang sama
  const existingInvoices = await fetchSalesInvoices();
  const existingActive = existingInvoices.find(
    inv => inv.bookingId === b.id && !['Void', 'Cancelled', 'Dibatalkan'].includes(inv.status)
  );
  if (existingActive) {
    return { booking: b, invoice: existingActive, alreadyIssued: true };
  }

  // Validasi Trigger Penerbitan sesuai Termin Pembayaran (Mekanisme A vs Mekanisme B)
  if (b.pricing.paymentTermType === 'DP_REQUIRED') {
    const requiredDp = Number(b.pricing.dpAmount || 0);
    const verifiedAdvance = Number(b.advancePaidAmount || 0);
    if (requiredDp > 0 && verifiedAdvance < requiredDp) {
      throw new Error(
        `Termin pembayaran mensyaratkan DP sebesar Rp ${requiredDp.toLocaleString('id-ID')} diterima & diverifikasi terlebih dahulu (baru diterima: Rp ${verifiedAdvance.toLocaleString('id-ID')}).`
      );
    }
  } else {
    if (!b.proforma || b.proforma.status !== 'Approved by Client') {
      throw new Error('Proforma Invoice wajib disetujui klien sebelum penerbitan Sales Invoice.');
    }
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const invNumber = buildDocNumber('INV', existingInvoices.map(i => i.invoiceNumber));
  const taxSettings = await fetchTaxSettings();

  const arCode = DEFAULT_TOUR_COA.AR;
  const deferredCode = DEFAULT_TOUR_COA.DEFERRED_REVENUE;
  const ppnOutCode = taxSettings?.ppnKeluaranAccountCode || DEFAULT_TOUR_COA.PPN_OUT;

  const dpp = Number(b.pricing.finalTotal || 0);
  const taxAmount = Number(b.pricing.taxAmount || 0);
  const totalInvoice = dpp + taxAmount;

  // Alokasi Uang Muka Pelanggan yang sudah masuk sebelum Invoice (cegah pencatatan ganda!)
  const advanceAllocated = Math.min(totalInvoice, Number(b.advancePaidAmount || 0));
  const netArToPost = Math.max(0, totalInvoice - advanceAllocated);
  const netDeferredToPost = Math.max(0, dpp - Math.min(dpp, advanceAllocated));
  const netTaxToPost = Math.max(0, netArToPost - netDeferredToPost);

  // Bentuk jurnal pengakuan Piutang & Pendapatan Diterima di Muka (BUKAN Pendapatan langsung!)
  let journal = null;
  if (netArToPost > 0) {
    const lines = [
      {
        accountCode: arCode,
        accountName: getCoaName(coaList, arCode, 'Piutang Usaha (Customer)'),
        description: `Piutang Tour ${b.tourCode} (${invNumber}) — ${b.customerName}`,
        debit: netArToPost,
        credit: 0
      }
    ];

    if (netDeferredToPost > 0) {
      lines.push({
        accountCode: deferredCode,
        accountName: getCoaName(coaList, deferredCode, 'Uang Muka Customer (Pendapatan Diterima Dimuka)'),
        description: `Kewajiban Kontrak / Pendapatan Diterima Dimuka ${b.tourCode} (${invNumber})`,
        debit: 0,
        credit: netDeferredToPost
      });
    }

    if (netTaxToPost > 0) {
      lines.push({
        accountCode: ppnOutCode,
        accountName: getCoaName(coaList, ppnOutCode, 'Hutang PPN'),
        description: `PPN Keluaran (${b.pricing.taxRate}%) atas ${invNumber}`,
        debit: 0,
        credit: netTaxToPost
      });
    }

    journal = await saveJournalEntry({
      entryDate: todayStr,
      journalType: 'Jurnal Penjualan',
      sourceModule: 'Penjualan',
      sourceType: 'TOUR_SALES_INVOICE',
      sourceId: b.id,
      referenceId: b.id,
      referenceNo: invNumber,
      tourCode: b.tourCode,
      vendorOrCustomer: b.customerName,
      department: 'Marketing & Sales',
      description: `Sales Invoice Tour ${invNumber} (${b.tourCode}) — Kewajiban Kontrak / Pendapatan Diterima Dimuka`,
      status: 'Posted',
      lines
    }, { idempotent: true, currentUser, validate: true, coaList });
  }

  const initialPaid = advanceAllocated;
  const remainingAmount = Math.max(0, totalInvoice - initialPaid);
  const invStatus = remainingAmount === 0
    ? 'Lunas'
    : (initialPaid > 0 ? 'Sebagian Dibayar' : 'Issued');

  // Simpan ke modul existing sales_invoices (postNow: false karena jurnal deferred revenue sudah diposting di atas)
  const savedInvoice = await saveSalesInvoice({
    invoiceNumber: invNumber,
    invoiceDate: todayStr,
    dueDate: dueDate || todayStr,
    customerId: customer?.id || b.customerId || '',
    customerName: customer?.name || b.customerName,
    title: `Paket Tour ${tour?.name || b.tourCode} (${b.seats} Pax) — ${b.bookingNumber}`,
    department: 'Marketing & Sales',
    tourCode: b.tourCode,
    bookingId: b.id,
    bookingNumber: b.bookingNumber,
    salesOrderId: b.salesOrder.id,
    soNumber: b.salesOrder.soNumber,
    subtotal: b.pricing.initialTotal + b.pricing.additionalFee,
    discount: b.pricing.totalDiscount,
    dpp,
    ppnRate: b.pricing.taxRate,
    ppnAmount: taxAmount,
    totalAmount: totalInvoice,
    paidAmount: initialPaid,
    remainingAmount,
    advanceAllocated,
    deferRevenue: true,
    deferredRevenueAmount: dpp,
    paymentTermType: b.pricing.paymentTermType,
    status: invStatus,
    arAccountCode: arCode,
    salesAccountCode: deferredCode,
    journalEntryId: journal?.id || null,
    journalEntryNumber: journal?.entryNumber || '',
    items: [
      {
        description: `${tour?.name || b.tourCode} (${b.seats} Pax)`,
        qty: b.seats,
        unit: 'Pax',
        unitPrice: b.pricing.finalPricePerPax,
        subtotal: dpp
      }
    ],
    paymentHistory: (b.payments || []).filter(p => p.paymentType !== 'Refund')
  }, { postNow: false, currentUser, coaList });

  const updatedBooking = await saveTourBooking({
    ...b,
    salesInvoiceId: savedInvoice.id,
    salesInvoiceNumber: savedInvoice.invoiceNumber,
    totalPaidAmount: initialPaid,
    paymentStatus: remainingAmount === 0 ? 'Paid' : (initialPaid > 0 ? 'Partially Paid' : 'Unpaid')
  });

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Sistem',
    action: 'ISSUE_TOUR_SALES_INVOICE',
    entityType: 'sales_invoices',
    entityId: savedInvoice.id,
    referenceNo: savedInvoice.invoiceNumber,
    afterData: {
      bookingId: b.id,
      tourCode: b.tourCode,
      totalInvoice,
      advanceAllocated,
      remainingAmount,
      journalEntryId: journal?.id || null
    },
    reason: `Penerbitan Sales Invoice Tour ${savedInvoice.invoiceNumber} (Deferred Revenue)`
  });

  return { booking: updatedBooking, invoice: savedInvoice, journal, alreadyIssued: false };
}

// ==============================================================================
// MODULE 5 & 6: PAYMENT & ACCOUNT RECEIVABLE (DP / CICILAN / PELUNASAN / REFUND)
// ==============================================================================

export async function recordTourPayment({
  booking,
  invoice = null,
  amount = 0,
  paymentDate = '',
  paymentType = 'DP', // 'DP' | 'Cicilan' | 'Pelunasan' | 'Pembayaran Sebagian' | 'Refund'
  paymentMethod = 'Transfer Bank',
  accountCode = DEFAULT_TOUR_COA.BANK,
  proofRef = '',
  notes = '',
  currentUser = null,
  coaList = []
}) {
  const b = ensureBookingWorkflow(booking);
  const payAmount = Number(amount) || 0;
  if (payAmount <= 0) {
    throw new Error('Nominal pembayaran harus lebih besar dari 0.');
  }

  // Idempotensi: cegah duplikasi pembayaran berdasarkan proofRef yang sama
  if (proofRef && (b.payments || []).some(p => p.proofRef === proofRef && p.paymentType === paymentType)) {
    throw new Error(`Pembayaran dengan referensi bukti "${proofRef}" sudah tercatat sebelumnya.`);
  }

  const payDate = paymentDate || new Date().toISOString().slice(0, 10);
  const paymentId = `pay-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const isRefund = paymentType === 'Refund';
  const hasInvoice = Boolean(invoice && invoice.id && !['Void', 'Cancelled', 'Dibatalkan'].includes(invoice.status));

  let lines = [];
  let journalDesc = '';
  let creditAccountCode = DEFAULT_TOUR_COA.DEFERRED_REVENUE;

  if (isRefund) {
    // Refund ke customer: Debit Uang Muka Customer / Piutang, Kredit Kas/Bank
    lines = [
      {
        accountCode: DEFAULT_TOUR_COA.DEFERRED_REVENUE,
        accountName: getCoaName(coaList, DEFAULT_TOUR_COA.DEFERRED_REVENUE, 'Uang Muka Customer (Pendapatan Diterima Dimuka)'),
        description: `Pengembalian Dana (Refund) ${b.bookingNumber} — ${b.customerName}`,
        debit: payAmount,
        credit: 0
      },
      {
        accountCode,
        accountName: getCoaName(coaList, accountCode, 'Bank'),
        description: `Pengeluaran Kas/Bank Refund ${b.bookingNumber}`,
        debit: 0,
        credit: payAmount
      }
    ];
    journalDesc = `Refund Customer Tour ${b.tourCode} (${b.bookingNumber}) — ${b.customerName}`;
  } else if (hasInvoice) {
    // Pembayaran SETELAH Invoice diterbitkan: Debit Bank/Kas, Kredit Piutang Usaha
    const remainingAr = Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.paidAmount || 0));
    if (payAmount > remainingAr + 0.01) {
      throw new Error(`Nominal pembayaran (Rp ${payAmount.toLocaleString('id-ID')}) melebihi sisa piutang (Rp ${remainingAr.toLocaleString('id-ID')}).`);
    }
    creditAccountCode = invoice.arAccountCode || DEFAULT_TOUR_COA.AR;
    lines = [
      {
        accountCode,
        accountName: getCoaName(coaList, accountCode, 'Bank'),
        description: `Penerimaan ${paymentType} atas ${invoice.invoiceNumber} (${b.customerName})`,
        debit: payAmount,
        credit: 0
      },
      {
        accountCode: creditAccountCode,
        accountName: getCoaName(coaList, creditAccountCode, 'Piutang Usaha (Customer)'),
        description: `Pelunasan Piutang ${invoice.invoiceNumber} — ${b.customerName}`,
        debit: 0,
        credit: payAmount
      }
    ];
    journalDesc = `Penerimaan ${paymentType} Invoice ${invoice.invoiceNumber} (${b.tourCode}) — ${b.customerName}`;
  } else {
    // Pembayaran SEBELUM Invoice diterbitkan: Debit Bank/Kas, Kredit Uang Muka Pelanggan (2-1003)
    creditAccountCode = DEFAULT_TOUR_COA.DEFERRED_REVENUE;
    lines = [
      {
        accountCode,
        accountName: getCoaName(coaList, accountCode, 'Bank'),
        description: `Penerimaan Uang Muka (${paymentType}) ${b.bookingNumber} — ${b.customerName}`,
        debit: payAmount,
        credit: 0
      },
      {
        accountCode: creditAccountCode,
        accountName: getCoaName(coaList, creditAccountCode, 'Uang Muka Customer (Pendapatan Diterima Dimuka)'),
        description: `Uang Muka Pelanggan ${b.tourCode} (${b.bookingNumber})`,
        debit: 0,
        credit: payAmount
      }
    ];
    journalDesc = `Uang Muka Pelanggan (${paymentType}) ${b.bookingNumber} (${b.tourCode}) — ${b.customerName}`;
  }

  const journal = await saveJournalEntry({
    entryDate: payDate,
    journalType: isRefund ? 'Jurnal Pengeluaran Kas' : 'Jurnal Penerimaan Kas',
    sourceModule: 'Kas & Bank',
    sourceType: isRefund ? 'TOUR_REFUND' : 'TOUR_PAYMENT',
    sourceId: paymentId,
    referenceId: hasInvoice ? invoice.id : b.id,
    referenceNo: proofRef || (hasInvoice ? `PAY-${invoice.invoiceNumber}` : `DP-${b.bookingNumber}`),
    tourCode: b.tourCode,
    vendorOrCustomer: b.customerName,
    department: 'Finance & Accounting',
    description: journalDesc,
    status: 'Posted',
    lines
  }, { currentUser, validate: true, coaList });

  const paymentRecord = {
    id: paymentId,
    paymentDate: payDate,
    customerId: b.customerId || '',
    customerName: b.customerName,
    bookingId: b.id,
    invoiceId: hasInvoice ? invoice.id : null,
    invoiceNumber: hasInvoice ? invoice.invoiceNumber : '',
    paymentType,
    amount: payAmount,
    paymentMethod,
    accountCode,
    proofRef: proofRef || journal.entryNumber,
    verificationStatus: 'Verified',
    verifiedBy: currentUser?.fullName || 'Finance',
    verifiedAt: new Date().toISOString(),
    journalEntryId: journal.id,
    journalEntryNumber: journal.entryNumber,
    notes
  };

  const nextPayments = [paymentRecord, ...(b.payments || [])];
  const nextAdvance = !hasInvoice
    ? Math.max(0, Number(b.advancePaidAmount || 0) + (isRefund ? -payAmount : payAmount))
    : Number(b.advancePaidAmount || 0);
  const nextTotalPaid = Math.max(0, Number(b.totalPaidAmount || 0) + (isRefund ? -payAmount : payAmount));

  let updatedInvoice = invoice;
  if (hasInvoice && !isRefund) {
    const newInvPaid = Number(invoice.paidAmount || 0) + payAmount;
    const newInvRemaining = Math.max(0, Number(invoice.totalAmount || 0) - newInvPaid);
    const newInvStatus = newInvRemaining <= 0.01 ? 'Lunas' : 'Sebagian Dibayar';

    updatedInvoice = await saveSalesInvoice({
      ...invoice,
      paidAmount: newInvPaid,
      remainingAmount: newInvRemaining,
      status: newInvStatus,
      paymentHistory: [paymentRecord, ...(invoice.paymentHistory || [])]
    }, { postNow: false, currentUser, coaList });
  }

  const grandTotal = Number(invoice?.totalAmount || b.pricing?.grandTotal || b.totalAmount || 0);
  const nextPaymentStatus = isRefund && nextTotalPaid === 0
    ? 'Refunded'
    : (grandTotal > 0 && nextTotalPaid >= grandTotal - 0.01
      ? 'Paid'
      : (nextTotalPaid > 0 ? 'Partially Paid' : 'Unpaid'));

  const updatedBooking = await saveTourBooking({
    ...b,
    payments: nextPayments,
    advancePaidAmount: nextAdvance,
    totalPaidAmount: nextTotalPaid,
    paymentStatus: nextPaymentStatus
  });

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Finance',
    action: isRefund ? 'TOUR_PAYMENT_REFUND' : 'RECORD_TOUR_PAYMENT',
    entityType: 'tour_bookings',
    entityId: b.id,
    referenceNo: paymentRecord.proofRef,
    afterData: { paymentId, paymentType, amount: payAmount, journalEntryId: journal.id, paymentStatus: nextPaymentStatus },
    reason: journalDesc
  });

  return { booking: updatedBooking, invoice: updatedInvoice, payment: paymentRecord, journal };
}

// ==============================================================================
// MODULE 7: TOUR COMPLETION VERIFICATION & REVENUE RECOGNITION
// ==============================================================================

export async function verifyCompletionAndRecognizeRevenue({
  tour,
  booking,
  invoice = null,
  completionDate = '',
  recognitionPercent = 100, // 100 = penuh, <100 = pengakuan bertahap sesuai kewajiban layanan
  verificationNote = '',
  currentUser = null,
  coaList = []
}) {
  const caps = getTravelRoleCapabilities(currentUser);
  if (!caps.canVerifyCompletion && !caps.canRecognizeRevenue) {
    throw new Error('Anda tidak memiliki wewenang untuk memverifikasi penyelesaian tour & mengakui pendapatan.');
  }

  const b = ensureBookingWorkflow(booking);
  if (b.status === 'Cancelled') {
    throw new Error('Booking yang dibatalkan tidak dapat diakui pendapatannya.');
  }

  // Total kewajiban kontrak yang dapat diakui (dari deferredRevenueAmount / DPP invoice / harga final kontrak, BUKAN termasuk PPN)
  // Gunakan fallback nilai > 0 karena kolom deferred_revenue_amount di DB bisa bernilai 0 (default)
  const contractValue =
    Number(invoice?.deferredRevenueAmount || 0) ||
    Number(invoice?.dpp || 0) ||
    Number(invoice?.subtotal || 0) ||
    Number(b.pricing?.finalTotal || 0) ||
    Number(b.totalAmount || 0) ||
    Number(invoice?.totalAmount || 0);
  if (contractValue <= 0) {
    throw new Error('Nilai kontrak / Kewajiban Kontrak belum tersedia untuk pengakuan pendapatan.');
  }

  // Pastikan memang ada Kewajiban Kontrak (sudah di-invoice atau sudah ada uang muka)
  const hasContractLiability = Boolean(invoice?.id || b.salesInvoiceId || b.advancePaidAmount > 0);
  if (!hasContractLiability) {
    throw new Error('Belum ada Sales Invoice atau Uang Muka pada booking ini. Terbitkan invoice terlebih dahulu sebelum mengakui pendapatan.');
  }

  const alreadyRecognized = Number(b.recognizedRevenueAmount || 0);
  const remainingUnrecognized = Math.max(0, contractValue - alreadyRecognized);

  // Idempotensi: cegah pengakuan pendapatan ganda
  if (remainingUnrecognized <= 0.01) {
    return {
      booking: b,
      journal: null,
      recognizedNow: 0,
      alreadyFullyRecognized: true
    };
  }

  const pct = Math.min(100, Math.max(1, Number(recognitionPercent) || 100));
  const targetCumulative = Math.round((contractValue * pct) / 100);
  const amountToRecognize = Math.min(remainingUnrecognized, Math.max(0, targetCumulative - alreadyRecognized));
  if (amountToRecognize <= 0) {
    throw new Error(`Persentase pengakuan (${pct}%) tidak melebihi pendapatan yang sudah diakui sebelumnya.`);
  }

  const compDate = completionDate || new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Accounting';

  const deferredCode = DEFAULT_TOUR_COA.DEFERRED_REVENUE;
  const revenueCode = DEFAULT_TOUR_COA.TOUR_REVENUE;

  // Jurnal Pengakuan Pendapatan (PSAK 72): Debit Pendapatan Diterima di Muka, Kredit Pendapatan Paket Tour
  const journal = await saveJournalEntry({
    entryDate: compDate,
    journalType: 'Jurnal Penyesuaian',
    sourceModule: 'Pengakuan Pendapatan Tour',
    sourceType: 'TOUR_REVENUE_RECOGNITION',
    sourceId: `${b.id}-rev-${pct}`,
    referenceId: `${b.id}-rev-${pct}`,
    referenceNo: `REV-TOUR-${b.bookingNumber}`,
    tourCode: b.tourCode,
    vendorOrCustomer: b.customerName,
    department: 'Finance & Accounting',
    description: `Pengakuan Pendapatan Jasa Tour ${b.tourCode} (${b.bookingNumber}) — ${pct}% layanan selesai`,
    status: 'Posted',
    lines: [
      {
        accountCode: deferredCode,
        accountName: getCoaName(coaList, deferredCode, 'Uang Muka Customer (Pendapatan Diterima Dimuka)'),
        description: `Pengakuan Kewajiban Kontrak Tour ${b.tourCode} (${b.bookingNumber})`,
        debit: amountToRecognize,
        credit: 0
      },
      {
        accountCode: revenueCode,
        accountName: getCoaName(coaList, revenueCode, 'Pendapatan Paket Tour'),
        description: `Pendapatan Jasa Tour ${tour?.name || b.tourCode} (${b.seats} Pax)`,
        debit: 0,
        credit: amountToRecognize
      }
    ]
  }, { idempotent: true, currentUser, validate: true, coaList });

  const nextRecognized = alreadyRecognized + amountToRecognize;
  const isFullyRecognized = nextRecognized >= contractValue - 0.01;
  const nextCompletionStatus = isFullyRecognized ? 'Completed' : 'In Progress';

  const updatedBooking = await saveTourBooking({
    ...b,
    completionStatus: nextCompletionStatus,
    recognizedRevenueAmount: nextRecognized,
    completionInfo: {
      completedBy: actor,
      completedAt: compDate,
      verifiedBy: actor,
      verifiedAt: nowIso,
      verificationNote: verificationNote || 'Layanan tour telah selesai dilaksanakan dan diverifikasi',
      revenueJournalId: journal.id,
      revenueJournalNumber: journal.entryNumber,
      recognitionPercent: pct
    },
    revenueJournals: [
      ...(b.revenueJournals || []),
      {
        journalId: journal.id,
        entryNumber: journal.entryNumber,
        amount: amountToRecognize,
        percent: pct,
        date: compDate,
        verifiedBy: actor
      }
    ]
  });

  if (tour && isFullyRecognized && tour.status !== 'Completed' && tour.status !== 'Closed') {
    await saveTour({ ...tour, status: 'Completed' });
  }

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'RECOGNIZE_TOUR_REVENUE',
    entityType: 'tour_bookings',
    entityId: b.id,
    referenceNo: journal.entryNumber,
    afterData: {
      bookingId: b.id,
      tourCode: b.tourCode,
      recognizedNow: amountToRecognize,
      cumulativeRecognized: nextRecognized,
      completionStatus: nextCompletionStatus,
      revenueJournalId: journal.id
    },
    reason: verificationNote || `Pengakuan pendapatan tour ${b.tourCode}`
  });

  return {
    booking: updatedBooking,
    journal,
    recognizedNow: amountToRecognize,
    alreadyFullyRecognized: false
  };
}

// ==============================================================================
// MODULE 8: TOUR CLOSING & ACTUAL PROFITABILITY
// ==============================================================================

export function computeTourClosingProfitability({
  tour,
  budget = null,
  bookings = [],
  purchaseRequests = []
}) {
  const code = tour?.tourCode || '';
  const tourBookings = (bookings || []).filter(b => b.tourCode === code && b.status !== 'Cancelled');
  const activePax = tourBookings.reduce((s, b) => s + (Number(b.seats) || 0), 0);

  // 1. Budget Costing (estimasi acuan)
  const budgetCalc = budget
    ? calculateBudgetSummary(budget.lines || [], activePax || budget.paxCount || tour?.quota || 1, budget.targetMarginPercent || 25)
    : { totalBudgetCost: 0, modalPerPax: 0, sellingPricePerPax: 0 };

  // 2. Actual HPP / Cost (WAJIB dari transaksi pembelian/pengajuan aktual yang valid, BUKAN Budget Costing)
  const validPRs = (purchaseRequests || []).filter(
    pr => pr.tourCode === code && ['Disetujui', 'Disetujui - Belum Dibayar', 'Sebagian Dibayar', 'Dibayar Sebagian', 'Lunas'].includes(pr.status)
  );
  const actualHpp = validPRs.reduce((s, pr) => s + (Number(pr.dpp) || Number(pr.subtotal) || 0), 0);

  // 3. Penjualan Final, Diskon, dan Pendapatan Diakui
  const initialSalesTotal = tourBookings.reduce((s, b) => {
    const nb = ensureBookingWorkflow(b);
    return s + Number(nb.pricing.initialTotal || 0);
  }, 0);
  const totalDiscount = tourBookings.reduce((s, b) => {
    const nb = ensureBookingWorkflow(b);
    return s + Number(nb.pricing.totalDiscount || 0);
  }, 0);
  const finalSalesTotal = tourBookings.reduce((s, b) => {
    const nb = ensureBookingWorkflow(b);
    return s + Number(nb.pricing.finalTotal || 0);
  }, 0);
  const recognizedRevenue = tourBookings.reduce((s, b) => s + (Number(b.recognizedRevenueAmount) || 0), 0);
  const totalCollected = tourBookings.reduce((s, b) => s + (Number(b.totalPaidAmount) || 0), 0);

  // 4. Profitabilitas Aktual
  const actualGrossProfit = recognizedRevenue - actualHpp;
  const actualGrossProfitMargin = recognizedRevenue > 0
    ? (actualGrossProfit / recognizedRevenue) * 100
    : 0;

  // 5. Varians & Margin
  const costVariance = actualHpp - budgetCalc.totalBudgetCost; // positif = over budget, negatif = hemat
  const revenueVariance = recognizedRevenue - finalSalesTotal;
  const marginBeforeDiscount = initialSalesTotal > 0
    ? ((initialSalesTotal - budgetCalc.totalBudgetCost) / initialSalesTotal) * 100
    : 0;
  const marginAfterDiscount = finalSalesTotal > 0
    ? ((finalSalesTotal - budgetCalc.totalBudgetCost) / finalSalesTotal) * 100
    : 0;

  return {
    tourCode: code,
    tourName: tour?.name || code,
    activePax,
    budgetCost: budgetCalc.totalBudgetCost,
    actualHpp,
    costVariance,
    initialSalesTotal,
    totalDiscount,
    finalSalesTotal,
    recognizedRevenue,
    revenueVariance,
    totalCollected,
    actualGrossProfit,
    actualGrossProfitMargin: Number(actualGrossProfitMargin.toFixed(2)),
    marginBeforeDiscount: Number(marginBeforeDiscount.toFixed(2)),
    marginAfterDiscount: Number(marginAfterDiscount.toFixed(2)),
    validPurchaseCount: validPRs.length,
    isClosed: tour?.status === 'Closed'
  };
}

export async function closeTourProject({ tour, bookings = [], currentUser = null }) {
  const caps = getTravelRoleCapabilities(currentUser);
  if (!caps.canCloseTour) {
    throw new Error('Anda tidak memiliki wewenang untuk melakukan Tour Closing.');
  }

  const tourBookings = (bookings || []).filter(b => b.tourCode === tour.tourCode && b.status !== 'Cancelled');
  // Validasi: cegah Close Tour Project jika masih ada booking ber-invoice/DP yang pendapatannya belum diakui
  const unrecognizedBookings = tourBookings.filter(bk => {
    const nb = ensureBookingWorkflow(bk);
    const hasLiability = Boolean(nb.salesInvoiceId || Number(nb.advancePaidAmount || 0) > 0 || Number(nb.totalPaidAmount || 0) > 0);
    const contractVal = Number(nb.pricing.finalTotal || 0);
    const recognized = Number(nb.recognizedRevenueAmount || 0);
    return hasLiability && contractVal > 0 && recognized < contractVal - 0.01;
  });
  if (unrecognizedBookings.length > 0) {
    const listStr = unrecognizedBookings.map(bk => `${bk.bookingNumber} (${bk.customerName})`).join(', ');
    throw new Error(
      `Tidak dapat melakukan Close Tour Project karena masih ada ${unrecognizedBookings.length} booking yang pendapatannya belum diakui (PSAK 72): ${listStr}. Silakan selesaikan tab "Booking Peserta → 5. Completion & Revenue → Verifikasi & Akui Pendapatan" terlebih dahulu.`
    );
  }

  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Accounting';
  const updatedTour = await saveTour({
    ...tour,
    status: 'Closed',
    closedBy: actor,
    closedAt: nowIso
  });

  for (const bk of tourBookings) {
    await saveTourBooking({
      ...ensureBookingWorkflow(bk),
      completionStatus: 'Closed'
    });
  }

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'CLOSE_TOUR_PROJECT',
    entityType: 'tours',
    entityId: tour.id,
    referenceNo: tour.tourCode,
    afterData: { status: 'Closed', closedBy: actor, closedAt: nowIso },
    reason: `Tour Closing untuk ${tour.tourCode}`
  });

  return updatedTour;
}

// ==============================================================================
// MODULE K: CANCELLATION & CORRECTION (TANPA PENGHILANGAN HISTORI)
// ==============================================================================

export async function cancelBookingWorkflow({
  booking,
  invoice = null,
  reason = 'Pembatalan booking oleh pengguna',
  refundAccountCode = DEFAULT_TOUR_COA.BANK,
  currentUser = null,
  coaList = []
}) {
  const b = ensureBookingWorkflow(booking);
  if (b.status === 'Cancelled') {
    return { booking: b, alreadyCancelled: true, reversedJournalIds: [] };
  }

  const actor = currentUser?.fullName || 'Admin';
  const allJournals = await fetchJournalEntries();
  const reversedJournalIds = [];

  // 1. Jika pendapatan sudah diakui -> reverse jurnal pengakuan pendapatan
  for (const rj of b.revenueJournals || []) {
    const jObj = allJournals.find(j => j.id === rj.journalId && j.status === 'Posted');
    if (jObj) {
      const rev = await reverseJournalEntry(jObj, `Koreksi pembatalan tour ${b.bookingNumber}: ${reason}`, currentUser, { skipSourceSync: true });
      reversedJournalIds.push(rev.id);
    }
  }

  // 2. Jika Sales Invoice sudah diterbitkan -> reverse jurnal invoice & tandai Void/Cancelled
  let cancelledInvoice = invoice;
  if (invoice && invoice.id && !['Void', 'Cancelled', 'Dibatalkan'].includes(invoice.status)) {
    if (invoice.journalEntryId) {
      const invJournal = allJournals.find(j => j.id === invoice.journalEntryId && j.status === 'Posted');
      if (invJournal) {
        const rev = await reverseJournalEntry(invJournal, `Void Invoice ${invoice.invoiceNumber}: ${reason}`, currentUser, { skipSourceSync: true });
        reversedJournalIds.push(rev.id);
      }
    }
    cancelledInvoice = await saveSalesInvoice({
      ...invoice,
      status: 'Void/Cancelled',
      remainingAmount: 0
    }, { postNow: false, currentUser, coaList });
  }

  // 3. Jika sudah ada pembayaran masuk -> buat jurnal Refund agar kas & uang muka kembali netral
  const totalPaid = Number(b.totalPaidAmount || 0);
  if (totalPaid > 0) {
    const refundRes = await recordTourPayment({
      booking: b,
      invoice: null,
      amount: totalPaid,
      paymentType: 'Refund',
      accountCode: refundAccountCode,
      notes: `Refund otomatis pembatalan ${b.bookingNumber}: ${reason}`,
      currentUser,
      coaList
    });
    if (refundRes.journal) reversedJournalIds.push(refundRes.journal.id);
  }

  // 4. Update Sales Order & Proforma & Booking ke status Cancelled (histori tetap utuh!)
  const updatedBooking = await saveTourBooking({
    ...b,
    status: 'Cancelled',
    proforma: b.proforma ? { ...b.proforma, status: 'Cancelled' } : null,
    salesOrder: b.salesOrder ? { ...b.salesOrder, status: 'Cancelled' } : null,
    paymentStatus: totalPaid > 0 ? 'Refunded' : b.paymentStatus,
    totalPaidAmount: 0,
    advancePaidAmount: 0,
    recognizedRevenueAmount: 0,
    cancellationInfo: {
      cancelledBy: actor,
      cancelledAt: new Date().toISOString(),
      reason,
      reversedJournalIds
    }
  });

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'CANCEL_TOUR_BOOKING',
    entityType: 'tour_bookings',
    entityId: b.id,
    referenceNo: b.bookingNumber,
    beforeData: { status: b.status, totalPaid },
    afterData: { status: 'Cancelled', reversedJournalCount: reversedJournalIds.length },
    reason
  });

  return {
    booking: updatedBooking,
    invoice: cancelledInvoice,
    alreadyCancelled: false,
    reversedJournalIds
  };
}
