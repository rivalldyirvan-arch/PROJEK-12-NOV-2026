/**
 * Revenue Model Engine — Agen (Net) vs Principal (Gross) [Fase 2 / B.1]
 *
 * - Model 'Agen': dana yang menjadi hak supplier dicatat sebagai titipan/hutang
 *   supplier (bukan pendapatan). Hanya fee/komisi yang diakui sebagai pendapatan.
 * - Model 'Principal': nilai bruto kontrak diakui sebagai pendapatan, dan biaya
 *   supplier diakui sebagai HPP.
 * - Catatan: perlakuan PPN atas bruto vs fee -> perlu konfirmasi pajak.
 */

export const REVENUE_MODELS = ['Agen', 'Principal'];

export function splitRevenueModel({
  revenueModel = 'Agen',
  totalGross = 0,
  supplierCost = 0
}) {
  const gross = Math.max(0, Math.round(Number(totalGross) || 0));
  const supplier = Math.max(0, Math.round(Number(supplierCost) || 0));
  const model = revenueModel === 'Principal' ? 'Principal' : 'Agen';

  if (model === 'Principal') {
    return {
      revenueModel: 'Principal',
      totalGross: gross,
      supplierEscrowAmount: 0,
      agencyFeeAmount: 0,
      recognizedRevenueAmount: gross,
      cogsAmount: supplier
    };
  }

  const escrow = Math.min(gross, supplier);
  const fee = Math.max(0, gross - escrow);
  return {
    revenueModel: 'Agen',
    totalGross: gross,
    supplierEscrowAmount: escrow,
    agencyFeeAmount: fee,
    recognizedRevenueAmount: fee,
    cogsAmount: 0
  };
}

/**
 * Membangun baris jurnal penerbitan invoice model Agen / Principal (Debit === Kredit).
 * Belum mencakup PPN (perlu konfirmasi pajak & dikonfigurasi via tax_rule_versions).
 */
export function buildRevenueInvoiceJournalLines({
  revenueModel = 'Agen',
  totalGross = 0,
  supplierCost = 0,
  arAccountCode = '1-1003',
  deferredRevenueAccountCode = '2-1003',
  supplierEscrowAccountCode = '2-1001',
  description = 'Invoice Tour'
}) {
  const split = splitRevenueModel({ revenueModel, totalGross, supplierCost });
  const lines = [
    {
      accountCode: arAccountCode,
      description: `Piutang Usaha — ${description}`,
      debit: split.totalGross,
      credit: 0
    }
  ];

  if (split.revenueModel === 'Agen') {
    if (split.supplierEscrowAmount > 0) {
      lines.push({
        accountCode: supplierEscrowAccountCode,
        description: `Titipan / Hutang Supplier (Agen) — ${description}`,
        debit: 0,
        credit: split.supplierEscrowAmount
      });
    }
    if (split.agencyFeeAmount > 0) {
      lines.push({
        accountCode: deferredRevenueAccountCode,
        description: `Uang Muka Fee / Komisi Agen — ${description}`,
        debit: 0,
        credit: split.agencyFeeAmount
      });
    }
  } else {
    lines.push({
      accountCode: deferredRevenueAccountCode,
      description: `Pendapatan Diterima Dimuka (Principal) — ${description}`,
      debit: 0,
      credit: split.totalGross
    });
  }

  return { split, lines };
}

/**
 * Jurnal pengakuan pendapatan saat Tour Completed.
 * - Agen: hanya fee/komisi yang dipindahkan ke Pendapatan.
 * - Principal: nilai bruto kontrak yang dipindahkan ke Pendapatan.
 */
export function buildRevenueRecognitionLines({
  revenueModel = 'Agen',
  totalGross = 0,
  supplierCost = 0,
  deferredRevenueAccountCode = '2-1003',
  revenueAccountCode = '4-1005',
  description = 'Pengakuan Pendapatan Tour'
}) {
  const split = splitRevenueModel({ revenueModel, totalGross, supplierCost });
  const amt = split.recognizedRevenueAmount;
  if (amt <= 0) return { split, lines: [] };

  return {
    split,
    lines: [
      {
        accountCode: deferredRevenueAccountCode,
        description: `Reklasifikasi Kewajiban Kontrak (${split.revenueModel}) — ${description}`,
        debit: amt,
        credit: 0
      },
      {
        accountCode: revenueAccountCode,
        description: `Pendapatan ${split.revenueModel === 'Agen' ? 'Fee/Komisi Agen' : 'Bruto Principal'} — ${description}`,
        debit: 0,
        credit: amt
      }
    ]
  };
}

