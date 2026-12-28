/**
 * LIVE STAGING SUPABASE SECURITY TEST SUITE (LENGKAP)
 *
 * Cara menjalankan terhadap database Supabase STAGING:
 *   $env:STAGING_SUPABASE_URL="https://<staging-ref>.supabase.co"
 *   $env:STAGING_SUPABASE_ANON_KEY="<staging-anon-key>"
 *   $env:STAGING_SERVICE_ROLE_KEY="<staging-service-role-key>"
 *   node --test tests/stagingSecurity.live.test.js
 *
 * Test akan berstatus SKIPPED (bukan PASS palsu) apabila env STAGING_* belum disetel.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const URL = (process.env.STAGING_SUPABASE_URL || '').trim();
const PROJECT_REF = (process.env.STAGING_PROJECT_REF || '').trim();
const ANON_KEY = (process.env.STAGING_SUPABASE_ANON_KEY || '').trim();
const SERVICE_KEY = (process.env.STAGING_SERVICE_ROLE_KEY || '').trim();
const HAS_STAGING = Boolean(URL && ANON_KEY && SERVICE_KEY);

// PENJAGA KESELAMATAN: cegah tes live berjalan ke database produksi!
if (HAS_STAGING) {
  if (!PROJECT_REF) {
    throw new Error('SAFETY GUARD: STAGING_PROJECT_REF wajib disetel saat menjalankan tes live.');
  }
  const expectedPrefix = `https://${PROJECT_REF}.supabase.co`;
  if (!URL.startsWith(expectedPrefix)) {
    throw new Error(`SAFETY GUARD: STAGING_SUPABASE_URL (${URL}) tidak cocok dengan STAGING_PROJECT_REF (${expectedPrefix}). Eksekusi dibatalkan!`);
  }
}

describe(
  'LIVE STAGING — Verifikasi RLS, RBAC, IDOR, SoD, Kunci Periode, Storage & RPC',
  { skip: !HAS_STAGING ? 'STAGING_SUPABASE_URL / ANON_KEY / SERVICE_ROLE_KEY belum disetel — belum terverifikasi terhadap live staging DB.' : false },
  () => {
    const adminSb = HAS_STAGING ? createClient(URL, SERVICE_KEY, { auth: { persistSession: false } }) : null;
    const anonSb = HAS_STAGING ? createClient(URL, ANON_KEY, { auth: { persistSession: false } }) : null;

    const stamp = Date.now();
    const mkPw = () => crypto.randomBytes(16).toString('base64url');
    const createdUserIds = [];

    let staffAId, staffBId, managerId, taxId, adminUserId;
    let staffASb, staffBSb, managerSb, taxSb, adminUserSb;
    let adminEmail = '';
    const prStaffBId = `pr-sec-b-${stamp}`;
    const prAdminSelfId = `pr-sec-adm-${stamp}`;
    const siTestId = `si-sec-${stamp}`;
    const docTestId = `doc-sec-${stamp}`;
    const bkTestId = `bk-sec-${stamp}`;
    const storagePath = `staging-test/ktp-${stamp}.txt`;
    const lockedPeriodCode = '2099-01';

    before(async () => {
      const mkUser = async (prefix, roleName) => {
        const email = `sec-${prefix}-${stamp}@staging.local`;
        const pw = mkPw();
        const { data, error } = await adminSb.auth.admin.createUser({ email, password: pw, email_confirm: true });
        if (error) throw error;
        createdUserIds.push(data.user.id);
        const { data: role } = await adminSb.from('app_roles').select('id').eq('name', roleName).maybeSingle();
        await adminSb.from('user_roles').upsert({
          user_id: data.user.id,
          role_id: role?.id || null,
          role_name: roleName,
          is_active: true
        });
        await adminSb.from('app_users').upsert({
          id: `prof-${prefix}-${stamp}`,
          auth_user_id: data.user.id,
          email,
          full_name: `Test ${prefix}`,
          role: roleName,
          is_active: true
        });
        const client = createClient(URL, ANON_KEY, { auth: { persistSession: false } });
        const { error: sErr } = await client.auth.signInWithPassword({ email, password: pw });
        if (sErr) throw sErr;
        return { id: data.user.id, email, client };
      };

      const a = await mkUser('staffa', 'Staff / Requester');
      const b = await mkUser('staffb', 'Staff / Requester');
      const mgr = await mkUser('manager', 'Manager');
      const tx = await mkUser('tax', 'Tax Officer');
      const adm = await mkUser('admin', 'Admin');

      staffAId = a.id; staffASb = a.client;
      staffBId = b.id; staffBSb = b.client;
      managerId = mgr.id; managerSb = mgr.client;
      taxId = tx.id; taxSb = tx.client;
      adminUserId = adm.id; adminEmail = adm.email; adminUserSb = adm.client;

      const { error: perErr } = await adminSb.from('accounting_periods').upsert({
        id: `per-${lockedPeriodCode}`,
        period_code: lockedPeriodCode,
        fiscal_year: 2099,
        period_month: 1,
        period_name: 'Locked Security Test',
        quarter: 1,
        status: 'Locked',
        opened_by: 'StagingTest'
      });
      if (perErr) throw new Error(`Gagal seed accounting_periods 2099-01: ${perErr.message}`);

      await staffBSb.from('purchase_requests').insert({
        id: prStaffBId,
        request_number: `PR-SECB-${stamp}`,
        request_date: '2026-12-21',
        requester_name: 'Staff B',
        department: 'Ops',
        vendor_name: 'Vendor Test',
        title: 'PR Milik Staff B',
        total_payable: 1000000,
        status: 'Menunggu Persetujuan',
        created_by_user_id: staffBId
      });

      await adminUserSb.from('purchase_requests').insert({
        id: prAdminSelfId,
        request_number: `PR-SECA-${stamp}`,
        request_date: '2026-12-21',
        requester_name: 'Admin',
        department: 'Exec',
        vendor_name: 'Vendor Test',
        title: 'PR Milik Admin Sendiri',
        total_payable: 1000000,
        status: 'Menunggu Persetujuan',
        created_by_user_id: adminUserId
      });

      await adminSb.from('sales_invoices').insert({
        id: siTestId,
        invoice_number: `INV-SEC-${stamp}`,
        invoice_date: '2026-12-21',
        customer_name: 'Customer Staging',
        title: 'Staging Test Invoice',
        subtotal: 500000,
        dpp: 500000,
        total_amount: 500000,
        paid_amount: 0,
        remaining_amount: 500000,
        status: 'Posted'
      });

      await adminSb.from('documents').insert({
        id: docTestId,
        title: 'Rahasia KTP Staging',
        document_type: 'KTP'
      });

      await adminSb.from('tour_bookings').insert({
        id: bkTestId,
        booking_number: `BK-SEC-${stamp}`,
        tour_code: 'TOUR-SEC',
        customer_name: 'Klien Rahasia',
        seats: 1,
        price_per_pax: 1000000,
        total_amount: 1000000,
        booking_date: '2026-12-21',
        status: 'Confirmed'
      });

      await adminSb.storage.from('erp-documents').upload(storagePath, Buffer.from('DUMMY-KTP'), {
        contentType: 'text/plain',
        upsert: true
      });
    });

    after(async () => {
      if (!HAS_STAGING) return;
      await adminSb.storage.from('erp-documents').remove([storagePath]);
      await adminSb.from('documents').delete().eq('id', docTestId);
      await adminSb.from('tour_bookings').delete().eq('id', bkTestId);
      await adminSb.from('sales_invoices').delete().eq('id', siTestId);
      await adminSb.from('purchase_requests').delete().in('id', [prStaffBId, prAdminSelfId]);
      await adminSb.from('accounting_periods').delete().eq('period_code', lockedPeriodCode);
      for (const uid of createdUserIds) {
        await adminSb.from('app_users').delete().eq('auth_user_id', uid);
        await adminSb.auth.admin.deleteUser(uid);
      }
    });

    it('1. Public signUp ditolak', async () => {
      const { error } = await anonSb.auth.signUp({
        email: `intruder-${stamp}@evil.local`,
        password: mkPw()
      });
      assert.ok(error, 'Public signUp wajib dinonaktifkan di Supabase Auth');
    });

    it('2. anon ditolak pada tabel sensitif & RPC', async () => {
      for (const tbl of ['app_users', 'employees', 'payroll_runs', 'audit_logs', 'journal_entries', 'payments', 'payment_allocations']) {
        const { data, error } = await anonSb.from(tbl).select('*').limit(1);
        assert.ok(error || (Array.isArray(data) && data.length === 0), `anon tidak boleh membaca ${tbl}`);
      }
      const { error: rpcErr } = await anonSb.rpc('post_journal_entry_atomic', { p_entry: {}, p_lines: [] });
      assert.ok(rpcErr, 'anon wajib ditolak pada RPC post_journal_entry_atomic');
    });

    it('3. Staff, Manager, dan Tax Officer ditolak membaca payroll dan audit_logs', async () => {
      for (const [label, client] of [['Staff', staffASb], ['Manager', managerSb], ['Tax Officer', taxSb]]) {
        for (const tbl of ['employees', 'payroll_runs', 'audit_logs']) {
          const { data, error } = await client.from(tbl).select('*').limit(1);
          assert.ok(error || (Array.isArray(data) && data.length === 0), `${label} tidak boleh membaca ${tbl}`);
        }
      }
    });

    it('4. INSERT langsung ke audit_logs oleh authenticated ditolak (anti log palsu)', async () => {
      const { error } = await adminUserSb.from('audit_logs').insert({
        id: `aud-spoof-${stamp}`,
        user_name: 'SPOOFED_USER',
        action: 'FAKE',
        entity_type: 'audit_logs'
      });
      assert.ok(error, 'INSERT langsung ke audit_logs wajib ditolak');
    });

    it('5. Tulis langsung ke journal_entries, journal_lines, payments, & payment_allocations ditolak', async () => {
      const { error: jeErr } = await adminUserSb.from('journal_entries').insert({
        id: `je-dir-${stamp}`, entry_number: `JU-DIR-${stamp}`, entry_date: '2026-12-21',
        description: 'Direct', total_debit: 100, total_credit: 100, status: 'Posted'
      });
      assert.ok(jeErr, 'Tulis langsung journal_entries wajib ditolak');

      const { error: payErr } = await adminUserSb.from('payments').insert({
        id: `pay-dir-${stamp}`, payment_number: `PAY-DIR-${stamp}`, payment_type: 'penerimaan',
        payment_date: '2026-12-21', cash_account_code: '1-1002', total_amount: 1000
      });
      assert.ok(payErr, 'Tulis langsung payments wajib ditolak');

      const { error: paErr } = await adminUserSb.from('payment_allocations').insert({
        id: `pa-dir-${stamp}`, payment_id: 'fake', invoice_type: 'sales', invoice_id: siTestId, invoice_number: 'X', amount: 100
      });
      assert.ok(paErr, 'Tulis langsung payment_allocations wajib ditolak');
    });

    it('6. UPDATE status langsung pada sales_invoices & purchase_requests (tanpa RPC) ditolak', async () => {
      const { error: siErr } = await adminUserSb.from('sales_invoices').update({ status: 'Lunas' }).eq('id', siTestId);
      assert.ok(siErr, 'UPDATE status sales_invoices langsung wajib ditolak');

      const { error: prErr } = await adminUserSb.from('purchase_requests').update({ status: 'Disetujui - Belum Dibayar' }).eq('id', prStaffBId);
      assert.ok(prErr, 'UPDATE status purchase_requests langsung wajib ditolak');
    });

    it('7. IDOR & akses terbatas: Staff A tidak bisa baca PR Staff B, dokumen, maupun booking', async () => {
      const { data: prData } = await staffASb.from('purchase_requests').select('id').eq('id', prStaffBId);
      assert.equal((prData || []).length, 0);

      const { data: docData } = await staffASb.from('documents').select('id').eq('id', docTestId);
      assert.equal((docData || []).length, 0);

      const { data: bkData } = await staffASb.from('tour_bookings').select('id').eq('id', bkTestId);
      assert.equal((bkData || []).length, 0);
    });

    it('8. Self-approve ditolak termasuk untuk Admin', async () => {
      const { error } = await adminUserSb.rpc('approve_purchase_request', {
        p_pr_id: prAdminSelfId,
        p_action: 'approve'
      });
      assert.ok(error, 'Admin wajib ditolak saat menyetujui PR buatannya sendiri');
    });

    it('9. RPC dengan p_user_name palsu mencatat identitas dari JWT', async () => {
      const { data, error } = await adminUserSb.rpc('post_journal_entry_atomic', {
        p_entry: { id: `je-jwt-${stamp}`, entry_number: `JU-JWT-${stamp}`, entry_date: '2026-12-21', description: 'JWT actor test' },
        p_lines: [
          { accountCode: '1-1001', accountName: 'Kas', debit: 1000, credit: 0 },
          { accountCode: '4-1001', accountName: 'Pendapatan', debit: 0, credit: 1000 }
        ],
        p_user_name: 'SPOOFED_BOSS'
      });
      assert.equal(error, null);
      assert.notEqual(data?.posted_by, 'SPOOFED_BOSS');
      assert.ok(data?.posted_by === 'Test admin' || data?.posted_by === adminEmail);
      await adminSb.from('journal_lines').delete().eq('journal_entry_id', `je-jwt-${stamp}`);
      await adminSb.from('journal_entries').delete().eq('id', `je-jwt-${stamp}`);
    });

    it('10. Dokumen di bucket privat erp-documents tidak bisa diunduh tanpa login', async () => {
      const { data, error } = await anonSb.storage.from('erp-documents').download(storagePath);
      assert.ok(error || !data, 'anon tidak boleh mengunduh file dari bucket privat erp-documents');
    });

    it('11. Periode Locked ditolak via RPC maupun via tulis langsung', async () => {
      const { error: rpcErr } = await adminUserSb.rpc('post_journal_entry_atomic', {
        p_entry: { id: `je-lock-${stamp}`, entry_number: `JU-LOCK-${stamp}`, entry_date: '2099-01-15', description: 'Lock test' },
        p_lines: [
          { accountCode: '1-1001', accountName: 'Kas', debit: 1000, credit: 0 },
          { accountCode: '4-1001', accountName: 'Pendapatan', debit: 0, credit: 1000 }
        ]
      });
      assert.ok(rpcErr);

      const { error: directPrErr } = await adminUserSb.from('purchase_requests').insert({
        id: `pr-lock-${stamp}`, request_number: `PR-LOCK-${stamp}`, request_date: '2099-01-10',
        requester_name: 'Admin', department: 'Exec', vendor_name: 'V', title: 'Locked PR', total_payable: 1000
      });
      assert.ok(directPrErr);
    });

    it('12. Over-allocation ditolak via RPC create_payment_atomic', async () => {
      const { error } = await adminUserSb.rpc('create_payment_atomic', {
        p_payment: { id: `pay-over-${stamp}`, payment_number: `PAY-OVER-${stamp}`, payment_type: 'penerimaan', payment_date: '2026-12-21', cash_account_code: '1-1002' },
        p_allocations: [{ invoice_type: 'sales', invoice_id: siTestId, invoice_number: `INV-SEC-${stamp}`, amount: 999999999 }],
        p_journal_entry: { id: `je-over-${stamp}`, entry_number: `JU-OVER-${stamp}`, entry_date: '2026-12-21', description: 'Over alloc' },
        p_journal_lines: [
          { accountCode: '1-1002', accountName: 'Bank', debit: 999999999, credit: 0 },
          { accountCode: '1-1003', accountName: 'Piutang', debit: 0, credit: 999999999 }
        ]
      });
      assert.ok(error);
    });

    it('13. Pembayaran penuh + void_payment_atomic menghasilkan jurnal pembalik & status invoice kembali', async () => {
      const payId = `pay-ok-${stamp}`;
      const { error: payErr } = await adminUserSb.rpc('create_payment_atomic', {
        p_payment: { id: payId, payment_number: `PAY-OK-${stamp}`, payment_type: 'penerimaan', payment_date: '2026-12-21', cash_account_code: '1-1002' },
        p_allocations: [{ invoice_type: 'sales', invoice_id: siTestId, invoice_number: `INV-SEC-${stamp}`, amount: 500000 }],
        p_journal_entry: { id: `je-pay-${stamp}`, entry_number: `JU-PAY-${stamp}`, entry_date: '2026-12-21', description: 'Pay ok' },
        p_journal_lines: [
          { accountCode: '1-1002', accountName: 'Bank', debit: 500000, credit: 0 },
          { accountCode: '1-1003', accountName: 'Piutang', debit: 0, credit: 500000 }
        ]
      });
      assert.equal(payErr, null);
      const { data: invPaid } = await adminSb.from('sales_invoices').select('status, remaining_amount').eq('id', siTestId).single();
      assert.equal(invPaid.status, 'Lunas');
      assert.equal(Number(invPaid.remaining_amount), 0);

      // Void pembayaran atomik -> status invoice kembali & jurnal pembalik terbentuk
      const { data: voidRes, error: voidErr } = await adminUserSb.rpc('void_payment_atomic', {
        p_payment_id: payId,
        p_reason: 'Staging live void verification'
      });
      assert.equal(voidErr, null);
      assert.equal(voidRes?.status, 'Void');
      assert.ok(voidRes?.reversal_journal_number);

      const { data: invRev } = await adminSb.from('sales_invoices').select('status, remaining_amount').eq('id', siTestId).single();
      assert.equal(invRev.status, 'Belum Dibayar');
      assert.equal(Number(invRev.remaining_amount), 500000);

      // Verifikasi pembersihan data uji
      await adminSb.from('payment_allocations').delete().eq('payment_id', payId);
      await adminSb.from('payments').delete().eq('id', payId);
      await adminSb.from('journal_lines').delete().in('journal_entry_id', [`je-pay-${stamp}`, `je-rev-${payId}`]);
      await adminSb.from('journal_entries').delete().in('id', [`je-pay-${stamp}`, `je-rev-${payId}`]);
    });

    it('14. Posting payroll via RPC oleh role tanpa manage_payroll ditolak', async () => {
      for (const [label, client] of [['Staff', staffASb], ['Manager', managerSb], ['Tax Officer', taxSb]]) {
        const { error } = await client.rpc('post_payroll_run_atomic', {
          p_run: { payroll_number: `PRL-DENY-${stamp}`, period_month: 12, period_year: 2026, payroll_date: '2026-12-21', total_net_pay: 1000 },
          p_items: [],
          p_journal_entry: {},
          p_journal_lines: [],
          p_pr: null
        });
        assert.ok(error, `${label} wajib ditolak saat posting payroll`);
      }
    });

    it('15. tax_records ditolak (read & write) untuk role tanpa manage_taxes (Staff)', async () => {
      const { data, error: selErr } = await staffASb.from('tax_records').select('*').limit(1);
      assert.ok(selErr || (Array.isArray(data) && data.length === 0), 'Staff tidak boleh membaca tax_records');
      const { error: insErr } = await staffASb.from('tax_records').insert({
        id: `tax-deny-${stamp}`, tax_type: 'PPh 23', tax_period_month: 12, tax_period_year: 2026,
        transaction_date: '2026-12-21', taxpayer_name: 'Illegal'
      });
      assert.ok(insErr, 'Staff tidak boleh menulis tax_records');
    });
  }
);
