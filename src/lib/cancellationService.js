/**
 * Booking Cancellation, Credit Note & Refund Accounting Engine [Fase 3 / B.5]
 * - Tidak mengasumsikan PPN atas cancellation fee atau credit note (perlu konfirmasi pajak).
 * - Seluruh jurnal wajib seimbang (Total Debit === Total Kredit).
 * - Saldo Uang Muka Pelanggan & Hutang Refund kembali ke 0 setelah refund dibayar.
 */

export function calculateCancellationFee({
  contractTotal = 0,
  dpPaid = 0,
  daysBeforeDeparture = 0,
  rules = [],
  supplierNonRefundable = 0,
  overrideFee = null,
  overrideApproved = false
}) {
  const gross = Math.max(0, Math.round(Number(contractTotal) || 0));
  const paid = Math.max(0, Math.round(Number(dpPaid) || 0));
  const nonRef = Math.max(0, Math.round(Number(supplierNonRefundable) || 0));

  const matchedRule = (rules || []).find((r) => {
    const min = Number(r.daysBeforeMin ?? r.days_before_min ?? 0);
    const max = r.daysBeforeMax ?? r.days_before_max;
    return daysBeforeDeparture >= min && (max === null || max === undefined || daysBeforeDeparture <= Number(max));
  });

  let policyFee = 0;
  if (matchedRule) {
    const fType = matchedRule.feeType || matchedRule.fee_type;
    const fVal = Number(matchedRule.feeValue ?? matchedRule.fee_value ?? 0);
    policyFee = fType === 'Fixed' ? Math.round(fVal) : Math.round((gross * fVal) / 100);
  }

  let effectiveFee = Math.max(policyFee, nonRef);
  if (overrideFee !== null && overrideFee !== undefined && overrideApproved) {
    effectiveFee = Math.max(0, Math.round(Number(overrideFee)));
  }

  const customerRefund = Math.max(0, paid - effectiveFee);
  return {
    policyFee,
    supplierNonRefundable: nonRef,
    effectiveFee,
    dpPaid: paid,
    customerRefund,
    matchedRule: matchedRule || null
  };
}

/**
 * Jurnal persetujuan pembatalan (membalik DP/Uang Muka tanpa double counting).
 */
export function buildCancellationApprovalJournalLines({
  dpPaid = 0,
  cancellationFee = 0,
  supplierTotalEscrow = 0,
  supplierRefundExpected = 0,
  supplierNonRefundable = 0,
  deferredRevenueCode = '2-1003',
  cancelFeeRevenueCode = '4-1005',
  refundPayableCode = '2-1004',
  supplierEscrowCode = '2-1001',
  supplierRefundReceivableCode = '1-1004',
  supplierNonRefExpenseCode = '5-1005',
  cancelNumber = 'CXL'
}) {
  const dp = Math.max(0, Math.round(Number(dpPaid) || 0));
  const fee = Math.min(dp, Math.max(0, Math.round(Number(cancellationFee) || 0)));
  const refundPayable = Math.max(0, dp - fee);
  const lines = [];

  if (dp > 0) {
    lines.push({
      accountCode: deferredRevenueCode,
      description: `Reversal Uang Muka Pelanggan — ${cancelNumber}`,
      debit: dp,
      credit: 0
    });
    if (fee > 0) {
      lines.push({
        accountCode: cancelFeeRevenueCode,
        description: `Pendapatan Biaya Pembatalan — ${cancelNumber}`,
        debit: 0,
        credit: fee
      });
    }
    if (refundPayable > 0) {
      lines.push({
        accountCode: refundPayableCode,
        description: `Hutang Refund Pelanggan — ${cancelNumber}`,
        debit: 0,
        credit: refundPayable
      });
    }
  }

  const supRef = Math.max(0, Math.round(Number(supplierRefundExpected) || 0));
  const supNonRef = Math.max(0, Math.round(Number(supplierNonRefundable) || 0));
  const supTotal = Math.round(Number(supplierTotalEscrow) || (supRef + supNonRef));
  if (supTotal > 0 && supRef + supNonRef === supTotal) {
    if (supRef > 0) {
      lines.push({
        accountCode: supplierRefundReceivableCode,
        description: `Piutang Refund Supplier — ${cancelNumber}`,
        debit: supRef,
        credit: 0
      });
    }
    if (supNonRef > 0) {
      lines.push({
        accountCode: supplierNonRefExpenseCode,
        description: `Biaya Pembatalan Supplier Non-Refundable — ${cancelNumber}`,
        debit: supNonRef,
        credit: 0
      });
    }
    lines.push({
      accountCode: supplierEscrowCode,
      description: `Penyelesaian Titipan/Hutang Supplier — ${cancelNumber}`,
      debit: 0,
      credit: supTotal
    });
  }

  return { lines, refundPayable, fee };
}

/**
 * Jurnal pembayaran refund pelanggan oleh Finance.
 */
export function buildRefundPaymentJournalLines({
  refundAmount = 0,
  refundPayableCode = '2-1004',
  cashBankCode = '1-1002',
  cancelNumber = 'CXL'
}) {
  const amt = Math.max(0, Math.round(Number(refundAmount) || 0));
  if (amt <= 0) return [];
  return [
    {
      accountCode: refundPayableCode,
      description: `Pelunasan Hutang Refund Pelanggan — ${cancelNumber}`,
      debit: amt,
      credit: 0
    },
    {
      accountCode: cashBankCode,
      description: `Pembayaran Refund via Kas/Bank — ${cancelNumber}`,
      debit: 0,
      credit: amt
    }
  ];
}

