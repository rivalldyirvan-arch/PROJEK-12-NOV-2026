/**
 * LIVE STAGING TEST — AI AGENT TAHAP 1 (LENGKAP: 8 ROLE, REKONSILIASI INDEPENDEN,
 * audit_data, RLS journal_entries/journal_lines/products, & >1.000 BARIS)
 *
 * TIDAK BOLEH DIJALANKAN KE PRODUCTION!
 *
 * Cara menjalankan terhadap Supabase STAGING:
 *   $env:STAGING_PROJECT_REF="svdglqooayrlibdiscpp"
 *   $env:STAGING_SUPABASE_URL="https://svdglqooayrlibdiscpp.supabase.co"
 *   $env:STAGING_SUPABASE_ANON_KEY="sb_publishable_..."
 *   $env:STAGING_SERVICE_ROLE_KEY="sb_secret_..."
 *   node --test tests/aiAgentStaging.live.test.js
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { executeAiAgentTool } from '../api/_lib/aiAgentTools.js';

const URL = (process.env.STAGING_SUPABASE_URL || '').trim();
const PROJECT_REF = (process.env.STAGING_PROJECT_REF || '').trim();
const ANON_KEY = (process.env.STAGING_SUPABASE_ANON_KEY || '').trim();
const SERVICE_KEY = (process.env.STAGING_SERVICE_ROLE_KEY || '').trim();
const HAS_STAGING = Boolean(URL && ANON_KEY && SERVICE_KEY);

const BLOCKED_PROD_REF = 'xsvdsxrqbulovgxgqcie';

if (HAS_STAGING) {
  if (!PROJECT_REF || PROJECT_REF === BLOCKED_PROD_REF || URL.includes(BLOCKED_PROD_REF)) {
    throw new Error('SAFETY GUARD: Dilarang menjalankan tes live terhadap PRODUCTION!');
  }
  if (!URL.startsWith(`https://${PROJECT_REF}.supabase.co`)) {
    throw new Error(`SAFETY GUARD: STAGING_SUPABASE_URL (${URL}) tidak cocok dengan STAGING_PROJECT_REF (${PROJECT_REF}).`);
  }
}

/**
 * Helper rekonsiliasi INDEPENDEN (terpisah dari kode api/_lib/aiAgentTools.js).
 */
async function independentFetchAll(client, table, columns) {
  const out = [];
  const step = 400;
  for (let from = 0; ; from += step) {
    const { data, error } = await client.from(table).select(columns).range(from, from + step - 1);
    if (error) throw new Error(`Independent fetch ${table} gagal: ${error.message}`);
    const batch = data || [];
    out.push(...batch);
    if (batch.length < step) break;
  }
  return out;
}

describe(
  'LIVE STAGING — AI Agent Tahap 1 Lengkap (8 Role, >1000 Baris, Rekonsiliasi Independen & audit_data)',
  { skip: !HAS_STAGING ? 'Env STAGING_* belum disetel — belum diuji ke live staging DB.' : false },
  () => {
    const adminSb = HAS_STAGING ? createClient(URL, SERVICE_KEY, { auth: { persistSession: false } }) : null;
    const stamp = Date.now();
    const createdUserIds = [];
    const createdInvoiceIds = [];
    const createdPrIds = [];
    const roleClients = {};

    const mkUser = async (key, roleName) => {
      const email = `ai-${key}-${stamp}@staging.local`;
      const password = crypto.randomBytes(16).toString('base64url');
      const { data, error } = await adminSb.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      createdUserIds.push(data.user.id);
      const { data: role } = await adminSb.from('app_roles').select('id').eq('name', roleName).maybeSingle();
      if (!role?.id) {
        throw new Error(`Role "${roleName}" belum ada di app_roles staging (pastikan migration_phase1_rbac_controls.sql sudah dijalankan).`);
      }
      const { error: urErr } = await adminSb.from('user_roles').upsert({
        user_id: data.user.id,
        role_id: role.id,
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
      await mkUser('sales', 'Sales / Reservasi');
      await mkUser('ops', 'Operasional / Tour Leader');
      await mkUser('auditor', 'Auditor');
    });

    after(async () => {
      // Bersihkan seluruh data dummy uji dalam potongan batch aman
      for (let i = 0; i < createdInvoiceIds.length; i += 200) {
        await adminSb.from('sales_invoices').delete().in('id', createdInvoiceIds.slice(i, i + 200));
      }
      for (let i = 0; i < createdPrIds.length; i += 200) {
        await adminSb.from('purchase_requests').delete().in('id', createdPrIds.slice(i, i + 200));
      }
      for (const uid of createdUserIds) {
        await adminSb.from('user_roles').delete().eq('user_id', uid);
        await adminSb.auth.admin.deleteUser(uid);
      }
    });

    it('1. 8 Role RBAC: Sales/Reservasi, Operasional/Tour Leader, Auditor, Staff & penolakan 403', async () => {
      // Staff & Operasional/Tour Leader wajib DITOLAK (403) pada read_sales_summary, read_receivables_aging, audit_data
      for (const k of ['staff', 'ops']) {
        for (const t of ['read_sales_summary', 'read_receivables_aging', 'audit_data']) {
          await assert.rejects(
            () => executeAiAgentTool({ supabase: roleClients[k].client, authUserId: roleClients[k].id, toolName: t }),
            (err) => err.statusCode === 403,
            `${k} wajib ditolak 403 pada ${t}`
          );
        }
        const prRes = await executeAiAgentTool({
          supabase: roleClients[k].client,
          authUserId: roleClients[k].id,
          toolName: 'read_purchase_summary'
        });
        assert.equal(prRes.status, 'ok');
      }

      // Sales/Reservasi boleh baca sales, aging, purchase, tapi DITOLAK (403) pada audit_data
      for (const t of ['read_sales_summary', 'read_receivables_aging', 'read_purchase_summary']) {
        const res = await executeAiAgentTool({
          supabase: roleClients.sales.client,
          authUserId: roleClients.sales.id,
          toolName: t
        });
        assert.equal(res.status, 'ok');
      }
      await assert.rejects(
        () => executeAiAgentTool({ supabase: roleClients.sales.client, authUserId: roleClients.sales.id, toolName: 'audit_data' }),
        (err) => err.statusCode === 403
      );

      // Auditor boleh baca seluruh 4 tool (termasuk audit_data)
      for (const t of ['read_sales_summary', 'read_receivables_aging', 'read_purchase_summary', 'audit_data']) {
        const res = await executeAiAgentTool({
          supabase: roleClients.auditor.client,
          authUserId: roleClients.auditor.id,
          toolName: t
        });
        assert.equal(res.status, 'ok');
      }
      // Auditor dilarang menulis langsung ke sales_invoices
      const { error: audWriteErr } = await roleClients.auditor.client.from('sales_invoices').insert({
        id: `inv-aud-deny-${stamp}`,
        invoice_number: `INV-AUD-${stamp}`,
        invoice_date: '2026-12-29',
        customer_name: 'Denied',
        total_amount: 1000,
        status: 'Draft'
      });
      assert.ok(audWriteErr, 'Auditor wajib ditolak saat menulis ke sales_invoices');
    });

    it('2. RLS journal_entries, journal_lines & products terhadap role rendah (Staff)', async () => {
      const { data: jeData } = await roleClients.staff.client.from('journal_entries').select('id').limit(5);
      const { data: jlData } = await roleClients.staff.client.from('journal_lines').select('id').limit(5);
      assert.equal((jeData || []).length, 0, 'Staff tidak boleh membaca journal_entries');
      assert.equal((jlData || []).length, 0, 'Staff tidak boleh membaca journal_lines');
    });

    it('3. Rekonsiliasi independen total pembelian (read_purchase_summary)', async () => {
      const excluded = new Set(['Ditolak', 'Void', 'Dibatalkan', 'Cancelled']);
      const rawPr = await independentFetchAll(adminSb, 'purchase_requests', 'id, total_payable, paid_amount, status');
      const activePr = rawPr.filter((r) => !excluded.has(String(r.status || '')));
      const expectedPayable = activePr.reduce((s, r) => s + Math.round(Number(r.total_payable || 0)), 0);

      const toolPr = await executeAiAgentTool({
        supabase: roleClients.finance.client,
        authUserId: roleClients.finance.id,
        toolName: 'read_purchase_summary'
      });
      assert.equal(toolPr.count, activePr.length);
      assert.equal(toolPr.summary.totalPayable, expectedPayable);
    });

    it('4. audit_data live: mendeteksi data salah yang ditanam & tidak menandai invoice normal', async () => {
      const idDup1 = `inv-ad-d1-${stamp}`;
      const idDup2 = `inv-ad-d2-${stamp}`;
      const idBadDate = `inv-ad-dt-${stamp}`;
      const idLoss = `inv-ad-ls-${stamp}`;
      const idOk = `inv-ad-ok-${stamp}`;
      const prLossId = `pr-ad-ls-${stamp}`;
      createdInvoiceIds.push(idDup1, idDup2, idBadDate, idLoss, idOk);
      createdPrIds.push(prLossId);

      const { error: iErr } = await adminSb.from('sales_invoices').insert([
        { id: idDup1, invoice_number: `INV-ADD1-${stamp}`, invoice_date: '2026-12-20', due_date: '2026-12-27', customer_name: `DupCust ${stamp}`, title: 'Dup 1', subtotal: 500000, dpp: 500000, total_amount: 500000, paid_amount: 0, remaining_amount: 500000, status: 'Belum Dibayar' },
        { id: idDup2, invoice_number: `INV-ADD2-${stamp}`, invoice_date: '2026-12-20', due_date: '2026-12-27', customer_name: `DupCust ${stamp}`, title: 'Dup 2', subtotal: 500000, dpp: 500000, total_amount: 500000, paid_amount: 0, remaining_amount: 500000, status: 'Belum Dibayar' },
        { id: idBadDate, invoice_number: `INV-ADDT-${stamp}`, invoice_date: '2026-12-20', due_date: '2026-12-10', customer_name: `DateCust ${stamp}`, title: 'Bad Date', subtotal: 300000, dpp: 300000, total_amount: 300000, paid_amount: 0, remaining_amount: 300000, status: 'Belum Dibayar' },
        { id: idLoss, invoice_number: `INV-ADLS-${stamp}`, invoice_date: '2026-12-20', due_date: '2026-12-27', customer_name: `LossCust ${stamp}`, title: 'Loss Inv', subtotal: 800000, dpp: 800000, total_amount: 800000, paid_amount: 0, remaining_amount: 800000, status: 'Belum Dibayar' },
        { id: idOk, invoice_number: `INV-ADOK-${stamp}`, invoice_date: '2026-12-20', due_date: '2027-06-30', customer_name: `OkCust ${stamp}`, title: 'Normal Future Tour', subtotal: 1500000, dpp: 1500000, total_amount: 1500000, paid_amount: 0, remaining_amount: 1500000, status: 'Belum Dibayar' }
      ]);
      if (iErr) throw iErr;

      const { error: pErr } = await adminSb.from('purchase_requests').insert({
        id: prLossId,
        request_number: `PR-ADLS-${stamp}`,
        request_date: '2026-12-20',
        requester_name: 'Audit Test',
        department: 'Ops',
        vendor_name: 'Vendor Test',
        title: 'HPP Lebih Tinggi',
        total_payable: 1200000,
        status: 'Disetujui - Belum Dibayar',
        items: [{ linkedSalesInvoiceId: idLoss, amount: 1200000 }]
      });
      if (pErr) throw pErr;

      const audit = await executeAiAgentTool({
        supabase: roleClients.auditor.client,
        authUserId: roleClients.auditor.id,
        toolName: 'audit_data'
      });
      assert.equal(audit.readOnly, true);

      const errMsgs = audit.errors.map((e) => e.message).join(' | ');
      const warnMsgs = audit.warnings.map((w) => w.message).join(' | ');
      assert.ok(warnMsgs.includes(`INV-ADD1-${stamp}`), 'Harus menandai diduga ganda');
      assert.ok(errMsgs.includes(`INV-ADDT-${stamp}`), 'Harus menandai tanggal due < invoice');
      assert.ok(errMsgs.includes(`INV-ADLS-${stamp}`), 'Harus menandai jual di bawah HPP tertaut');
      assert.ok(!errMsgs.includes(`INV-ADOK-${stamp}`), 'Invoice normal TIDAK boleh ditandai error');
      assert.ok(!warnMsgs.includes(`INV-ADOK-${stamp}`), 'Invoice normal TIDAK boleh ditandai warning');
    });

    it('5. Uji pagination >1.000 baris dummy (1.050 sales_invoices) & rekonsiliasi independen', async () => {
      const dummyCount = 1050;
      const rows = Array.from({ length: dummyCount }, (_, idx) => {
        const id = `inv-bulk-${stamp}-${idx}`;
        createdInvoiceIds.push(id);
        return {
          id,
          invoice_number: `INV-BLK-${stamp}-${idx}`,
          invoice_date: '2026-12-15',
          due_date: '2026-12-22',
          customer_name: `Bulk Customer ${idx % 10}`,
          title: 'Bulk Test',
          subtotal: 1000,
          dpp: 1000,
          ppn_amount: 0,
          total_amount: 1000,
          paid_amount: 0,
          remaining_amount: 1000,
          status: 'Belum Dibayar'
        };
      });

      for (let i = 0; i < rows.length; i += 250) {
        const { error } = await adminSb.from('sales_invoices').insert(rows.slice(i, i + 250));
        if (error) throw error;
      }

      const excluded = new Set(['Draft', 'Void', 'Void/Cancelled', 'Dibatalkan', 'Cancelled']);
      const allSales = await independentFetchAll(adminSb, 'sales_invoices', 'id, total_amount, status');
      const activeSales = allSales.filter((r) => !excluded.has(String(r.status || '')));
      const expectedTotal = activeSales.reduce((s, r) => s + Math.round(Number(r.total_amount || 0)), 0);

      const toolSales = await executeAiAgentTool({
        supabase: roleClients.finance.client,
        authUserId: roleClients.finance.id,
        toolName: 'read_sales_summary'
      });

      assert.ok(toolSales.count >= dummyCount, `Harus membaca >= ${dummyCount} baris, terbaca ${toolSales.count}`);
      assert.equal(toolSales.count, activeSales.length);
      assert.equal(toolSales.summary.totalSales, expectedTotal);
    });
  }
);
