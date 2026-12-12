/**
 * Retail / FIT Sales Margin & Invoice-Level Job Costing Engine
 *
 * Mendukung 3 skenario relasi Pembelian (PR) -> Penjualan (Sales Invoice):
 * 1. 1 PR -> 1 Invoice (header atau 1 baris item)
 * 2. Banyak PR -> 1 Invoice (multi biaya dari beberapa vendor untuk 1 invoice)
 * 3. 1 PR -> Banyak Invoice (1 tagihan vendor berisi N baris HPP untuk N invoice penjualan berbeda)
 *
 * Menggunakan DPP (tanpa PPN) agar margin akurat secara akuntansi, serta alokasi pro-rata
 * apabila PR memiliki diskon header.
 */

export const VALID_COST_PR_STATUSES = new Set([
  'Disetujui',
  'Disetujui - Belum Dibayar',
  'Sebagian Dibayar',
  'Dibayar Sebagian',
  'Lunas'
]);

const EXCLUDED_INVOICE_STATUSES = new Set([
  'Draft',
  'Dibatalkan',
  'Void',
  'Void/Cancelled',
  'Cancelled'
]);

function normalizeRef(val) {
  return String(val || '').trim().toUpperCase();
}

/**
 * Hitung alokasi DPP per baris item pada sebuah PR secara pro-rata terhadap diskon header.
 */
export function allocatePurchaseRequestLineCosts(pr) {
  const rawSubtotal = Number(pr.subtotal) || 0;
  const dpp = pr.dpp !== undefined && pr.dpp !== null ? Number(pr.dpp) : rawSubtotal;
  const items = Array.isArray(pr.items) ? pr.items : [];
  const activeItems = items
    .map((it, idx) => ({ item: it, lineNo: idx + 1, sub: Number(it.subtotal) || 0 }))
    .filter(x => x.sub > 0);

  if (activeItems.length === 0) {
    if (dpp <= 0) return [];
    const targetId = pr.salesInvoiceId || '';
    const targetNo = pr.salesInvoiceNumber || '';
    if (!targetId && !targetNo) return [];
    return [
      {
        prId: pr.id,
        prNumber: pr.requestNumber || pr.id,
        prDate: pr.requestDate || '',
        vendorName: pr.vendorName || '-',
        prStatus: pr.status || '',
        lineNo: 1,
        description: pr.title || 'Biaya Pembelian',
        category: '',
        coaCode: pr.coaDebitAccount || '',
        salesInvoiceId: targetId,
        salesInvoiceNumber: targetNo,
        amount: dpp
      }
    ];
  }

  const itemsSum = activeItems.reduce((s, x) => s + x.sub, 0);
  const ratio = itemsSum > 0 ? dpp / itemsSum : 1;
  let allocatedDpp = 0;
  const result = [];

  activeItems.forEach((entry, idx) => {
    const isLast = idx === activeItems.length - 1;
    const itemDpp = isLast ? Math.max(0, dpp - allocatedDpp) : Math.round(entry.sub * ratio);
    allocatedDpp += itemDpp;
    if (itemDpp <= 0) return;

    const targetId = entry.item.salesInvoiceId || pr.salesInvoiceId || '';
    const targetNo = entry.item.salesInvoiceNumber || pr.salesInvoiceNumber || '';
    if (!targetId && !targetNo) return;

    result.push({
      prId: pr.id,
      prNumber: pr.requestNumber || pr.id,
      prDate: pr.requestDate || '',
      vendorName: pr.vendorName || '-',
      prStatus: pr.status || '',
      lineNo: entry.lineNo,
      description: entry.item.description || pr.title || `Item #${entry.lineNo}`,
      category: entry.item.category || '',
      coaCode: entry.item.coaId || pr.coaDebitAccount || '',
      salesInvoiceId: targetId,
      salesInvoiceNumber: targetNo,
      amount: itemDpp
    });
  });

  return result;
}

/**
 * Bangun Laporan Penjualan & Margin per Invoice (Retail / FIT maupun Tour)
 */
export function buildSalesMarginReport({
  salesInvoices = [],
  purchaseRequests = [],
  coaList = [],
  startDate = '',
  endDate = '',
  categoryFilter = 'Semua',
  customerFilter = 'Semua',
  searchTerm = '',
  marginMode = 'all' // 'all' | 'with_margin' | 'no_cost' | 'loss'
} = {}) {
  const coaMap = new Map((coaList || []).map(c => [c.code, c.name]));

  // 1. Kumpulkan seluruh biaya HPP dari PR yang valid (bukan Draft / Menunggu / Ditolak)
  const validPRs = (purchaseRequests || []).filter(pr => VALID_COST_PR_STATUSES.has(pr.status));
  const costsByInvoiceId = new Map();
  const costsByInvoiceNumber = new Map();

  for (const pr of validPRs) {
    const allocatedLines = allocatePurchaseRequestLineCosts(pr);
    for (const line of allocatedLines) {
      if (line.salesInvoiceId) {
        if (!costsByInvoiceId.has(line.salesInvoiceId)) costsByInvoiceId.set(line.salesInvoiceId, []);
        costsByInvoiceId.get(line.salesInvoiceId).push(line);
      } else if (line.salesInvoiceNumber) {
        const key = normalizeRef(line.salesInvoiceNumber);
        if (!costsByInvoiceNumber.has(key)) costsByInvoiceNumber.set(key, []);
        costsByInvoiceNumber.get(key).push(line);
      }
    }
  }

  // 2. Proses seluruh Sales Invoice aktif
  const activeInvoices = (salesInvoices || []).filter(
    inv => !EXCLUDED_INVOICE_STATUSES.has(inv.status)
  );

  const allCategories = new Set();
  const allCustomers = new Set();

  const computedRows = activeInvoices.map(inv => {
    const byId = costsByInvoiceId.get(inv.id) || [];
    const byNo = costsByInvoiceNumber.get(normalizeRef(inv.invoiceNumber)) || [];
    // Gabungkan tanpa duplikat (jika suatu line cocok id & number)
    const seen = new Set();
    const costItems = [...byId, ...byNo].filter(c => {
      const k = `${c.prId}:${c.lineNo}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const salesAmount = Number(
      inv.dpp !== undefined && inv.dpp !== null
        ? inv.dpp
        : (inv.subtotal !== undefined ? inv.subtotal : inv.totalAmount)
    ) || 0;
    const totalHpp = costItems.reduce((s, c) => s + (Number(c.amount) || 0), 0);
    const marginAmount = salesAmount - totalHpp;
    const marginPercent = salesAmount > 0 ? Number(((marginAmount / salesAmount) * 100).toFixed(2)) : 0;

    const categoryLabel =
      coaMap.get(inv.salesAccountCode) ||
      inv.items?.[0]?.category ||
      (inv.tourCode ? 'Pendapatan Paket Tour' : 'Penjualan Umum');

    allCategories.add(categoryLabel);
    if (inv.customerName) allCustomers.add(inv.customerName);

    const hasCost = costItems.length > 0 && totalHpp > 0;
    const marginStatus = !hasCost ? 'no_cost' : (marginAmount < 0 ? 'loss' : 'positive');

    return {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate || '',
      customerName: inv.customerName || '-',
      title: inv.title || '-',
      tourCode: inv.tourCode || '',
      salesAccountCode: inv.salesAccountCode || '',
      categoryLabel,
      invoiceStatus: inv.status || 'Posted',
      salesAmount,
      ppnAmount: Number(inv.ppnAmount || 0),
      totalInvoice: Number(inv.totalAmount || salesAmount),
      totalHpp,
      costItems,
      costCount: costItems.length,
      marginAmount,
      marginPercent,
      hasCost,
      marginStatus
    };
  });

  // 3. Terapkan filter UI
  const q = String(searchTerm || '').trim().toLowerCase();
  const filteredRows = computedRows.filter(row => {
    if (startDate && row.invoiceDate && row.invoiceDate < startDate) return false;
    if (endDate && row.invoiceDate && row.invoiceDate > endDate) return false;
    if (categoryFilter && categoryFilter !== 'Semua' && row.categoryLabel !== categoryFilter) return false;
    if (customerFilter && customerFilter !== 'Semua' && row.customerName !== customerFilter) return false;
    if (marginMode === 'with_margin' && !row.hasCost) return false;
    if (marginMode === 'no_cost' && row.hasCost) return false;
    if (marginMode === 'loss' && row.marginAmount >= 0) return false;
    if (q) {
      const hay = `${row.invoiceNumber} ${row.customerName} ${row.title} ${row.categoryLabel} ${row.tourCode} ${row.costItems.map(c => `${c.prNumber} ${c.vendorName} ${c.description}`).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // 4. Ringkasan agregat
  const totalSales = filteredRows.reduce((s, r) => s + r.salesAmount, 0);
  const totalHpp = filteredRows.reduce((s, r) => s + r.totalHpp, 0);
  const totalMargin = totalSales - totalHpp;
  const avgMarginPercent = totalSales > 0 ? Number(((totalMargin / totalSales) * 100).toFixed(2)) : 0;

  return {
    rows: filteredRows,
    summary: {
      invoiceCount: filteredRows.length,
      totalSales,
      totalHpp,
      totalMargin,
      avgMarginPercent,
      withCostCount: filteredRows.filter(r => r.hasCost).length,
      noCostCount: filteredRows.filter(r => !r.hasCost).length,
      lossCount: filteredRows.filter(r => r.marginAmount < 0).length
    },
    categories: Array.from(allCategories).sort(),
    customers: Array.from(allCustomers).sort()
  };
}
