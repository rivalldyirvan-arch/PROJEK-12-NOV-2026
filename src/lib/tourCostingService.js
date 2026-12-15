/**
 * Tour Costing & Project Profitability Engine (Tour Code = Project / Job Costing ID)
 */

export const TOUR_STATUSES = [
  'Draft',
  'Published',
  'Open Booking',
  'Full Booked',
  'On Going',
  'Completed',
  'Cancelled'
];

export const COSTING_METHODS = [
  { value: 'Per Pax', label: 'Per Pax (Biaya Satuan)' },
  { value: 'Per Group', label: 'Per Group / Sharing Cost' },
  { value: 'Per Room', label: 'Per Room (Kamar)' },
  { value: 'Fixed', label: 'Fixed Cost (Tetap)' }
];

export const BUDGET_CURRENCIES = [
  { code: 'IDR', label: 'IDR - Rupiah', defaultRate: 1 },
  { code: 'USD', label: 'USD - US Dollar', defaultRate: 16200 },
  { code: 'CNY', label: 'CNY - Yuan / RMB', defaultRate: 2250 },
  { code: 'EUR', label: 'EUR - Euro', defaultRate: 17500 },
  { code: 'JPY', label: 'JPY - Yen Jepang', defaultRate: 108 },
  { code: 'SGD', label: 'SGD - Dollar Singapura', defaultRate: 12100 },
  { code: 'MYR', label: 'MYR - Ringgit Malaysia', defaultRate: 3650 },
  { code: 'THB', label: 'THB - Baht Thailand', defaultRate: 475 },
  { code: 'KRW', label: 'KRW - Won Korea', defaultRate: 11.5 },
  { code: 'SAR', label: 'SAR - Riyal Saudi', defaultRate: 4320 },
  { code: 'AED', label: 'AED - Dirham UAE', defaultRate: 4410 },
  { code: 'AUD', label: 'AUD - Dollar Australia', defaultRate: 10500 },
  { code: 'GBP', label: 'GBP - Poundsterling', defaultRate: 20500 },
  { code: 'HKD', label: 'HKD - Dollar Hong Kong', defaultRate: 2080 },
  { code: 'TWD', label: 'TWD - Dollar Taiwan', defaultRate: 500 },
  { code: 'CHF', label: 'CHF - Franc Swiss', defaultRate: 18400 },
  { code: 'TRY', label: 'TRY - Lira Turki', defaultRate: 470 },
  { code: 'VND', label: 'VND - Dong Vietnam', defaultRate: 0.64 }
];

/**
 * Hitung Harga Satuan dalam IDR untuk 1 baris komponen biaya Budget Tour.
 * - Jika currency === 'IDR': menggunakan unitPrice langsung (exchangeRate = 1).
 * - Jika mata uang asing (USD, CNY, EUR, dll.): unitPrice = round(foreignUnitPrice * exchangeRate).
 */
export function resolveBudgetLineUnitPriceIdr(line = {}) {
  const currency = String(line?.currency || 'IDR').trim().toUpperCase() || 'IDR';
  if (currency === 'IDR') {
    const idrPrice = Number(line?.unitPrice) || 0;
    return {
      currency: 'IDR',
      isForeign: false,
      foreignUnitPrice: idrPrice,
      exchangeRate: 1,
      unitPrice: idrPrice
    };
  }

  const hasForeignFields = line?.foreignUnitPrice !== undefined || line?.exchangeRate !== undefined;
  const foreignUnitPrice = Number(line?.foreignUnitPrice) || 0;
  const exchangeRate = Number(line?.exchangeRate) || 0;
  const computedIdr = hasForeignFields
    ? Math.round(foreignUnitPrice * exchangeRate)
    : Number(line?.unitPrice) || 0;

  return {
    currency,
    isForeign: true,
    foreignUnitPrice,
    exchangeRate,
    unitPrice: computedIdr
  };
}

export function calculateBudgetSummary(lines = [], paxCount = 25, targetMarginPercent = 25) {
  const safePax = Math.max(1, Number(paxCount) || 1);
  const marginPct = Number(targetMarginPercent) || 0;

  let totalBudgetCost = 0;
  let perPaxCost = 0;
  let sharingCostTotal = 0;
  let fixedCostTotal = 0;

  const computedLines = (lines || []).map((line) => {
    const method = line.costingMethod || 'Per Pax';
    const qty = Number(line.qty) || 0;
    const isRoom = method === 'Per Room';
    const nights = isRoom ? Math.max(1, Number(line.nights) || 1) : 1;
    const fx = resolveBudgetLineUnitPriceIdr(line);
    const unitPrice = fx.unitPrice;

    let lineTotal = 0;
    let lineModalPerPax = 0;

    if (method === 'Per Pax') {
      // Biaya satuan per peserta: total mengikuti jumlah peserta jika qty disinkronkan atau qty * unitPrice
      const effectiveQty = qty > 0 ? qty : safePax;
      lineTotal = effectiveQty * unitPrice;
      lineModalPerPax = lineTotal / safePax;
      perPaxCost += lineModalPerPax;
    } else if (method === 'Per Room') {
      // Khusus metode Room: Qty Kamar × Lama Menginap (Malam) × Harga / Malam
      lineTotal = qty * nights * unitPrice;
      lineModalPerPax = lineTotal / safePax;
      sharingCostTotal += lineTotal;
    } else if (method === 'Per Group') {
      lineTotal = qty * unitPrice;
      lineModalPerPax = lineTotal / safePax;
      sharingCostTotal += lineTotal;
    } else {
      // Fixed Cost
      lineTotal = qty * unitPrice;
      lineModalPerPax = lineTotal / safePax;
      fixedCostTotal += lineTotal;
    }

    totalBudgetCost += lineTotal;

    return {
      ...line,
      ...fx,
      nights,
      lineTotal,
      lineModalPerPax
    };
  });

  const modalPerPax = totalBudgetCost / safePax;
  const sellingPricePerPax = Math.round(modalPerPax * (1 + marginPct / 100));
  const profitPerPax = sellingPricePerPax - modalPerPax;
  const projectedRevenue = sellingPricePerPax * safePax;
  const projectedProfit = projectedRevenue - totalBudgetCost;

  return {
    paxCount: safePax,
    computedLines,
    totalBudgetCost,
    perPaxCost,
    sharingCostTotal,
    fixedCostTotal,
    modalPerPax,
    marginPercent: marginPct,
    sellingPricePerPax,
    profitPerPax,
    projectedRevenue,
    projectedProfit
  };
}

/**
 * Hitung profitabilitas dan 8 laporan manajerial berbasis Tour Code
 */
export function buildTourAnalytics({
  tours = [],
  budgets = [],
  bookings = [],
  purchaseRequests = [],
  salesInvoices = [],
  vendorList = [],
  productList = []
}) {
  // 1. Per-Tour Metrics
  const tourMetrics = tours.map((tour) => {
    const code = tour.tourCode;
    const budgetObj = budgets.find(b => b.tourCode === code);
    const tourBookings = bookings.filter(b => b.tourCode === code && b.status !== 'Cancelled');
    const bookedSeats = tourBookings.reduce((s, b) => s + (Number(b.seats) || 0), 0);
    const quota = Number(tour.quota) || 0;
    const availableSeats = Math.max(0, quota - bookedSeats);
    const occupancyPercent = quota > 0 ? Math.min(100, (bookedSeats / quota) * 100) : 0;

    // Budget
    const effectivePax = bookedSeats > 0 ? bookedSeats : (Number(budgetObj?.paxCount) || quota || 1);
    const budgetCalc = budgetObj
      ? calculateBudgetSummary(budgetObj.lines || [], effectivePax, budgetObj.targetMarginPercent || 25)
      : { totalBudgetCost: 0, modalPerPax: 0, sellingPricePerPax: 0, profitPerPax: 0, marginPercent: 0 };

    // Actual Cost from Purchase Requests (Disetujui, Sebagian Dibayar, Lunas)
    const activePRs = purchaseRequests.filter(
      pr => pr.tourCode === code && ['Disetujui', 'Disetujui - Belum Dibayar', 'Sebagian Dibayar', 'Dibayar Sebagian', 'Lunas'].includes(pr.status)
    );
    const actualCost = activePRs.reduce((s, pr) => s + (Number(pr.dpp) || Number(pr.subtotal) || 0), 0);

    // Revenue from Sales Invoices (Posted / Lunas / Belum Lunas, excluding Draft)
    const activeInvoices = salesInvoices.filter(
      inv => inv.tourCode === code && inv.status !== 'Draft' && inv.status !== 'Dibatalkan'
    );
    const invoiceRevenue = activeInvoices.reduce((s, inv) => s + (Number(inv.dpp) || Number(inv.subtotal) || Number(inv.totalAmount) || 0), 0);
    // Fallback revenue from confirmed bookings if no invoice yet
    const bookingRevenue = tourBookings.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
    const revenue = invoiceRevenue > 0 ? invoiceRevenue : bookingRevenue;

    const profit = revenue - actualCost;
    const marginPercent = revenue > 0 ? (profit / revenue) * 100 : 0;

    return {
      tour,
      tourCode: code,
      name: tour.name,
      category: tour.category,
      status: tour.status,
      quota,
      bookedSeats,
      availableSeats,
      occupancyPercent,
      budgetCost: budgetCalc.totalBudgetCost,
      actualCost,
      revenue,
      profit,
      marginPercent,
      modalPerPax: budgetCalc.modalPerPax,
      sellingPricePerPax: budgetCalc.sellingPricePerPax,
      profitPerPax: budgetCalc.profitPerPax,
      targetMarginPercent: budgetCalc.marginPercent,
      budgetObj,
      activePRs,
      activeInvoices
    };
  });

  // 2. Budget vs Actual per Category (across all tours)
  const bvaMap = new Map();
  budgets.forEach(b => {
    (b.lines || []).forEach(line => {
      const cat = line.category || 'Lain-lain';
      if (!bvaMap.has(cat)) {
        bvaMap.set(cat, { category: cat, budget: 0, actual: 0 });
      }
      const qty = Number(line.qty) || 0;
      const nights = line.costingMethod === 'Per Room' ? Math.max(1, Number(line.nights) || 1) : 1;
      const price = Number(line.unitPrice) || 0;
      bvaMap.get(cat).budget += qty * nights * price;
    });
  });

  purchaseRequests
    .filter(pr => pr.tourCode && ['Disetujui', 'Disetujui - Belum Dibayar', 'Sebagian Dibayar', 'Dibayar Sebagian', 'Lunas'].includes(pr.status))
    .forEach(pr => {
      (pr.items || []).forEach(it => {
        const prod = productList.find(p => p.id === it.productId);
        const cat = it.category || prod?.category || 'Operasional Tour';
        if (!bvaMap.has(cat)) {
          bvaMap.set(cat, { category: cat, budget: 0, actual: 0 });
        }
        bvaMap.get(cat).actual += Number(it.subtotal) || 0;
      });
    });

  const budgetVsActual = Array.from(bvaMap.values()).map(row => {
    const variance = row.actual - row.budget;
    const deviationPercent = row.budget > 0 ? (variance / row.budget) * 100 : 0;
    return { ...row, variance, deviationPercent };
  });

  // 3. Ranking Profit Tour
  const profitRanking = [...tourMetrics].sort((a, b) => b.profit - a.profit);

  // 4. Tour yang Rugi
  const lossMakingTours = tourMetrics.filter(t => t.profit < 0);

  // 5. Vendor Cost Analysis (for transactions with Tour Code)
  const vendorCostMap = new Map();
  let totalVendorSpend = 0;
  purchaseRequests
    .filter(pr => pr.tourCode && ['Disetujui', 'Disetujui - Belum Dibayar', 'Sebagian Dibayar', 'Dibayar Sebagian', 'Lunas'].includes(pr.status))
    .forEach(pr => {
      const vName = pr.vendorName || vendorList.find(v => v.id === pr.vendorId)?.name || 'Vendor Lainnya';
      const amt = Number(pr.dpp) || Number(pr.subtotal) || 0;
      totalVendorSpend += amt;
      if (!vendorCostMap.has(vName)) {
        vendorCostMap.set(vName, { vendorName: vName, txCount: 0, totalCost: 0 });
      }
      const entry = vendorCostMap.get(vName);
      entry.txCount += 1;
      entry.totalCost += amt;
    });

  const vendorCostAnalysis = Array.from(vendorCostMap.values())
    .map(v => ({
      ...v,
      percentage: totalVendorSpend > 0 ? (v.totalCost / totalVendorSpend) * 100 : 0
    }))
    .sort((a, b) => b.totalCost - a.totalCost);

  // 6. Hotel Cost per Peserta
  const hotelCostRows = [];
  tourMetrics.forEach(tm => {
    const hotelMap = new Map();
    tm.activePRs.forEach(pr => {
      (pr.items || []).forEach(it => {
        const desc = `${it.category || ''} ${it.description || ''}`.toLowerCase();
        if (desc.includes('hotel') || desc.includes('akomodasi') || desc.includes('kamar')) {
          const hotelName = pr.vendorName || it.description || 'Hotel';
          if (!hotelMap.has(hotelName)) {
            hotelMap.set(hotelName, 0);
          }
          hotelMap.set(hotelName, hotelMap.get(hotelName) + (Number(it.subtotal) || 0));
        }
      });
    });

    // Fallback to budget hotel lines if no actual PR yet
    if (hotelMap.size === 0 && tm.budgetObj) {
      (tm.budgetObj.lines || []).forEach(line => {
        if ((line.category || '').toLowerCase().includes('hotel') || (line.productName || '').toLowerCase().includes('hotel')) {
          const hotelName = line.vendorName || line.productName || 'Hotel';
          const nights = line.costingMethod === 'Per Room' ? Math.max(1, Number(line.nights) || 1) : 1;
          hotelMap.set(hotelName, (hotelMap.get(hotelName) || 0) + ((Number(line.qty) || 0) * nights * (Number(line.unitPrice) || 0)));
        }
      });
    }

    const pax = tm.bookedSeats > 0 ? tm.bookedSeats : (tm.quota || 1);
    hotelMap.forEach((totalHotelCost, hotelName) => {
      hotelCostRows.push({
        tourCode: tm.tourCode,
        tourName: tm.name,
        hotelName,
        totalHotelCost,
        paxCount: pax,
        costPerPax: pax > 0 ? totalHotelCost / pax : 0
      });
    });
  });

  return {
    tourMetrics,
    budgetVsActual,
    profitRanking,
    lossMakingTours,
    vendorCostAnalysis,
    hotelCostRows
  };
}
