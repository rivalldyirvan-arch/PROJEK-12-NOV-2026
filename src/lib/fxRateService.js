/**
 * Foreign Exchange (FX) Rate & Realized Gain/Loss Engine [Fase 4 / B.3]
 * - Menghitung selisih kurs terealisasi antara kurs kunci invoice & kurs saat pembayaran.
 * - Jurnal otomatis seimbang (Total Debit === Total Kredit).
 */

export function calculateRealizedFxDiff({
  foreignAmount = 0,
  invoiceRate = 1,
  paymentRate = 1
}) {
  const amt = Math.max(0, Number(foreignAmount) || 0);
  const invR = Math.max(0, Number(invoiceRate) || 0);
  const payR = Math.max(0, Number(paymentRate) || 0);

  const invoiceIdr = Math.round(amt * invR);
  const paymentIdr = Math.round(amt * payR);
  const diffIdr = paymentIdr - invoiceIdr; // positif = laba (piutang/AR), negatif = rugi

  return {
    foreignAmount: amt,
    invoiceRate: invR,
    paymentRate: payR,
    invoiceIdr,
    paymentIdr,
    diffIdr,
    type: diffIdr > 0 ? 'Gain' : diffIdr < 0 ? 'Loss' : 'None'
  };
}

/**
 * Jurnal penerimaan pembayaran piutang valas (Dr Kas/Bank, Cr Piutang, ± Selisih Kurs).
 */
export function buildFxArPaymentJournalLines({
  foreignAmount = 0,
  invoiceRate = 1,
  paymentRate = 1,
  cashBankCode = '1-1002',
  arCode = '1-1003',
  fxGainCode = '4-1005',
  fxLossCode = '6-1006',
  referenceNo = 'PAY-FX'
}) {
  const calc = calculateRealizedFxDiff({ foreignAmount, invoiceRate, paymentRate });
  const lines = [
    {
      accountCode: cashBankCode,
      description: `Penerimaan Valas (${calc.foreignAmount} × ${calc.paymentRate}) — ${referenceNo}`,
      debit: calc.paymentIdr,
      credit: 0
    },
    {
      accountCode: arCode,
      description: `Pelunasan Piutang Valas (${calc.foreignAmount} × ${calc.invoiceRate}) — ${referenceNo}`,
      debit: 0,
      credit: calc.invoiceIdr
    }
  ];

  if (calc.diffIdr > 0) {
    lines.push({
      accountCode: fxGainCode,
      description: `Laba Selisih Kurs Terealisasi — ${referenceNo}`,
      debit: 0,
      credit: calc.diffIdr
    });
  } else if (calc.diffIdr < 0) {
    lines.push({
      accountCode: fxLossCode,
      description: `Rugi Selisih Kurs Terealisasi — ${referenceNo}`,
      debit: Math.abs(calc.diffIdr),
      credit: 0
    });
  }

  return { calc, lines };
}

