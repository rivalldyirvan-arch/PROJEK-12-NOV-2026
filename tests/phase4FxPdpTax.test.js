import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calculateRealizedFxDiff, buildFxArPaymentJournalLines } from '../src/lib/fxRateService.js';

const sum = (lines, key) => lines.reduce((s, l) => s + Number(l[key] || 0), 0);

describe('Fase 4 (B.3, B.6, B.8) — Kurs, UU PDP & Aturan Pajak Bertanggal Berlaku', () => {
  it('1. Selisih kurs terealisasi (laba & rugi) menghasilkan jurnal seimbang Debit === Kredit', () => {
    const gain = buildFxArPaymentJournalLines({ foreignAmount: 1000, invoiceRate: 15500, paymentRate: 15800 });
    assert.equal(gain.calc.type, 'Gain');
    assert.equal(gain.calc.diffIdr, 300000);
    assert.equal(sum(gain.lines, 'debit'), sum(gain.lines, 'credit'));

    const loss = buildFxArPaymentJournalLines({ foreignAmount: 1000, invoiceRate: 15800, paymentRate: 15500 });
    assert.equal(loss.calc.type, 'Loss');
    assert.equal(loss.calc.diffIdr, -300000);
    assert.equal(sum(loss.lines, 'debit'), sum(loss.lines, 'credit'));
  });

  it('2. Migrasi SQL Fase 4 aman: tanpa USING (true), SECURITY DEFINER + search_path, UU PDP & aturan pajak bertanggal', () => {
    const sql = fs.readFileSync('supabase/migration_phase4_fx_pdp_taxrules.sql', 'utf8');
    const stripped = sql.replace(/--.*$/gm, '');
    assert.ok(!/USING\s*\(\s*true\s*\)/i.test(stripped));
    assert.match(sql, /exchange_rates/);
    assert.match(sql, /tax_exchange_rate_snapshot/);
    assert.match(sql, /retention_policies/);
    assert.match(sql, /document_access_logs/);
    assert.match(sql, /data_subject_requests/);
    assert.match(sql, /tax_rule_versions/);
    assert.match(sql, /payroll_regulatory_versions/);
    assert.match(sql, /SET search_path = public/);
    assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM PUBLIC, anon/);
  });

  it('3. SOP insiden data pribadi 3x24 jam tersedia', () => {
    const sop = fs.readFileSync('docs/SOP_INSIDEN_DATA_PRIBADI.md', 'utf8');
    assert.match(sop, /3×24 jam/);
    assert.match(sop, /UU PDP/);
  });
});

