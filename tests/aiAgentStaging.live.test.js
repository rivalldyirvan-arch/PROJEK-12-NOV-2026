/**
 * LIVE STAGING TEST — AI AGENT TAHAP 1 (3 TOOL BACA, RBAC, RLS & REKONSILIASI ANGKA)
 *
 * Cara menjalankan terhadap Supabase STAGING:
 *   $env:STAGING_PROJECT_REF="svdglqooayrlibdiscpp"
 *   $env:STAGING_SUPABASE_URL="https://svdglqooayrlibdiscpp.supabase.co"
 *   $env:STAGING_SUPABASE_ANON_KEY="<staging-anon-or-publishable-key>"
 *   $env:STAGING_SERVICE_ROLE_KEY="<staging-secret-key>"
 *   node --test tests/aiAgentStaging.live.test.js
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { executeAiAgentTool } from '../api/_lib/aiAgentTools.js';
import { buildAgingReport } from '../src/lib/advancedReportsService.js';

const URL = (process.env.STAGING_SUPABASE_URL || '').trim();
const PROJECT_REF = (process.env.STAGING_PROJECT_REF || '').trim();
const ANON_KEY = (process.env.STAGING_SUPABASE_ANON_KEY || '').trim();
const SERVICE_KEY = (process.env.STAGING_SERVICE_ROLE_KEY || '').trim();
const HAS_STAGING = Boolean(URL && ANON_KEY && SERVICE_KEY);

if (HAS_STAGING) {
  if (!PROJECT_REF || !URL.startsWith(`https://${PROJECT_REF}.supabase.co`)) {
    throw new Error(`SAFETY GUARD: STAGING_SUPABASE_URL (${URL}) tidak cocok dengan STAGING_PROJECT_REF (${PROJECT_REF}).`);
  }
}

describe(
  'LIVE STAGING — AI Agent Tahap 1 (Tool Baca, RBAC app_roles, RLS & Rekonsiliasi ERP)',
  { skip: !HAS_STAGING ? 'Env STAGING_* belum disetel — belum diuji ke live staging DB.' : false },
  () => {
    const adminSb = HAS_STAGING ? createClient(URL, SERVICE_KEY, { auth: { persistSession: false } }) : null;
    const stamp = Date.now();
    const createdUserIds = [];
    const roleClients = {};

    const mkUser = async (key, roleName) => {
      const email = `ai-${key}-${stamp}@staging.local`;
      const password = crypto.randomBytes(16).toString('base64url');
      const { data, error } = await adminSb.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      createdUserIds.push(data.user.id);
      const { data: role } = await adminSb.from('app_roles').select('id').eq('name', roleName).maybeSingle();
      const { error: urErr } = await adminSb.from('user_roles').upsert({
        user_id: data.user.id,
        role_id: role?.id || null,
        role_name: roleName,
        is_active: true
      });
      if (urErr) throw urErr;
      const client = createClient(URL, ANON_KEY, { auth: { persistSession: false } });
      const { error: sErr } = await client.auth.signInWithPassword({ email, password });
      if (sErr) throw sErr;
      roleClients[key] = { id: data.user.id, client, roleName };
    };

    before(async () => {
      await mkUser('admin', 'Admin');
      await mkUser('finance', 'Finance & Accounting');
      await mkUser('manager', 'Manager');
      await mkUser('tax', 'Tax Officer');
      await mkUser('staff', 'Staff / Requester');
    });

    after(async () => {
      for (const uid of createdUserIds) {
        await adminSb.from('user_roles').delete().eq('user_id', uid);
        await adminSb.auth.admin.deleteUser(uid);
      }
    });

    it('1. Staff ditolak (403) pada read_sales_summary & read_receivables_aging', async () => {
      await assert.rejects(
        () => executeAiAgentTool({ supabase: roleClients.staff.client, authUserId: roleClients.staff.id, toolName: 'read_sales_summary' }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => executeAiAgentTool({ supabase: roleClients.staff.client, authUserId: roleClients.staff.id, toolName: 'read_receivables_aging' }),
        (err) => err.statusCode === 403
      );
    });

    it('2. Admin, Finance, Manager, dan Tax Officer diizinkan membaca ke-3 tool sesuai app_roles', async () => {
      for (const k of ['admin', 'finance', 'manager', 'tax']) {
        const s = await executeAiAgentTool({ supabase: roleClients[k].client, authUserId: roleClients[k].id, toolName: 'read_sales_summary' });
        const p = await executeAiAgentTool({ supabase: roleClients[k].client, authUserId: roleClients[k].id, toolName: 'read_purchase_summary' });
        const a = await executeAiAgentTool({ supabase: roleClients[k].client, authUserId: roleClients[k].id, toolName: 'read_receivables_aging' });
        assert.equal(s.status, 'ok');
        assert.equal(p.status, 'ok');
        assert.equal(a.status, 'ok');
      }
    });

    it('3. Staff hanya melihat PR miliknya sendiri (RLS) pada read_purchase_summary', async () => {
      const staffRes = await executeAiAgentTool({
        supabase: roleClients.staff.client,
        authUserId: roleClients.staff.id,
        toolName: 'read_purchase_summary'
      });
      assert.equal(staffRes.status, 'ok');
      assert.equal(staffRes.count, 0);
    });

    it('4. Total read_sales_summary & read_receivables_aging cocok 100% dengan kalkulasi laporan ERP langsung', async () => {
      const { data: rawSales } = await adminSb.from('sales_invoices').select('id, invoice_number, invoice_date, due_date, customer_name, dpp, ppn_amount, total_amount, paid_amount, status');
      const active = (rawSales || []).filter((r) => !['Draft', 'Void', 'Void/Cancelled', 'Dibatalkan', 'Cancelled'].includes(String(r.status || '')));
      const expectedSalesTotal = active.reduce((s, r) => s + Math.round(Number(r.total_amount || 0)), 0);

      const toolSales = await executeAiAgentTool({
        supabase: roleClients.finance.client,
        authUserId: roleClients.finance.id,
        toolName: 'read_sales_summary'
      });
      assert.equal(toolSales.summary.totalSales, expectedSalesTotal);

      const toolAging = await executeAiAgentTool({
        supabase: roleClients.finance.client,
        authUserId: roleClients.finance.id,
        toolName: 'read_receivables_aging',
        args: { asOfDate: '2026-12-28' }
      });
      const expectedAging = buildAgingReport({
        type: 'AR',
        asOfDate: '2026-12-28',
        items: (rawSales || []).map((r) => ({
          id: r.id,
          invoiceNumber: r.invoice_number,
          invoiceDate: r.invoice_date,
          dueDate: r.due_date || r.invoice_date,
          customerName: r.customer_name,
          totalAmount: Number(r.total_amount || 0),
          paidAmount: Number(r.paid_amount || 0),
          status: r.status
        }))
      });
      assert.equal(toolAging.buckets.total, expectedAging.buckets.total);
    });
  }
);
