import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Security & Atomicity — migration_atomic_sales_invoice.sql', () => {
  test('1. RPC post_sales_invoice_atomic memenuhi SECURITY DEFINER, search_path, auth, permission, period lock & REVOKE anon', () => {
    const sqlPath = path.resolve('supabase/migration_atomic_sales_invoice.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.post_sales_invoice_atomic/i);
    assert.match(sql, /SECURITY DEFINER/i);
    assert.match(sql, /SET search_path = public/i);
    assert.match(sql, /auth\.uid\(\)/i);
    assert.match(sql, /has_permission\('manage_sales'\)/i);
    assert.match(sql, /assert_period_open/i);
    assert.match(sql, /post_journal_entry_atomic/i);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.post_sales_invoice_atomic.*FROM PUBLIC, anon/i);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.post_sales_invoice_atomic.*TO authenticated/i);
  });
});
