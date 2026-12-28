import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_PERMISSIONS, INITIAL_ROLES } from '../src/lib/initialUsers.js';
import { ALL_BACKUP_TABLES, encryptAesGcm } from '../scripts/backup-supabase.mjs';
import crypto from 'node:crypto';

describe('Fase 1 (B.2 & B.9) — RBAC Granular, Dual Control, Masking PII & Backup 41 Tabel', () => {
  it('1. 22 permission & 8 role termasuk 3 role baru & 6 permission granular tersedia', () => {
    const permIds = new Set(DEFAULT_PERMISSIONS.map((p) => p.id));
    for (const p of ['post_manual_journal', 'void_payment', 'close_period', 'reopen_period', 'approve_refund', 'export_data']) {
      assert.ok(permIds.has(p), `Permission hilang: ${p}`);
    }
    const roleNames = new Set(INITIAL_ROLES.map((r) => r.name));
    for (const r of ['Sales / Reservasi', 'Operasional / Tour Leader', 'Auditor']) {
      assert.ok(roleNames.has(r), `Role baru hilang: ${r}`);
    }
    const auditor = INITIAL_ROLES.find((r) => r.name === 'Auditor');
    assert.ok(auditor.permissions.includes('view_audit'));
    assert.ok(!auditor.permissions.includes('pay_purchase'));
    assert.ok(!auditor.permissions.includes('manage_users'));
  });

  it('2. Migrasi SQL Fase 1 aman: tanpa USING (true), SECURITY DEFINER + search_path, SoD vendor & payroll, view security_invoker', () => {
    const sql = fs.readFileSync('supabase/migration_phase1_rbac_controls.sql', 'utf8');
    const stripped = sql.replace(/--.*$/gm, '');
    assert.ok(!/USING\s*\(\s*true\s*\)/i.test(stripped));
    assert.match(sql, /next_document_number/);
    assert.match(sql, /request_vendor_bank_change/);
    assert.match(sql, /approve_vendor_bank_change/);
    assert.match(sql, /approve_payroll_run/);
    assert.match(sql, /v_vendors_masked[\s\S]*security_invoker\s*=\s*true/);
    assert.match(sql, /v_employees_masked[\s\S]*security_invoker\s*=\s*true/);
    assert.match(sql, /SET search_path = public/);
    assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM PUBLIC, anon/);
  });

  it('3. Backup mencakup seluruh 41 tabel & enkripsi AES-256-GCM dapat didekripsi ulang', () => {
    assert.equal(ALL_BACKUP_TABLES.length, 41);
    const sample = JSON.stringify({ hello: 'erp-backup' });
    const secret = 'test-backup-secret-key-2026';
    const env = JSON.parse(encryptAesGcm(sample, secret));
    assert.equal(env.alg, 'aes-256-gcm');
    const keyBuf = crypto.createHash('sha256').update(secret).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(env.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(env.data, 'base64')), decipher.final()]).toString('utf8');
    assert.equal(dec, sample);
  });
});

