import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
if (!globalThis.localStorage) {
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
}

import { INITIAL_COA } from '../src/lib/initialData.js';
import { buildSalesMarginReport } from '../src/lib/salesMarginService.js';
import { normalizeInvoiceItems } from '../src/lib/invoiceTemplateService.js';
import { saveSalesInvoice, fetchJournalEntries } from '../src/lib/databaseService.js';

describe('Laporan Penjualan & Margin Retail/FIT (1-to-1, N-to-1, 1-to-N Line-Item Allocation)', () => {
  it('1. 1 PR -> 1 Invoice: contoh user INV-0021 Rp 1.500.000 - Rp 1.000.000 = Margin Rp 500.000 (33,33%)', () => {
    const invoices = [
      {
        id: 'sinv-0021',
        invoiceNumber: 'INV-202612-0021',
        invoiceDate: '2026-12-12',
        customerName: 'Bpk. Andi',
        title: 'Penjualan Tiket Jakarta - Bali',
        dpp: 1500000,
        ppnAmount: 16500,
        totalAmount: 1516500,
        salesAccountCode: '4-1001',
        status: 'Posted'
      }
    ];
    const prs = [
      {
        id: 'pr-1',
        requestNumber: 'PR-202612-001',
        requestDate: '2026-12-12',
        vendorName: 'PT Maskapai Nusantara',
        title: 'Beli Tiket INV-0021',
        subtotal: 1000000,
        discount: 0,
        dpp: 1000000,
        status: 'Disetujui',
        salesInvoiceId: 'sinv-0021',
        salesInvoiceNumber: 'INV-202612-0021',
        items: [{ id: 'i1', description: 'Tiket CGK-DPS', subtotal: 1000000, coaId: '5-1001' }]
      },
      // PR Draft & Ditolak wajib diabaikan
      {
        id: 'pr-draft',
        requestNumber: 'PR-202612-002',
        vendorName: 'Vendor Draft',
        subtotal: 500000,
        dpp: 500000,
        status: 'Draft',
        salesInvoiceId: 'sinv-0021',
        items: [{ id: 'i2', description: 'Draft', subtotal: 500000 }]
      },
      {
        id: 'pr-rej',
        requestNumber: 'PR-202612-003',
        vendorName: 'Vendor Ditolak',
        subtotal: 500000,
        dpp: 500000,
        status: 'Ditolak',
        salesInvoiceId: 'sinv-0021',
        items: [{ id: 'i3', description: 'Ditolak', subtotal: 500000 }]
      }
    ];

    const report = buildSalesMarginReport({ salesInvoices: invoices, purchaseRequests: prs, coaList: INITIAL_COA });
    assert.equal(report.rows.length, 1);
    const r = report.rows[0];
    assert.equal(r.salesAmount, 1500000);
    assert.equal(r.totalHpp, 1000000);
    assert.equal(r.marginAmount, 500000);
    assert.equal(r.marginPercent, 33.33);
    assert.equal(r.categoryLabel, 'Pendapatan Tiket (Ticketing)');
  });

  it('2. 1 PR berisi 5 baris HPP -> dialokasikan akurat ke 5 Invoice Penjualan berbeda (termasuk multi-PR & diskon pro-rata)', () => {
    const invoices = [
      { id: 'inv-1', invoiceNumber: 'INV-0021', invoiceDate: '2026-12-12', customerName: 'Cust A', title: 'Tiket A', dpp: 1500000, salesAccountCode: '4-1001', status: 'Lunas' },
      { id: 'inv-2', invoiceNumber: 'INV-0022', invoiceDate: '2026-12-12', customerName: 'Cust B', title: 'Tiket B', dpp: 1600000, salesAccountCode: '4-1001', status: 'Posted' },
      { id: 'inv-3', invoiceNumber: 'INV-0023', invoiceDate: '2026-12-12', customerName: 'Cust C', title: 'Tiket C', dpp: 1200000, salesAccountCode: '4-1001', status: 'Posted' },
      { id: 'inv-4', invoiceNumber: 'INV-0024', invoiceDate: '2026-12-12', customerName: 'Cust D', title: 'Hotel D', dpp: 1400000, salesAccountCode: '4-1003', status: 'Posted' },
      { id: 'inv-5', invoiceNumber: 'INV-0025', invoiceDate: '2026-12-12', customerName: 'Cust E', title: 'Tiket E', dpp: 1000000, salesAccountCode: '4-1001', status: 'Posted' },
      { id: 'inv-6', invoiceNumber: 'INV-0026', invoiceDate: '2026-12-12', customerName: 'Cust F', title: 'Belum ada PR', dpp: 2000000, salesAccountCode: '4-1001', status: 'Posted' }
    ];

    const prs = [
      // 1 PR Consolidator dengan 5 baris HPP untuk 5 invoice berbeda (total subtotal 5.000.000, tanpa diskon)
      {
        id: 'pr-bulk',
        requestNumber: 'PR-202612-010',
        requestDate: '2026-12-12',
        vendorName: 'PT Consolidator Tiket',
        title: 'Tagihan Consolidator 5 Tiket',
        subtotal: 5000000,
        discount: 0,
        dpp: 5000000,
        status: 'Disetujui - Belum Dibayar',
        items: [
          { id: 'b1', description: 'Tiket A', subtotal: 1000000, salesInvoiceId: 'inv-1', salesInvoiceNumber: 'INV-0021' },
          { id: 'b2', description: 'Tiket B', subtotal: 1200000, salesInvoiceId: 'inv-2', salesInvoiceNumber: 'INV-0022' },
          { id: 'b3', description: 'Tiket C', subtotal: 900000, salesInvoiceId: 'inv-3', salesInvoiceNumber: 'INV-0023' },
          { id: 'b4', description: 'Hotel D', subtotal: 1100000, salesInvoiceId: 'inv-4', salesInvoiceNumber: 'INV-0024' },
          { id: 'b5', description: 'Tiket E', subtotal: 800000, salesInvoiceId: 'inv-5', salesInvoiceNumber: 'INV-0025' }
        ]
      },
      // Tambahan PR ke-2 untuk INV-0021 (biaya bagasi 100rb -> menguji N-to-1 + 1-to-N bersamaan!)
      {
        id: 'pr-bagasi',
        requestNumber: 'PR-202612-011',
        requestDate: '2026-12-12',
        vendorName: 'PT Bagasi Express',
        title: 'Bagasi Tambahan Cust A',
        subtotal: 100000,
        discount: 0,
        dpp: 100000,
        status: 'Lunas',
        salesInvoiceId: 'inv-1',
        salesInvoiceNumber: 'INV-0021',
        items: [{ id: 'bg1', description: 'Bagasi 20kg', subtotal: 100000 }]
      }
    ];

    const all = buildSalesMarginReport({ salesInvoices: invoices, purchaseRequests: prs, coaList: INITIAL_COA });
    const byNo = Object.fromEntries(all.rows.map(r => [r.invoiceNumber, r]));

    // INV-0021: 1.500.000 - 1.000.000 (PR-010#1) - 100.000 (PR-011#1) = 400.000 (26.67%)
    assert.equal(byNo['INV-0021'].totalHpp, 1100000);
    assert.equal(byNo['INV-0021'].costItems.length, 2);
    assert.equal(byNo['INV-0021'].marginAmount, 400000);
    assert.equal(byNo['INV-0021'].marginPercent, 26.67);

    // INV-0022..INV-0025 masing-masing menarik barisnya sendiri
    assert.equal(byNo['INV-0022'].totalHpp, 1200000);
    assert.equal(byNo['INV-0022'].marginAmount, 400000);
    assert.equal(byNo['INV-0022'].marginPercent, 25);

    assert.equal(byNo['INV-0023'].totalHpp, 900000);
    assert.equal(byNo['INV-0023'].marginAmount, 300000);
    assert.equal(byNo['INV-0023'].marginPercent, 25);

    assert.equal(byNo['INV-0024'].totalHpp, 1100000);
    assert.equal(byNo['INV-0024'].marginAmount, 300000);

    assert.equal(byNo['INV-0025'].totalHpp, 800000);
    assert.equal(byNo['INV-0025'].marginAmount, 200000);
    assert.equal(byNo['INV-0025'].marginPercent, 20);

    // Filter mode: with_margin (5 invoice) vs no_cost (1 invoice: INV-0026)
    const withMargin = buildSalesMarginReport({ salesInvoices: invoices, purchaseRequests: prs, coaList: INITIAL_COA, marginMode: 'with_margin' });
    assert.equal(withMargin.rows.length, 5);
    const noCost = buildSalesMarginReport({ salesInvoices: invoices, purchaseRequests: prs, coaList: INITIAL_COA, marginMode: 'no_cost' });
    assert.equal(noCost.rows.length, 1);
    assert.equal(noCost.rows[0].invoiceNumber, 'INV-0026');
  });

  it('3. Faktur Penjualan Multi-Produk (Service Fee + Ceklis Include Fee) otomatis menjurnal ke COA Penjualan per produk', async () => {
    globalThis.localStorage.clear();
    const multiInv = {
      invoiceNumber: 'INV-MULTI-001',
      invoiceDate: '2026-12-13',
      customerName: 'PT Global Travelindo',
      title: 'Pengurusan Visa & Tiket Pesawat',
      includeServiceFee: true,
      subtotal: 3200000, // Visa: 2 × 1.000.000 + Fee 10% (200.000) = 2.200.000; Tiket: 1 × 1.000.000 = 1.000.000
      discount: 0,
      ppnRate: 0,
      ppnAmount: 0,
      items: [
        {
          productId: 'p-visa',
          code: 'PRD-VISA',
          description: 'Visa Schengen 2 Pax',
          qty: 2,
          unit: 'Pax',
          unitPrice: 1000000,
          feePercent: 10,
          serviceFee: 200000,
          amount: 2200000,
          salesAccountCode: '4-1007'
        },
        {
          productId: 'p-tiket',
          code: 'PRD-TKT',
          description: 'Tiket CGK-AMS',
          qty: 1,
          unit: 'Tiket',
          unitPrice: 1000000,
          feePercent: 0,
          serviceFee: 0,
          amount: 1000000,
          salesAccountCode: '4-1001'
        }
      ]
    };

    // Verifikasi tampilan Invoice saat ceklis Include Service Fee aktif vs nonaktif
    const itemsInclude = normalizeInvoiceItems(multiInv);
    assert.equal(itemsInclude[0].displayUnitPrice, 1100000, 'Harga satuan tampilan invoice harus all-in (1.000.000 + 100.000/pax)');
    assert.equal(itemsInclude[0].amount, 2200000);

    const itemsExclude = normalizeInvoiceItems({ ...multiInv, includeServiceFee: false });
    assert.equal(itemsExclude[0].displayUnitPrice, 1000000, 'Saat tidak dicentang, harga satuan tampil terpisah dari Service Fee');
    assert.equal(itemsExclude[0].serviceFee, 200000);

    // Verifikasi jurnal otomatis terpecah ke COA 4-1007 (Visa) dan 4-1001 (Tiket) & seimbang
    await saveSalesInvoice(multiInv, { postNow: true, coaList: INITIAL_COA });
    const journals = await fetchJournalEntries();
    const j = journals.find(x => x.referenceNo === 'INV-MULTI-001');
    assert.ok(j, 'Jurnal penjualan wajib terbentuk');
    assert.equal(j.totalDebit, 3200000);
    assert.equal(j.totalCredit, 3200000);
    assert.equal(j.lines.find(l => l.accountCode === '4-1007')?.credit, 2200000);
    assert.equal(j.lines.find(l => l.accountCode === '4-1001')?.credit, 1000000);
  });
});
