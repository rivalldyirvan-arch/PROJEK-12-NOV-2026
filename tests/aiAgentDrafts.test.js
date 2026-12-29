import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { executeAiAgentTool } from '../api/_lib/aiAgentTools.js';
import confirmHandler from '../api/ai-agent-confirm.js';

function createMockSupabase({ permissions = [], draftRpcResult = null, draftRpcError = null, auditError = null }) {
  const rpcCalls = [];
  const tableWrites = [];
  return {
    rpcCalls,
    tableWrites,
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => {
          if (table === 'user_roles') {
            return { data: { role_id: 'role-test', role_name: 'TestRole', is_active: true }, error: null };
          }
          if (table === 'app_roles') {
            return { data: { id: 'role-test', name: 'TestRole', permissions }, error: null };
          }
          return { data: null, error: null };
        },
        insert: async () => {
          tableWrites.push({ table, op: 'insert' });
          return { error: new Error('Direct insert forbidden in test') };
        }
      };
    },
    async rpc(fn, params) {
      rpcCalls.push({ fn, params });
      if (fn === 'create_ai_agent_draft') {
        return { data: draftRpcResult, error: draftRpcError };
      }
      if (fn === 'log_audit_event') {
        return { error: auditError };
      }
      return { data: null, error: null };
    }
  };
}

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader(k, v) { headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; }
  };
}

describe('AI Agent Tahap 2 — draft_purchase_request & ai-agent-confirm', () => {
  test('1. Role tanpa create_purchase ditolak (403) pada draft_purchase_request', async () => {
    const sb = createMockSupabase({ permissions: ['view_finance'] });
    await assert.rejects(
      () => executeAiAgentTool({
        supabase: sb,
        authUserId: 'user-1',
        toolName: 'draft_purchase_request',
        args: { vendorName: 'PT ABC', title: 'Beli ATK', subtotal: 500000 }
      }),
      (err) => err.statusCode === 403
    );
    assert.equal(sb.rpcCalls.filter((c) => c.fn === 'create_ai_agent_draft').length, 0);
  });

  test('2. Parameter kurang mengembalikan needs_clarification (tidak menebak & tidak memanggil RPC)', async () => {
    const sb = createMockSupabase({ permissions: ['create_purchase'] });
    const res = await executeAiAgentTool({
      supabase: sb,
      authUserId: 'user-1',
      toolName: 'draft_purchase_request',
      args: { vendorName: 'PT ABC', title: '', subtotal: 0 }
    });
    assert.equal(res.status, 'needs_clarification');
    assert.equal(sb.rpcCalls.filter((c) => c.fn === 'create_ai_agent_draft').length, 0);
  });

  test('3. Input valid memanggil create_ai_agent_draft (tidak menulis purchase_requests langsung) + audit', async () => {
    const sb = createMockSupabase({
      permissions: ['create_purchase'],
      draftRpcResult: {
        id: 'aid-123',
        actionType: 'draft_purchase_request',
        status: 'pending',
        summary: 'Draft PR: Sewa Bus — PO Maju',
        expiresAt: '2026-12-29T12:00:00Z'
      }
    });
    const res = await executeAiAgentTool({
      supabase: sb,
      authUserId: 'user-1',
      toolName: 'draft_purchase_request',
      args: { vendorName: 'PO Maju', title: 'Sewa Bus', subtotal: 2000000, ppnRate: 11 }
    });
    assert.equal(res.status, 'draft_pending_confirmation');
    assert.equal(res.draft.id, 'aid-123');
    assert.equal(sb.tableWrites.length, 0);
    const createCall = sb.rpcCalls.find((c) => c.fn === 'create_ai_agent_draft');
    assert.ok(createCall);
    assert.equal(createCall.params.p_payload.dpp, 2000000);
    assert.equal(createCall.params.p_payload.ppnAmount, 220000);
    assert.equal(createCall.params.p_payload.totalPayable, 2220000);
    assert.ok(sb.rpcCalls.some((c) => c.fn === 'log_audit_event'));
  });

  test('4. Endpoint /api/ai-agent-confirm menolak GET (405) dan tanpa token Bearer (401)', async () => {
    const resGet = createMockRes();
    await confirmHandler({ method: 'GET', headers: {} }, resGet);
    assert.equal(resGet.statusCode, 405);

    const resNoAuth = createMockRes();
    await confirmHandler({ method: 'POST', headers: {}, body: { draftId: 'aid-1', decision: 'confirm' } }, resNoAuth);
    assert.equal(resNoAuth.statusCode, 401);
  });

  test('5. SQL migration_ai_agent_drafts.sql memenuhi kontrol creator-only, TTL, atomik FOR UPDATE & REVOKE anon', () => {
    const sqlPath = path.resolve('supabase/migration_ai_agent_drafts.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /USING\s*\(created_by\s*=\s*auth\.uid\(\)\)/i);
    assert.match(sql, /REVOKE INSERT, UPDATE, DELETE ON public\.ai_agent_drafts FROM anon, authenticated/i);
    assert.match(sql, /FOR UPDATE/i);
    assert.match(sql, /expires_at <= NOW\(\)/i);
    assert.match(sql, /SET search_path = public/i);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.confirm_ai_agent_draft\(TEXT\) FROM PUBLIC, anon/i);
  });
});

