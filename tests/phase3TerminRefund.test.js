import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  calculateCancellationFee,
  buildCancellationApprovalJournalLines,
  buildRefundPaymentJournalLines
} from '../src/lib/cancellationService.js';

const sum = (lines, key) => lines.reduce((s, l) => s + Number(l[key] || 0), 0);

describe('Fase 3 (B.4 & B.5) — Termin, Pembatalan, Credit Note & Refund SoD 3 Orang', () => {
  it('1. Kebijakan H-30 menolak biaya batal di bawah non-refundable supplier tanpa override', () => {
    const res = calculateCancellationFee({
      contractTotal: 10000000,
      dpPaid: 5000000,
      daysBeforeDeparture: 35,
      rules: [{ daysBeforeMin: 30, daysBeforeMax: null, feeType: 'Percent', feeValue: 10 }],
      supplierNonRefundable: 2000000
    });
    assert.equal(res.policyFee, 1000000);
    assert.equal(res.effectiveFee, 2000000);
    assert.equal(res.customerRefund, 3000000);
  });

  it('2. Jurnal pembatalan + pembayaran refund seimbang & saldo Uang Muka + Hutang Refund kembali ke 0', () => {
    const approval = buildCancellationApprovalJournalLines({
      dpPaid: 5000000,
      cancellationFee: 2000000,
      supplierRefundExpected: 2500000,
      supplierNonRefundable: 1500000,
      cancelNumber: 'CXL-202612-001'
    });
    assert.equal(sum(approval.lines, 'debit'), sum(approval.lines, 'credit'));

    const pay = buildRefundPaymentJournalLines({
      refundAmount: approval.refundPayable,
      cancelNumber: 'CXL-202612-001'
    });
    assert.equal(sum(pay, 'debit'), sum(pay, 'credit'));

    // Saldo Uang Muka (2-1003): awal kredit 5jt, dibalik debit 5jt = 0
    const deferredNet = 5000000 - approval.lines.filter(l => l.accountCode === '2-1003').reduce((s, l) => s + l.debit - l.credit, 0);
    assert.equal(deferredNet, 0);

    // Saldo Hutang Refund (2-1004): kredit 3jt saat approve - debit 3jt saat bayar = 0
    const allLines = [...approval.lines, ...pay];
    const refundBal = allLines.filter(l => l.accountCode === '2-1004').reduce((s, l) => s + l.credit - l.debit, 0);
    assert.equal(refundBal, 0);
  });

  it('3. Migrasi SQL Fase 3 aman: tanpa USING (true), SoD 3 orang, assert_period_open, SECURITY DEFINER + search_path', () => {
    const sql = fs.readFileSync('supabase/migration_phase3_termin_refund.sql', 'utf8');
    const stripped = sql.replace(/--.*$/gm, '');
    assert.ok(!/USING\s*\(\s*true\s*\)/i.test(stripped));
    assert.match(sql, /payment_term_settings/);
    assert.match(sql, /booking_payment_schedules/);
    assert.match(sql, /cancellation_policy_versions/);
    assert.match(sql, /booking_cancellations/);
    assert.match(sql, /credit_notes/);
    assert.match(sql, /SoD 3 Orang/);
    assert.match(sql, /assert_period_open/);
    assert.match(sql, /SET search_path = public/);
    assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM PUBLIC, anon/);
  });
});

