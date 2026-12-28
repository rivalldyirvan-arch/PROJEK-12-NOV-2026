import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

import aiAgentHandler, { resetRateLimitBucketsForTest } from '../api/ai-agent.js';

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let jsonBody = null;
  let ended = false;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return jsonBody; },
    get ended() { return ended; },
    setHeader(k, v) { headers[k] = v; },
    status(code) { statusCode = code; return this; },
    json(data) { jsonBody = data; ended = true; return this; },
    end() { ended = true; return this; }
  };
}

describe('Security Hardening — /api/ai-agent (SEC-04)', () => {
  const origFetch = globalThis.fetch;
  const origEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimitBucketsForTest();
    process.env.ALLOWED_ORIGINS = 'https://erp.perusahaan.com';
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-test-key';
    process.env.GEMINI_API_KEY = 'gemini-test-key';
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    process.env = { ...origEnv };
  });

  it('1. Akses tanpa token Bearer -> ditolak 401', async () => {
    const req = { method: 'POST', headers: { origin: 'https://erp.perusahaan.com' }, body: { mode: 'chat' } };
    const res = createMockRes();
    await aiAgentHandler(req, res);
    assert.equal(res.statusCode, 401);
  });

  it('2. Origin tidak ada di whitelist CORS -> ditolak 403', async () => {
    const req = { method: 'POST', headers: { origin: 'https://evil.example' }, body: { mode: 'chat' } };
    const res = createMockRes();
    await aiAgentHandler(req, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.headers['Access-Control-Allow-Origin'], undefined);
  });

  it('3. OCR dengan MIME tidak diizinkan (SVG) -> ditolak 400', async () => {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ id: 'u-1', email: 'a@b.com' }) });
    const req = {
      method: 'POST',
      headers: { origin: 'https://erp.perusahaan.com', authorization: 'Bearer valid-jwt' },
      body: { mode: 'ocr_receipt', mimeType: 'image/svg+xml', imageBase64: 'PHN2Zz4=' }
    };
    const res = createMockRes();
    await aiAgentHandler(req, res);
    assert.equal(res.statusCode, 400);
  });

  it('4. OCR dengan gambar > 4 MB -> ditolak 413', async () => {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ id: 'u-1', email: 'a@b.com' }) });
    const bigBase64 = 'A'.repeat(6 * 1024 * 1024); // ~4.5 MB decoded
    const req = {
      method: 'POST',
      headers: { origin: 'https://erp.perusahaan.com', authorization: 'Bearer valid-jwt' },
      body: { mode: 'ocr_receipt', mimeType: 'image/png', imageBase64: bigBase64 }
    };
    const res = createMockRes();
    await aiAgentHandler(req, res);
    assert.equal(res.statusCode, 413);
  });

  it('5. Melebihi rate limit (20 req/menit) -> ditolak 429', async () => {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ id: 'u-rl', email: 'a@b.com' }) });
    let lastRes = null;
    for (let i = 0; i < 21; i += 1) {
      const req = {
        method: 'GET',
        headers: { origin: 'https://erp.perusahaan.com', authorization: 'Bearer valid-jwt', 'x-forwarded-for': '1.2.3.4' }
      };
      const res = createMockRes();
      await aiAgentHandler(req, res);
      lastRes = res;
    }
    assert.equal(lastRes.statusCode, 429);
  });
});

describe('Security Hardening — Migrasi SQL, Auth & Repo Hygiene (SEC-01/02/03/07)', () => {
  const root = process.cwd();
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

  it('1. File .env tidak lagi terlacak di Git (SEC-03)', () => {
    const out = execSync('git ls-files .env', { encoding: 'utf8' }).trim();
    assert.equal(out, '');
  });

  it('2. Tidak ada password plaintext default di initialUsers.js atau LoginPage.jsx (SEC-02)', () => {
    const initUsers = read('src/lib/initialUsers.js');
    const loginPage = read('src/pages/LoginPage.jsx');
    for (const pw of ['admin123', 'finance123', 'tax123', 'manager123', 'staff123']) {
      assert.equal(initUsers.includes(pw), false, `Password default ${pw} masih ada di initialUsers.js`);
      assert.equal(loginPage.includes(pw), false, `Password default ${pw} masih ada di LoginPage.jsx`);
    }
    assert.equal(loginPage.includes('handleQuickLogin'), false);
  });

  it('3. SQL RLS tidak mengandung USING (true) / WITH CHECK (true) & audit_logs append-only (SEC-01)', () => {
    const rlsSqlRaw = read('supabase/migration_security_rls.sql');
    const rlsSql = rlsSqlRaw.replace(/--.*$/gm, '');
    assert.equal(/USING\s*\(\s*true\s*\)/i.test(rlsSql), false);
    assert.equal(/WITH CHECK\s*\(\s*true\s*\)/i.test(rlsSql), false);
    assert.equal(/rls_audit_logs_update|rls_audit_logs_delete/i.test(rlsSql), false);
    assert.equal(/rls_asset_audit_logs_update|rls_asset_audit_logs_delete/i.test(rlsSql), false);
    assert.ok(rlsSql.includes("has_permission('manage_payroll')"));
  });

  it('4. SQL RPC SECURITY DEFINER memiliki SET search_path = public, auth.uid(), & REVOKE anon (SEC-07)', () => {
    const rpcSql = read('supabase/migration_security_rpc.sql');
    const authSql = read('supabase/migration_security_auth_rbac.sql');
    assert.ok(authSql.includes('CREATE TABLE IF NOT EXISTS public.user_roles'));
    assert.ok(authSql.includes('CREATE OR REPLACE FUNCTION public.has_permission'));
    assert.ok(authSql.includes('enforce_purchase_separation_of_duties'));
    assert.ok(rpcSql.includes('SET search_path = public'));
    assert.ok(rpcSql.includes('auth.uid() IS NULL'));
    assert.ok(rpcSql.includes('REVOKE ALL ON FUNCTION public.post_journal_entry_atomic'));
    assert.ok(rpcSql.includes('REVOKE ALL ON FUNCTION public.create_payment_atomic'));
    assert.ok(rpcSql.includes('CREATE OR REPLACE FUNCTION public.approve_purchase_request'));
  });
});
