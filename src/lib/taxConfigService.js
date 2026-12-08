/**
 * Centralized Tax Configuration & COA Mapping Engine
 * Mendukung:
 * 1. Pengaturan PPN (Masukan & Keluaran, multi-tarif, dapat/tidak dapat dikreditkan, periode berlaku)
 * 2. Pengaturan PPh (21, 22, 23, 26, Final 4(2)) terpisah antara Hutang PPh (dipotong dari vendor) & PPh Dibayar Dimuka (dipotong pelanggan)
 * 3. Mapping Pajak Pembelian
 * 4. Mapping Pajak Penjualan
 * 5. Validasi ketat terhadap Master COA aktif, snapshot historis, dan pembentuk jurnal otomatis seimbang
 */

export const DEFAULT_PPN_CONFIGS = [
  {
    id: 'ppn-in-11',
    code: 'PPN-IN-11',
    name: 'PPN Masukan 11% (Dapat Dikreditkan)',
    type: 'PPN Masukan',
    rate: 11,
    calculationMethod: 'Exclusive (Tarif × DPP)',
    taxBase: 'Harga Jual / Penggantian (DPP)',
    coaCode: '',
    isCreditable: true,
    effectiveFrom: '2022-04-01',
    effectiveTo: '',
    isActive: true
  },
  {
    id: 'ppn-in-11-nc',
    code: 'PPN-IN-11-NC',
    name: 'PPN Masukan 11% (Tidak Dapat Dikreditkan)',
    type: 'PPN Masukan',
    rate: 11,
    calculationMethod: 'Exclusive (Tarif × DPP)',
    taxBase: 'Dibebankan ke Biaya / HPP',
    coaCode: '',
    isCreditable: false,
    effectiveFrom: '2022-04-01',
    effectiveTo: '',
    isActive: true
  },
  {
    id: 'ppn-in-1-1',
    code: 'PPN-IN-1.1',
    name: 'PPN Masukan 1,1% (Besaran Tertentu / Travel)',
    type: 'PPN Masukan',
    rate: 1.1,
    calculationMethod: 'Exclusive (1,1% × Nilai Penggantian)',
    taxBase: 'Nilai Lain / Jasa Biro Perjalanan',
    coaCode: '',
    isCreditable: true,
    effectiveFrom: '2022-04-01',
    effectiveTo: '',
    isActive: true
  },
  {
    id: 'ppn-out-11',
    code: 'PPN-OUT-11',
    name: 'PPN Keluaran 11% (Umum)',
    type: 'PPN Keluaran',
    rate: 11,
    calculationMethod: 'Exclusive (Tarif × DPP)',
    taxBase: 'Harga Jual / Penggantian (DPP)',
    coaCode: '2-1006',
    isCreditable: false,
    effectiveFrom: '2022-04-01',
    effectiveTo: '',
    isActive: true
  },
  {
    id: 'ppn-out-1-1',
    code: 'PPN-OUT-1.1',
    name: 'PPN Keluaran 1,1% (Paket Tour / Biro Perjalanan)',
    type: 'PPN Keluaran',
    rate: 1.1,
    calculationMethod: 'Exclusive (1,1% × Nilai Paket)',
    taxBase: 'Nilai Lain 10% × 11% (PMK 71/2022)',
    coaCode: '2-1006',
    isCreditable: false,
    effectiveFrom: '2022-04-01',
    effectiveTo: '',
    isActive: true
  },
  {
    id: 'ppn-out-12',
    code: 'PPN-OUT-12',
    name: 'PPN Keluaran 12% (Tarif Baru)',
    type: 'PPN Keluaran',
    rate: 12,
    calculationMethod: 'Exclusive (Tarif × DPP)',
    taxBase: 'Harga Jual / Nilai Lain sesuai PMK',
    coaCode: '2-1006',
    isCreditable: false,
    effectiveFrom: '2025-01-01',
    effectiveTo: '',
    isActive: true
  }
];

export const DEFAULT_PPH_CONFIGS = [
  {
    id: 'pph-21',
    code: 'PPH-21',
    name: 'PPh Pasal 21 (Tenaga Ahli / Bukan Pegawai)',
    pphType: 'PPh 21',
    rate: 2.5,
    calculationMethod: 'Tarif Progresif / TER × 50% Bruto',
    taxBase: 'Penghasilan Bruto / 50% Bruto',
    taxNature: 'Tidak Final (Kredit Pajak)',
    roleDirection: 'WITHHOLD_VENDOR', // Dipotong perusahaan dari vendor/penerima
    prepaidCoaCode: '1-1008',
    payableCoaCode: '2-1010',
    effectiveFrom: '2024-01-01',
    isActive: true
  },
  {
    id: 'pph-22',
    code: 'PPH-22',
    name: 'PPh Pasal 22 (Pengadaan Barang / BUMN)',
    pphType: 'PPh 22',
    rate: 1.5,
    calculationMethod: '1,5% × DPP (Non-PPN)',
    taxBase: 'Nilai Pembelian Tidak Termasuk PPN',
    taxNature: 'Tidak Final (Kredit Pajak)',
    roleDirection: 'BOTH',
    prepaidCoaCode: '1-1010',
    payableCoaCode: '2-1006',
    effectiveFrom: '2024-01-01',
    isActive: true
  },
  {
    id: 'pph-23',
    code: 'PPH-23',
    name: 'PPh Pasal 23 (Jasa, Sewa & Manajemen)',
    pphType: 'PPh 23',
    rate: 2,
    calculationMethod: '2% × Jumlah Bruto (4% Non-NPWP)',
    taxBase: 'Jumlah Bruto Jasa / Sewa (DPP)',
    taxNature: 'Tidak Final (Kredit Pajak)',
    roleDirection: 'BOTH',
    prepaidCoaCode: '1-1009',
    payableCoaCode: '2-1011',
    effectiveFrom: '2024-01-01',
    isActive: true
  },
  {
    id: 'pph-26',
    code: 'PPH-26',
    name: 'PPh Pasal 26 (Wajib Pajak Luar Negeri)',
    pphType: 'PPh 26',
    rate: 20,
    calculationMethod: '20% × Bruto (atau Tarif P3B/Tax Treaty)',
    taxBase: 'Jumlah Bruto Jasa Luar Negeri',
    taxNature: 'Final',
    roleDirection: 'WITHHOLD_VENDOR',
    prepaidCoaCode: '',
    payableCoaCode: '2-1006',
    effectiveFrom: '2024-01-01',
    isActive: true
  },
  {
    id: 'pph-4-2',
    code: 'PPH-4(2)',
    name: 'PPh Final Pasal 4 Ayat (2) (Sewa Tanah/Bangunan & Konstruksi)',
    pphType: 'PPh 4(2)',
    rate: 10,
    calculationMethod: '10% Sewa / 1,75%-4% Konstruksi',
    taxBase: 'Jumlah Bruto Nilai Persewaan / Jasa',
    taxNature: 'Final',
    roleDirection: 'BOTH',
    prepaidCoaCode: '1-1010',
    payableCoaCode: '2-1006',
    effectiveFrom: '2024-01-01',
    isActive: true
  }
];

export const DEFAULT_PURCHASE_TAX_MAPPING = {
  ppnMasukanAccountCode: '', // Wajib dikonfigurasi ke akun PPN Masukan di Master COA (bukan default 1-1007)
  ppnNonCreditableAccountCode: '6-1009', // Beban / HPP jika PPN Masukan tidak dapat dikreditkan
  apAccountCode: '2-1001', // Hutang Usaha (Vendor)
  pph21PayableCode: '2-1010',
  pph22PayableCode: '2-1006',
  pph23PayableCode: '2-1011',
  pph26PayableCode: '2-1006',
  pph42PayableCode: '2-1006',
  pph25PayableCode: '2-1006'
};

export const DEFAULT_SALES_TAX_MAPPING = {
  ppnKeluaranAccountCode: '2-1006', // Hutang PPN / PPN Keluaran
  arAccountCode: '1-1003', // Piutang Usaha (Customer)
  pph21PrepaidCode: '1-1008',
  pph22PrepaidCode: '1-1010',
  pph23PrepaidCode: '1-1009',
  pph26PrepaidCode: '',
  pph42PrepaidCode: '1-1010'
};

/**
 * Normalisasi objek taxSettings agar mendukung struktur baru (4 submenu)
 * sekaligus tetap 100% kompatibel dengan properti lama (ppnMasukanAccountCode, dst).
 */
export function normalizeTaxConfig(raw = {}, coaList = []) {
  const autoPpnMasukan = (coaList || []).find(
    c => c.isActive !== false && /ppn\s*masukan|ppn\s*in/i.test(c.name || '')
  )?.code || '';

  const autoPpnKeluaran = (coaList || []).find(
    c => c.isActive !== false && /ppn\s*keluaran|hutang\s*ppn/i.test(c.name || '')
  )?.code || '2-1006';

  const purchaseMapping = {
    ...DEFAULT_PURCHASE_TAX_MAPPING,
    ...(raw?.purchaseMapping || {}),
    ppnMasukanAccountCode:
      raw?.purchaseMapping?.ppnMasukanAccountCode ??
      raw?.ppnMasukanAccountCode ??
      autoPpnMasukan,
    apAccountCode: raw?.purchaseMapping?.apAccountCode || DEFAULT_PURCHASE_TAX_MAPPING.apAccountCode,
    pph21PayableCode: raw?.purchaseMapping?.pph21PayableCode || raw?.pph21AccountCode || DEFAULT_PURCHASE_TAX_MAPPING.pph21PayableCode,
    pph22PayableCode: raw?.purchaseMapping?.pph22PayableCode || raw?.pph22AccountCode || DEFAULT_PURCHASE_TAX_MAPPING.pph22PayableCode,
    pph23PayableCode: raw?.purchaseMapping?.pph23PayableCode || raw?.pph23AccountCode || DEFAULT_PURCHASE_TAX_MAPPING.pph23PayableCode,
    pph26PayableCode: raw?.purchaseMapping?.pph26PayableCode || raw?.pph26AccountCode || DEFAULT_PURCHASE_TAX_MAPPING.pph26PayableCode,
    pph42PayableCode: raw?.purchaseMapping?.pph42PayableCode || raw?.pph42AccountCode || DEFAULT_PURCHASE_TAX_MAPPING.pph42PayableCode,
    pph25PayableCode: raw?.purchaseMapping?.pph25PayableCode || raw?.pph25AccountCode || DEFAULT_PURCHASE_TAX_MAPPING.pph25PayableCode
  };

  const salesMapping = {
    ...DEFAULT_SALES_TAX_MAPPING,
    ...(raw?.salesMapping || {}),
    ppnKeluaranAccountCode:
      raw?.salesMapping?.ppnKeluaranAccountCode ||
      raw?.ppnKeluaranAccountCode ||
      autoPpnKeluaran,
    arAccountCode: raw?.salesMapping?.arAccountCode || DEFAULT_SALES_TAX_MAPPING.arAccountCode
  };

  const ppnConfigs = Array.isArray(raw?.ppnConfigs) && raw.ppnConfigs.length > 0
    ? raw.ppnConfigs
    : DEFAULT_PPN_CONFIGS.map(cfg => ({
        ...cfg,
        coaCode: cfg.type === 'PPN Masukan'
          ? (cfg.isCreditable ? purchaseMapping.ppnMasukanAccountCode : purchaseMapping.ppnNonCreditableAccountCode)
          : salesMapping.ppnKeluaranAccountCode
      }));

  const pphConfigs = Array.isArray(raw?.pphConfigs) && raw.pphConfigs.length > 0
    ? raw.pphConfigs
    : DEFAULT_PPH_CONFIGS;

  return {
    ...raw,
    // Field flat untuk backward compatibility dengan seluruh modul existing
    ppnMasukanAccountCode: purchaseMapping.ppnMasukanAccountCode,
    ppnKeluaranAccountCode: salesMapping.ppnKeluaranAccountCode,
    pph21AccountCode: purchaseMapping.pph21PayableCode,
    pph22AccountCode: purchaseMapping.pph22PayableCode,
    pph23AccountCode: purchaseMapping.pph23PayableCode,
    pph25AccountCode: purchaseMapping.pph25PayableCode,
    pph26AccountCode: purchaseMapping.pph26PayableCode,
    pph42AccountCode: purchaseMapping.pph42PayableCode,
    // Struktur 4 submenu baru
    ppnConfigs,
    pphConfigs,
    purchaseMapping,
    salesMapping,
    changeHistory: Array.isArray(raw?.changeHistory) ? raw.changeHistory : []
  };
}

/**
 * Validasi konfigurasi Pajak & COA sebelum disimpan atau sebelum membentuk jurnal
 */
export function validateTaxConfiguration(config, coaList = []) {
  const errors = [];
  const warnings = [];
  const coaMap = new Map((coaList || []).map(c => [c.code, c]));

  const checkAccount = (code, label, expectedCategories = [], required = false) => {
    if (!code) {
      if (required) errors.push(`${label} belum dikonfigurasi.`);
      return null;
    }
    const acc = coaMap.get(code);
    if (!acc) {
      errors.push(`${label}: Akun COA "${code}" tidak ditemukan di Master COA.`);
      return null;
    }
    if (acc.isActive === false) {
      errors.push(`${label}: Akun COA "${code} - ${acc.name}" berstatus Nonaktif.`);
      return acc;
    }
    if (expectedCategories.length > 0 && !expectedCategories.includes(acc.category)) {
      errors.push(
        `${label}: Akun "${code} - ${acc.name}" berkategori ${acc.category}, seharusnya ${expectedCategories.join(' / ')}.`
      );
    }
    return acc;
  };

  const pm = config.purchaseMapping || {};
  const sm = config.salesMapping || {};

  // 1. Validasi PPN Masukan & Keluaran
  const ppnInAcc = checkAccount(pm.ppnMasukanAccountCode, 'COA PPN Masukan (Pembelian)', ['Asset'], false);
  if (ppnInAcc && /biaya dibayar dimuka/i.test(ppnInAcc.name || '')) {
    warnings.push(
      `COA PPN Masukan saat ini menunjuk ke "${ppnInAcc.code} - ${ppnInAcc.name}". Disarankan menggunakan akun khusus PPN Masukan di Master COA.`
    );
  }
  checkAccount(pm.ppnNonCreditableAccountCode, 'COA PPN Masukan Tidak Dapat Dikreditkan', ['Expense', 'COGS', 'Other Expense'], false);
  checkAccount(pm.apAccountCode, 'COA Hutang Usaha Vendor', ['Liability'], true);

  checkAccount(sm.ppnKeluaranAccountCode, 'COA PPN Keluaran (Penjualan)', ['Liability'], true);
  checkAccount(sm.arAccountCode, 'COA Piutang Usaha', ['Asset'], true);

  // 2. Validasi Hutang PPh (Pembelian) tidak boleh disamakan dengan PPh Dibayar Dimuka (Penjualan)
  const pphPairs = [
    { name: 'PPh 21', payable: pm.pph21PayableCode, prepaid: sm.pph21PrepaidCode },
    { name: 'PPh 22', payable: pm.pph22PayableCode, prepaid: sm.pph22PrepaidCode },
    { name: 'PPh 23', payable: pm.pph23PayableCode, prepaid: sm.pph23PrepaidCode },
    { name: 'PPh 26', payable: pm.pph26PayableCode, prepaid: sm.pph26PrepaidCode },
    { name: 'PPh 4(2)', payable: pm.pph42PayableCode, prepaid: sm.pph42PrepaidCode }
  ];

  for (const pair of pphPairs) {
    checkAccount(pair.payable, `COA Hutang ${pair.name}`, ['Liability'], false);
    checkAccount(pair.prepaid, `COA ${pair.name} Dibayar Dimuka`, ['Asset'], false);
    if (pair.payable && pair.prepaid && pair.payable === pair.prepaid) {
      errors.push(`Akun Hutang ${pair.name} (${pair.payable}) tidak boleh sama dengan akun ${pair.name} Dibayar Dimuka.`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}

/**
 * Resolver terpusat untuk transaksi Pembelian (tanpa hardcode di form Pengajuan)
 */
export function resolvePurchaseTaxAccounts({
  taxSettings,
  coaList = [],
  ppnRate = 0,
  isPpnCreditable = true,
  pphType = 'Non-PPh',
  transactionDate = ''
}) {
  const cfg = normalizeTaxConfig(taxSettings, coaList);
  const pm = cfg.purchaseMapping;
  const coaMap = new Map((coaList || []).map(c => [c.code, c]));
  const warnings = [];
  const errors = [];

  // 1. PPN Masukan
  let ppnAccount = null;
  if (Number(ppnRate) > 0) {
    // Cari konfigurasi PPN Masukan aktif yang cocok dengan tarif & tanggal berlaku
    const txDate = transactionDate || new Date().toISOString().slice(0, 10);
    const matchedPpnCfg = (cfg.ppnConfigs || []).find(
      p =>
        p.isActive !== false &&
        p.type === 'PPN Masukan' &&
        Boolean(p.isCreditable) === Boolean(isPpnCreditable) &&
        Math.abs(Number(p.rate) - Number(ppnRate)) < 0.01 &&
        (!p.effectiveFrom || txDate >= p.effectiveFrom) &&
        (!p.effectiveTo || txDate <= p.effectiveTo)
    );

    const targetCode = isPpnCreditable
      ? (matchedPpnCfg?.coaCode || pm.ppnMasukanAccountCode)
      : (matchedPpnCfg?.coaCode || pm.ppnNonCreditableAccountCode);

    if (!targetCode) {
      errors.push(
        isPpnCreditable
          ? 'Mapping COA PPN Masukan belum diatur di menu Pengaturan → Pengaturan Pajak & COA.'
          : 'Mapping COA PPN Masukan Tidak Dapat Dikreditkan belum diatur.'
      );
    } else {
      const acc = coaMap.get(targetCode);
      if (!acc || acc.isActive === false) {
        errors.push(`Akun COA PPN Masukan "${targetCode}" tidak aktif atau tidak ada di Master COA.`);
      } else {
        ppnAccount = acc;
        if (isPpnCreditable && /biaya dibayar dimuka/i.test(acc.name || '')) {
          warnings.push(`PPN Masukan masih terhubung ke "${acc.code} - ${acc.name}". Ubah di Pengaturan Pajak & COA.`);
        }
      }
    }
  }

  // 2. Hutang Usaha Vendor
  const apAcc = coaMap.get(pm.apAccountCode);
  if (!apAcc || apAcc.isActive === false) {
    errors.push(`Akun COA Hutang Usaha "${pm.apAccountCode || '-'}" tidak ditemukan/nonaktif di Master COA.`);
  }

  // 3. Hutang PPh (jika ada pemotongan)
  let pphAccount = null;
  if (pphType && pphType !== 'Non-PPh') {
    const pphMap = {
      'PPh 21': pm.pph21PayableCode,
      'PPh 22': pm.pph22PayableCode,
      'PPh 23': pm.pph23PayableCode,
      'PPh 25': pm.pph25PayableCode,
      'PPh 26': pm.pph26PayableCode,
      'PPh 4(2)': pm.pph42PayableCode
    };
    const pphCode = pphMap[pphType];
    if (!pphCode) {
      errors.push(`Mapping COA Hutang ${pphType} belum diatur di Pengaturan Pajak & COA.`);
    } else {
      const acc = coaMap.get(pphCode);
      if (!acc || acc.isActive === false) {
        errors.push(`Akun COA Hutang ${pphType} "${pphCode}" tidak ditemukan/nonaktif di Master COA.`);
      } else {
        pphAccount = acc;
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    ppnAccount,
    apAccount: apAcc || null,
    pphAccount,
    snapshot: {
      ppnRate: Number(ppnRate) || 0,
      isPpnCreditable: Boolean(isPpnCreditable),
      ppnAccountCode: ppnAccount?.code || '',
      ppnAccountName: ppnAccount?.name || '',
      apAccountCode: apAcc?.code || '',
      apAccountName: apAcc?.name || '',
      pphType,
      pphAccountCode: pphAccount?.code || '',
      pphAccountName: pphAccount?.name || '',
      capturedAt: new Date().toISOString()
    }
  };
}

/**
 * Resolver terpusat untuk transaksi Penjualan (PPN Keluaran, Piutang Usaha, & PPh Dibayar Dimuka)
 */
export function resolveSalesTaxAccounts({
  taxSettings,
  coaList = [],
  ppnRate = 0,
  withheldPphType = 'Non-PPh', // PPh yang dipotong pelanggan (PPh Dibayar Dimuka)
  transactionDate = ''
}) {
  const cfg = normalizeTaxConfig(taxSettings, coaList);
  const sm = cfg.salesMapping;
  const coaMap = new Map((coaList || []).map(c => [c.code, c]));
  const errors = [];

  const arAcc = coaMap.get(sm.arAccountCode);
  if (!arAcc || arAcc.isActive === false) {
    errors.push(`Akun COA Piutang Usaha "${sm.arAccountCode || '-'}" tidak ditemukan/nonaktif di Master COA.`);
  }

  let ppnOutAccount = null;
  if (Number(ppnRate) > 0) {
    const txDate = transactionDate || new Date().toISOString().slice(0, 10);
    const matchedCfg = (cfg.ppnConfigs || []).find(
      p =>
        p.isActive !== false &&
        p.type === 'PPN Keluaran' &&
        Math.abs(Number(p.rate) - Number(ppnRate)) < 0.01 &&
        (!p.effectiveFrom || txDate >= p.effectiveFrom) &&
        (!p.effectiveTo || txDate <= p.effectiveTo)
    );
    const targetCode = matchedCfg?.coaCode || sm.ppnKeluaranAccountCode;
    const acc = coaMap.get(targetCode);
    if (!acc || acc.isActive === false) {
      errors.push(`Akun COA PPN Keluaran "${targetCode || '-'}" tidak ditemukan/nonaktif di Master COA.`);
    } else {
      ppnOutAccount = acc;
    }
  }

  let pphPrepaidAccount = null;
  if (withheldPphType && withheldPphType !== 'Non-PPh') {
    const prepaidMap = {
      'PPh 21': sm.pph21PrepaidCode,
      'PPh 22': sm.pph22PrepaidCode,
      'PPh 23': sm.pph23PrepaidCode,
      'PPh 26': sm.pph26PrepaidCode,
      'PPh 4(2)': sm.pph42PrepaidCode
    };
    const code = prepaidMap[withheldPphType];
    if (!code) {
      errors.push(`Mapping COA ${withheldPphType} Dibayar Dimuka belum diatur di Mapping Pajak Penjualan.`);
    } else {
      const acc = coaMap.get(code);
      if (!acc || acc.isActive === false) {
        errors.push(`Akun COA ${withheldPphType} Dibayar Dimuka "${code}" tidak ditemukan/nonaktif di Master COA.`);
      } else {
        pphPrepaidAccount = acc;
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    arAccount: arAcc || null,
    ppnOutAccount,
    pphPrepaidAccount,
    snapshot: {
      ppnRate: Number(ppnRate) || 0,
      ppnOutAccountCode: ppnOutAccount?.code || '',
      ppnOutAccountName: ppnOutAccount?.name || '',
      arAccountCode: arAcc?.code || '',
      arAccountName: arAcc?.name || '',
      withheldPphType,
      pphPrepaidAccountCode: pphPrepaidAccount?.code || '',
      pphPrepaidAccountName: pphPrepaidAccount?.name || '',
      capturedAt: new Date().toISOString()
    }
  };
}
