/**
 * Sales Invoice Template, Company Identity & Snapshot Service
 * Mengelola identitas perusahaan, rekening bank, 3 template invoice profesional,
 * perhitungan status invoice dinamis, dan snapshot dokumen saat terbit.
 */

export const INVOICE_TEMPLATES = [
  {
    id: 'corporate-professional',
    name: 'Corporate Professional',
    description: 'Header navy tegas, tabel terstruktur dengan batas jelas, dan blok tanda tangan resmi.',
    defaultColor: '#1e3a8a',
    headerBg: '#0f172a',
    headerText: '#ffffff',
    tableHeaderBg: '#1e293b',
    tableHeaderText: '#ffffff',
    accentBorder: '#1e3a8a'
  },
  {
    id: 'modern-minimalist',
    name: 'Modern Minimalist',
    description: 'Desain putih bersih, garis tipis elegan, whitespace lega, dan aksen warna modern.',
    defaultColor: '#059669',
    headerBg: '#ffffff',
    headerText: '#0f172a',
    tableHeaderBg: '#f1f5f9',
    tableHeaderText: '#0f172a',
    accentBorder: '#059669'
  },
  {
    id: 'premium-executive',
    name: 'Premium Executive',
    description: 'Kombinasi charcoal-navy dan aksen emas hangat untuk presentasi korporat eksklusif.',
    defaultColor: '#b45309',
    headerBg: '#111827',
    headerText: '#f8fafc',
    tableHeaderBg: '#1f2937',
    tableHeaderText: '#fde68a',
    accentBorder: '#d97706'
  }
];

export const DEFAULT_INVOICE_TEMPLATE_SETTINGS = {
  templateId: 'corporate-professional',
  primaryColor: '#1e3a8a',
  paperOrientation: 'portrait', // 'portrait' | 'landscape'
  logoDataUrl: '',
  logoPosition: 'left', // 'left' | 'center' | 'right'
  logoSize: 'md', // 'sm' | 'md' | 'lg'
  company: {
    name: 'PT SOLUSI FINANSIAL DIGITAL',
    tagline: 'Integrated Finance, Tax & Travel Management',
    address: 'Gedung Cyber One Lt. 14, Jl. HR Rasuna Said Kav. 12, Jakarta Selatan 12950',
    phone: '(021) 5088-9900',
    email: 'finance@solusifinansial.co.id',
    website: 'www.solusifinansial.co.id',
    npwp: '01.222.333.4-055.000'
  },
  bankAccounts: [
    {
      id: 'bank-1',
      bankName: 'Bank Mandiri (KCP Jakarta Rasuna)',
      accountHolder: 'PT Solusi Finansial Digital',
      accountNumber: '124-00-0987654-3',
      instructions: 'Transfer penuh (full amount) tanpa potongan biaya admin bank. Cantumkan No. Invoice pada berita transfer.'
    },
    {
      id: 'bank-2',
      bankName: 'Bank Central Asia (BCA)',
      accountHolder: 'PT Solusi Finansial Digital',
      accountNumber: '035-8899-112',
      instructions: 'Kirim bukti transfer ke finance@solusifinansial.co.id setelah melakukan pembayaran.'
    }
  ],
  defaultBankId: 'bank-1',
  columns: {
    code: true,
    unit: true,
    discount: true
  },
  paymentNotes: 'Pembayaran dianggap sah setelah dana diterima efektif di rekening perusahaan.',
  footerTerms: 'Keterlambatan pembayaran melewati tanggal jatuh tempo dapat dikenakan denda sesuai perjanjian.',
  taxDisclaimer: 'Dokumen ini adalah Invoice Penjualan dan bukan merupakan Faktur Pajak.',
  financeOfficerName: 'Finance & Accounting Dept.',
  financeOfficerTitle: 'Authorized Signature',
  showApprovalColumn: true,
  updatedAt: null
};

const STORAGE_KEY = 'erp_invoice_template_settings';

export function loadInvoiceTemplateSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_INVOICE_TEMPLATE_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_INVOICE_TEMPLATE_SETTINGS,
      ...parsed,
      company: {
        ...DEFAULT_INVOICE_TEMPLATE_SETTINGS.company,
        ...(parsed.company || {})
      },
      columns: {
        ...DEFAULT_INVOICE_TEMPLATE_SETTINGS.columns,
        ...(parsed.columns || {})
      },
      bankAccounts: Array.isArray(parsed.bankAccounts) && parsed.bankAccounts.length > 0
        ? parsed.bankAccounts
        : DEFAULT_INVOICE_TEMPLATE_SETTINGS.bankAccounts
    };
  } catch {
    return { ...DEFAULT_INVOICE_TEMPLATE_SETTINGS };
  }
}

export function saveInvoiceTemplateSettings(settings) {
  const toSave = {
    ...DEFAULT_INVOICE_TEMPLATE_SETTINGS,
    ...settings,
    updatedAt: new Date().toISOString()
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch (err) {
    console.warn('Gagal menyimpan pengaturan template invoice:', err);
  }
  return toSave;
}

export function resetInvoiceTemplateSettings() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  return { ...DEFAULT_INVOICE_TEMPLATE_SETTINGS };
}

/**
 * Hitung status tampilan invoice secara dinamis dari data invoice, pembayaran, dan jatuh tempo
 * tanpa mengubah jurnal yang sudah diposting.
 */
export function computeInvoiceDisplayStatus(inv, todayStr = new Date().toISOString().slice(0, 10)) {
  if (!inv) return 'Draft';
  const raw = inv.status || 'Draft';
  if (raw === 'Void/Cancelled' || raw === 'Dibatalkan') return 'Dibatalkan';
  if (raw === 'Draft') return 'Draft';
  if (raw === 'Menunggu Persetujuan' || raw === 'Pending Approval') return 'Menunggu Persetujuan';

  const total = Number(inv.totalAmount || 0);
  const paid = Number(inv.paidAmount || 0);
  const adv = Number(inv.advanceAllocated || 0);
  const remaining = inv.remainingAmount !== undefined
    ? Number(inv.remainingAmount)
    : Math.max(0, total - paid - adv);

  if (raw === 'Lunas' || (total > 0 && remaining <= 0.01)) {
    return 'Lunas';
  }
  if (inv.dueDate && inv.dueDate < todayStr && remaining > 0.01) {
    return 'Jatuh Tempo';
  }
  if (paid > 0 || raw === 'Sebagian Dibayar') {
    return 'Dibayar Sebagian';
  }
  return 'Belum Dibayar';
}

/**
 * Hitung rincian baris Faktur Penjualan (Exclude vs Include Service Fee / Gross-Up Back-Calculate).
 *
 * - includeServiceFee = false:
 *     baseAmount  = qty * unitPrice
 *     serviceFee  = round(baseAmount * feePercent / 100) (atau nominal manual)
 *     totalAmount = baseAmount + serviceFee
 *
 * - includeServiceFee = true (Harga sudah termasuk Service Fee / Back-Calculate):
 *     totalAmount  = qty * unitPrice  (contoh: 3.500.000)
 *     netTotal     = round(totalAmount / (1 + feePercent / 100))  (contoh: 3.431.373 untuk 2%)
 *     serviceFee   = totalAmount - netTotal  (contoh: 68.627)
 *     netUnitPrice = qty > 0 ? round(netTotal / qty) : 0
 */
export function computeSalesLineAmounts({
  qty = 1,
  unitPrice = 0,
  feePercent = 0,
  serviceFee = 0,
  discount = 0,
  includeServiceFee = false,
  manualServiceFee = false
} = {}) {
  const q = Math.max(0, Number(qty) || 0);
  const inputPrice = Math.max(0, Number(unitPrice) || 0);
  const disc = Math.max(0, Number(discount) || 0);
  const pct = Math.max(0, Number(feePercent) || 0);
  const grossBase = q * inputPrice;

  if (includeServiceFee) {
    const netTotal = pct > 0 ? Math.round(grossBase / (1 + pct / 100)) : grossBase;
    const calcFee = Math.max(0, grossBase - netTotal);
    const netUnitPrice = q > 0 ? Math.round(netTotal / q) : 0;
    const totalAmount = Math.max(0, grossBase - disc);
    return {
      qty: q,
      unitPrice: inputPrice,
      netUnitPrice,
      netTotal,
      feePercent: pct,
      serviceFee: calcFee,
      discount: disc,
      amount: totalAmount
    };
  }

  let calcFee = Math.round((grossBase * pct) / 100);
  let effPct = pct;
  if (manualServiceFee) {
    calcFee = Math.max(0, Number(serviceFee) || 0);
    effPct = grossBase > 0 ? Number(((calcFee / grossBase) * 100).toFixed(2)) : 0;
  }
  const totalAmount = Math.max(0, grossBase + calcFee - disc);
  return {
    qty: q,
    unitPrice: inputPrice,
    netUnitPrice: inputPrice,
    netTotal: grossBase,
    feePercent: effPct,
    serviceFee: calcFee,
    discount: disc,
    amount: totalAmount
  };
}

/**
 * Normalisasi baris item invoice agar mendukung baik multi-item maupun faktur single-line lama.
 */
export function normalizeInvoiceItems(inv) {
  const includeFee = Boolean(inv?.includeServiceFee);
  if (Array.isArray(inv?.items) && inv.items.length > 0) {
    return inv.items.map((item, idx) => {
      const qty = Number(item.qty || 1);
      const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
      const feePercent = Number(item.feePercent || 0);
      const rawServiceFee = Number(item.serviceFee || 0);
      const discount = Number(item.discount || 0);

      const calc = computeSalesLineAmounts({
        qty,
        unitPrice,
        feePercent,
        serviceFee: rawServiceFee,
        discount,
        includeServiceFee: includeFee,
        manualServiceFee: !includeFee && rawServiceFee > 0 && feePercent === 0
      });

      const lineTotal = item.amount !== undefined ? Number(item.amount) : calc.amount;
      const netUnitPrice = item.netUnitPrice !== undefined ? Number(item.netUnitPrice) : calc.netUnitPrice;
      const serviceFee = item.serviceFee !== undefined ? Number(item.serviceFee) : calc.serviceFee;

      return {
        no: idx + 1,
        productId: item.productId || '',
        code: item.code || item.productCode || '-',
        description: item.description || item.name || inv.title || '-',
        qty,
        unit: item.unit || 'Paket',
        unitPrice,
        netUnitPrice,
        displayUnitPrice: includeFee ? netUnitPrice : unitPrice,
        feePercent,
        serviceFee,
        discount,
        salesAccountCode: item.salesAccountCode || inv.salesAccountCode || '4-1001',
        amount: lineTotal
      };
    });
  }
  const subtotal = Number(inv?.subtotal || inv?.dpp || 0);
  const discount = Number(inv?.discount || 0);
  return [
    {
      no: 1,
      code: inv?.tourCode || '-',
      description: inv?.title || 'Penjualan Barang / Jasa',
      qty: 1,
      unit: 'Paket',
      unitPrice: subtotal,
      discount,
      amount: Math.max(0, subtotal - discount)
    }
  ];
}

/**
 * Buat snapshot data invoice saat diterbitkan agar perubahan master di masa depan
 * tidak merusak dokumen invoice historis.
 */
export function buildInvoiceSnapshot({ invoice, customer, settings }) {
  const cfg = settings || loadInvoiceTemplateSettings();
  const selectedBank = cfg.bankAccounts.find(b => b.id === (invoice?.bankAccountId || cfg.defaultBankId))
    || cfg.bankAccounts[0]
    || null;

  return {
    capturedAt: new Date().toISOString(),
    company: { ...cfg.company },
    customer: {
      name: invoice?.customerName || customer?.name || '-',
      address: invoice?.billingAddress || customer?.address || '-',
      phone: customer?.phone || '-',
      email: customer?.email || '-',
      npwp: customer?.npwp || '-'
    },
    items: normalizeInvoiceItems(invoice),
    bank: selectedBank ? { ...selectedBank } : null
  };
}

