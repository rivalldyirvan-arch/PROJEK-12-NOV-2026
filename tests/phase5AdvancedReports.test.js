import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgingReport,
  buildBookingOutstandingReport,
  buildEscrowAndAdvanceSummary,
  buildSegmentProfitabilityReport
} from '../src/lib/advancedReportsService.js';

describe('Fase 5 (B.7) — Laporan Lanjutan (Aging, Outstanding Booking, Uang Muka & Segmen)', () => {
  it('1. Aging Piutang mengelompokkan current, 1-30, 31-60, 61-90, dan >90 hari secara akurat', () => {
    const rep = buildAgingReport({
      type: 'AR',
      asOfDate: '2026-12-28',
      items: [
        { id: '1', invoiceNumber: 'INV-1', dueDate: '2027-01-05', totalAmount: 1000000, paidAmount: 0, status: 'Belum Dibayar' },
        { id: '2', invoiceNumber: 'INV-2', dueDate: '2026-12-10', totalAmount: 2000000, paidAmount: 500000, status: 'Dibayar Sebagian' },
        { id: '3', invoiceNumber: 'INV-3', dueDate: '2026-11-10', totalAmount: 3000000, paidAmount: 0, status: 'Belum Dibayar' },
        { id: '4', invoiceNumber: 'INV-4', dueDate: '2026-08-01', totalAmount: 4000000, paidAmount: 0, status: 'Belum Dibayar' },
        { id: '5', invoiceNumber: 'INV-5', dueDate: '2026-08-01', totalAmount: 5000000, paidAmount: 5000000, status: 'Lunas' }
      ]
    });
    assert.equal(rep.buckets.current, 1000000);
    assert.equal(rep.buckets.d1_30, 1500000);
    assert.equal(rep.buckets.d31_60, 3000000);
    assert.equal(rep.buckets.d90_plus, 4000000);
    assert.equal(rep.buckets.total, 9500000);
  });

  it('2. Outstanding per booking & saldo uang muka/titipan supplier akurat', () => {
    const out = buildBookingOutstandingReport({
      bookings: [
        { id: 'b1', bookingNumber: 'BKG-1', totalAmount: 10000000, paidAmount: 3000000, status: 'Confirmed' },
        { id: 'b2', bookingNumber: 'BKG-2', totalAmount: 5000000, paidAmount: 2000000, status: 'Cancelled' }
      ]
    });
    assert.equal(out.rows.length, 1);
    assert.equal(out.totalOutstanding, 7000000);

    const escrow = buildEscrowAndAdvanceSummary({
      bookings: [{ id: 'b1', status: 'Confirmed', completionStatus: 'Not Started', advancePaidAmount: 3000000, recognizedRevenueAmount: 0 }],
      invoices: [{ id: 'i1', status: 'Belum Dibayar', revenueModel: 'Agen', supplierPortionAmount: 8500000 }]
    });
    assert.equal(escrow.customerAdvanceBalance, 3000000);
    assert.equal(escrow.supplierEscrowBalance, 8500000);
  });

  it('3. Laba Rugi per segmen menghitung gross profit & margin persen dengan benar', () => {
    const seg = buildSegmentProfitabilityReport({
      entries: [
        { segment: 'Tour Group', revenue: 10000000, cost: 7000000 },
        { segment: 'Tour Group', revenue: 5000000, cost: 3000000 },
        { segment: 'Agen Tiket', revenue: 1500000, cost: 0 }
      ]
    });
    const tour = seg.find((s) => s.segment === 'Tour Group');
    const agen = seg.find((s) => s.segment === 'Agen Tiket');
    assert.equal(tour.grossProfit, 5000000);
    assert.equal(tour.marginPercent, 33.33);
    assert.equal(agen.marginPercent, 100);
  });
});

