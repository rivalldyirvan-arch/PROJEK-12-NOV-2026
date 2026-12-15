import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BUDGET_CURRENCIES,
  resolveBudgetLineUnitPriceIdr,
  calculateBudgetSummary
} from '../src/lib/tourCostingService.js';

describe('Budget Tour Multi-Currency & Kurs Otomatis ke Harga Satuan (IDR)', () => {
  it('1. Menghitung Harga Satuan (IDR) otomatis dari Harga Valas × Kurs (CNY, USD, desimal) serta mempertahankan IDR langsung', () => {
    assert.ok(BUDGET_CURRENCIES.some((c) => c.code === 'IDR'));
    assert.ok(BUDGET_CURRENCIES.some((c) => c.code === 'USD'));
    assert.ok(BUDGET_CURRENCIES.some((c) => c.code === 'CNY'));

    // Baris IDR langsung
    const idrResolved = resolveBudgetLineUnitPriceIdr({
      currency: 'IDR',
      unitPrice: 850000
    });
    assert.equal(idrResolved.isForeign, false);
    assert.equal(idrResolved.exchangeRate, 1);
    assert.equal(idrResolved.unitPrice, 850000);

    // Baris CNY: 350 CNY × 2.250 = Rp 787.500
    const cnyResolved = resolveBudgetLineUnitPriceIdr({
      currency: 'CNY',
      foreignUnitPrice: 350,
      exchangeRate: 2250
    });
    assert.equal(cnyResolved.isForeign, true);
    assert.equal(cnyResolved.unitPrice, 787500);

    // Baris USD desimal: 125.50 USD × 16.200 = Rp 2.033.100
    const usdResolved = resolveBudgetLineUnitPriceIdr({
      currency: 'USD',
      foreignUnitPrice: 125.5,
      exchangeRate: 16200
    });
    assert.equal(usdResolved.unitPrice, 2033100);
  });

  it('2. Mengintegrasikan multi-mata uang pada Per Pax, Per Room (Qty Kamar × Malam × Valas × Kurs), & Fixed Cost ke Total Modal & Harga Jual/Pax', () => {
    const lines = [
      // 1. Tiket Pesawat (USD, Per Pax): 20 Pax × (400 USD × 16.000 = Rp 6.400.000) = Rp 128.000.000
      {
        id: 'l-1',
        productName: 'Tiket Pesawat Group',
        costingMethod: 'Per Pax',
        qty: 20,
        currency: 'USD',
        foreignUnitPrice: 400,
        exchangeRate: 16000
      },
      // 2. Hotel Kunming (CNY, Per Room): 10 Kamar × 4 Malam × (380 CNY × 2.250 = Rp 855.000) = Rp 34.200.000
      {
        id: 'l-2',
        productName: 'Hotel Kunming 4*',
        costingMethod: 'Per Room',
        qty: 10,
        nights: 4,
        currency: 'CNY',
        foreignUnitPrice: 380,
        exchangeRate: 2250
      },
      // 3. Handling & Perlengkapan Lokal (IDR, Per Pax): 20 Pax × Rp 500.000 = Rp 10.000.000
      {
        id: 'l-3',
        productName: 'Visa & Handling Bandara',
        costingMethod: 'Per Pax',
        qty: 20,
        currency: 'IDR',
        unitPrice: 500000
      }
    ];

    const summary = calculateBudgetSummary(lines, 20, 25);

    assert.equal(summary.computedLines[0].unitPrice, 6400000);
    assert.equal(summary.computedLines[0].lineTotal, 128000000);

    assert.equal(summary.computedLines[1].unitPrice, 855000);
    assert.equal(summary.computedLines[1].lineTotal, 34200000);

    assert.equal(summary.computedLines[2].unitPrice, 500000);
    assert.equal(summary.computedLines[2].lineTotal, 10000000);

    // Total Modal: 128.000.000 + 34.200.000 + 10.000.000 = 172.200.000
    assert.equal(summary.totalBudgetCost, 172200000);
    // Modal / Pax: 172.200.000 / 20 = 8.610.000
    assert.equal(summary.modalPerPax, 8610000);
    // Harga Jual / Pax (+25%): 10.762.500
    assert.equal(summary.sellingPricePerPax, 10762500);
  });
});
