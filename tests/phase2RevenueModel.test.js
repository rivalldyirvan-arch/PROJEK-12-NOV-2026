import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  splitRevenueModel,
  buildRevenueInvoiceJournalLines,
  buildRevenueRecognitionLines
} from '../src/lib/revenueModelService.js';

const sumLines = (lines) => ({
  debit: lines.reduce((s, l) => s + Number(l.debit || 0), 0),
  credit: lines.reduce((s, l) => s + Number(l.credit || 0), 0)
});

describe('Fase 2 (B.1) — Model Pendapatan Agen vs Principal & Titipan Supplier', () => {
  it('1. Model Agen hanya mengakui fee/komisi sebagai pendapatan & memisahkan titipan supplier', () => {
    const res = splitRevenueModel({ revenueModel: 'Agen', totalGross: 10000000, supplierCost: 8500000 });
    assert.equal(res.revenueModel, 'Agen');
    assert.equal(res.supplierEscrowAmount, 8500000);
    assert.equal(res.agencyFeeAmount, 1500000);
    assert.equal(res.recognizedRevenueAmount, 1500000);
    assert.equal(res.cogsAmount, 0);
  });

  it('2. Model Principal mengakui nilai bruto sebagai pendapatan & biaya supplier sebagai HPP', () => {
    const res = splitRevenueModel({ revenueModel: 'Principal', totalGross: 10000000, supplierCost: 8500000 });
    assert.equal(res.revenueModel, 'Principal');
    assert.equal(res.supplierEscrowAmount, 0);
    assert.equal(res.recognizedRevenueAmount, 10000000);
    assert.equal(res.cogsAmount, 8500000);
  });

  it('3. Jurnal penerbitan invoice & pengakuan pendapatan model Agen seimbang (Debit === Kredit)', () => {
    const inv = buildRevenueInvoiceJournalLines({
      revenueModel: 'Agen',
      totalGross: 10000000,
      supplierCost: 8500000,
      description: 'Tour Kunming'
    });
    const invSum = sumLines(inv.lines);
    assert.equal(invSum.debit, invSum.credit);
    assert.equal(invSum.debit, 10000000);

    const rec = buildRevenueRecognitionLines({
      revenueModel: 'Agen',
      totalGross: 10000000,
      supplierCost: 8500000,
      description: 'Tour Kunming'
    });
    const recSum = sumLines(rec.lines);
    assert.equal(recSum.debit, recSum.credit);
    assert.equal(recSum.credit, 1500000);
  });

  it('4. Migrasi SQL Fase 2 memuat revenue_model CHECK Agen/Principal & mapping COA baru', () => {
    const sql = fs.readFileSync('supabase/migration_phase2_revenue_model.sql', 'utf8');
    assert.match(sql, /revenue_model/);
    assert.match(sql, /'Agen',\s*'Principal'/);
    assert.match(sql, /supplier_escrow_payable/);
    assert.match(sql, /cancellation_fee_revenue/);
    assert.match(sql, /customer_refund_payable/);
    assert.match(sql, /fx_gain_realized/);
    assert.match(sql, /fx_loss_realized/);
  });
});

