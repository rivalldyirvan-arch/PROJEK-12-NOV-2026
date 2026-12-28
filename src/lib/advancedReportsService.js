/**
 * Advanced Financial & Operational Reports Engine [B.7]
 * 1. Aging Piutang & Hutang (0–30, 31–60, 61–90, >90 hari)
 * 2. Outstanding per Booking
 * 3. Saldo Uang Muka Pelanggan & Titipan Supplier
 * 4. Laba Rugi per Segmen (Tour / Retail-FIT / Agen / Principal)
 */

function daysBetween(fromDateStr, toDateStr) {
  if (!fromDateStr || !toDateStr) return 0;
  const a = new Date(fromDateStr + 'T00:00:00Z');
  const b = new Date(toDateStr + 'T00:00:00Z');
  return Math.max(0, Math.floor((b - a) / (1000 * 60 * 60 * 24)));
}

/**
 * Aging bucket untuk piutang (salesInvoices) atau hutang (purchaseRequests).
 */
export function buildAgingReport({ items = [], asOfDate = new Date().toISOString().slice(0, 10), type = 'AR' }) {
  const buckets = {
    current: 0, // belum jatuh tempo
    d1_30: 0,
    d31_60: 0,
    d61_90: 0,
    d90_plus: 0,
    total: 0
  };
  const rows = [];

  for (const item of items) {
    const status = String(item.status || '');
    if (['Lunas', 'Draft', 'Dibatalkan', 'Void', 'Ditolak'].includes(status)) continue;

    const total = Number(type === 'AP' ? (item.totalPayable ?? item.totalAmount ?? 0) : (item.totalAmount ?? item.grandTotal ?? 0));
    const paid = Number(item.paidAmount || 0);
    const remaining = Math.max(0, Math.round(total - paid));
    if (remaining <= 0) continue;

    const dueDate = item.dueDate || item.requestDate || item.invoiceDate || asOfDate;
    const overdueDays = dueDate < asOfDate ? daysBetween(dueDate, asOfDate) : 0;

    let bucket = 'current';
    if (overdueDays > 90) bucket = 'd90_plus';
    else if (overdueDays > 60) bucket = 'd61_90';
    else if (overdueDays > 30) bucket = 'd31_60';
    else if (overdueDays > 0) bucket = 'd1_30';

    buckets[bucket] += remaining;
    buckets.total += remaining;
    rows.push({
      id: item.id,
      docNumber: item.invoiceNumber || item.requestNumber || '-',
      partnerName: item.customerName || item.vendorName || '-',
      dueDate,
      overdueDays,
      bucket,
      remaining
    });
  }

  return { type, asOfDate, buckets, rows };
}

/**
 * Ringkasan outstanding per booking tour.
 */
export function buildBookingOutstandingReport({ bookings = [] }) {
  let totalContract = 0;
  let totalPaid = 0;
  let totalOutstanding = 0;

  const rows = (bookings || [])
    .filter((b) => b.status !== 'Cancelled')
    .map((b) => {
      const contract = Math.round(Number(b.pricing?.finalTotal ?? b.totalAmount ?? b.finalTotalPrice ?? 0));
      const paid = Math.round(Number(b.paidAmount ?? b.advancePaidAmount ?? 0));
      const outstanding = Math.max(0, contract - paid);
      totalContract += contract;
      totalPaid += paid;
      totalOutstanding += outstanding;
      return {
        bookingId: b.id,
        bookingNumber: b.bookingNumber || b.id,
        tourCode: b.tourCode || '-',
        customerName: b.customerName || '-',
        contract,
        paid,
        outstanding,
        revenueModel: b.revenueModel || 'Agen'
      };
    });

  return { rows, totalContract, totalPaid, totalOutstanding };
}

/**
 * Ringkasan saldo Uang Muka Pelanggan & Titipan Supplier.
 */
export function buildEscrowAndAdvanceSummary({ invoices = [], bookings = [] }) {
  const customerAdvanceBalance = (bookings || [])
    .filter((b) => b.status !== 'Cancelled' && b.completionStatus !== 'Completed')
    .reduce((s, b) => s + Math.max(0, Math.round(Number(b.advancePaidAmount || 0) - Number(b.recognizedRevenueAmount || 0))), 0);

  const supplierEscrowBalance = (invoices || [])
    .filter((i) => !['Draft', 'Dibatalkan', 'Void'].includes(i.status) && i.revenueModel === 'Agen')
    .reduce((s, i) => s + Math.max(0, Math.round(Number(i.supplierPortionAmount || 0))), 0);

  return { customerAdvanceBalance, supplierEscrowBalance };
}

/**
 * Laba Rugi ringkas per segmen (berdasarkan revenueModel / segment label).
 */
export function buildSegmentProfitabilityReport({ entries = [] }) {
  const segments = new Map();
  for (const e of entries) {
    const key = e.segment || e.revenueModel || 'Umum';
    const prev = segments.get(key) || { segment: key, revenue: 0, cost: 0, grossProfit: 0 };
    prev.revenue += Math.round(Number(e.revenue || 0));
    prev.cost += Math.round(Number(e.cost || 0));
    prev.grossProfit = prev.revenue - prev.cost;
    segments.set(key, prev);
  }
  return Array.from(segments.values()).map((s) => ({
    ...s,
    marginPercent: s.revenue > 0 ? Number(((s.grossProfit / s.revenue) * 100).toFixed(2)) : 0
  }));
}

