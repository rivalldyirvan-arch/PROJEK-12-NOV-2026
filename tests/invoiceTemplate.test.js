import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INVOICE_TEMPLATES,
  computeInvoiceDisplayStatus,
  normalizeInvoiceItems,
  buildInvoiceSnapshot,
  DEFAULT_INVOICE_TEMPLATE_SETTINGS
} from '../src/lib/invoiceTemplateService.js';

test('Sales Invoice Template: 3 template awal tersedia & snapshot lengkap', () => {
  assert.equal(INVOICE_TEMPLATES.length, 3);
  assert.deepEqual(
    INVOICE_TEMPLATES.map(t => t.id),
    ['corporate-professional', 'modern-minimalist', 'premium-executive']
  );

  const snap = buildInvoiceSnapshot({
    invoice: {
      invoiceNumber: 'INV-202612-001',
      customerName: 'PT Pelanggan Jaya',
      title: 'Jasa Konsultasi',
      subtotal: 10000000,
      discount: 500000
    },
    customer: { name: 'PT Pelanggan Jaya', address: 'Jakarta', npwp: '01.234.567.8-999.000' },
    settings: DEFAULT_INVOICE_TEMPLATE_SETTINGS
  });

  assert.equal(snap.company.name, DEFAULT_INVOICE_TEMPLATE_SETTINGS.company.name);
  assert.equal(snap.customer.npwp, '01.234.567.8-999.000');
  assert.equal(snap.items.length, 1);
  assert.equal(snap.items[0].amount, 9500000);
  assert.ok(snap.bank?.accountNumber);
});

test('Sales Invoice Status: menghitung Draft, Belum Dibayar, Dibayar Sebagian, Lunas, Jatuh Tempo & Dibatalkan', () => {
  const today = '2026-12-08';
  assert.equal(computeInvoiceDisplayStatus({ status: 'Draft' }, today), 'Draft');
  assert.equal(computeInvoiceDisplayStatus({ status: 'Menunggu Persetujuan' }, today), 'Menunggu Persetujuan');
  assert.equal(computeInvoiceDisplayStatus({ status: 'Void/Cancelled' }, today), 'Dibatalkan');
  assert.equal(
    computeInvoiceDisplayStatus({ status: 'Posted', totalAmount: 1000000, paidAmount: 0, remainingAmount: 1000000, dueDate: '2026-12-20' }, today),
    'Belum Dibayar'
  );
  assert.equal(
    computeInvoiceDisplayStatus({ status: 'Posted', totalAmount: 1000000, paidAmount: 400000, remainingAmount: 600000, dueDate: '2026-12-20' }, today),
    'Dibayar Sebagian'
  );
  assert.equal(
    computeInvoiceDisplayStatus({ status: 'Posted', totalAmount: 1000000, paidAmount: 0, remainingAmount: 1000000, dueDate: '2026-12-01' }, today),
    'Jatuh Tempo'
  );
  assert.equal(
    computeInvoiceDisplayStatus({ status: 'Posted', totalAmount: 1000000, paidAmount: 1000000, remainingAmount: 0, dueDate: '2026-12-01' }, today),
    'Lunas'
  );

  const multi = normalizeInvoiceItems({
    items: [
      { code: 'P1', description: 'Item A', qty: 2, unit: 'Unit', unitPrice: 500000, discount: 100000 },
      { code: 'P2', description: 'Item B', qty: 1, unit: 'Paket', unitPrice: 250000, discount: 0 }
    ]
  });
  assert.equal(multi.length, 2);
  assert.equal(multi[0].amount, 900000);
  assert.equal(multi[1].amount, 250000);
});

