/**
 * SEED DATA UJI KHUSUS PROJECT SUPABASE STAGING
 *
 * Skrip ini membuat 5 akun uji (Admin, Finance & Accounting, Manager, Staff / Requester, Tax Officer)
 * lengkap dengan role di `public.user_roles` dan profil di `public.app_users`,
 * plus data dummy minimal:
 *   - 1 periode akuntansi terbuka (Open)
 *   - 1 customer
 *   - 1 vendor
 *   - 1 paket tour
 *
 * PENGAMAN:
 *   - MENOLAK berjalan jika NODE_ENV=production.
 *   - MENOLAK berjalan jika STAGING_PROJECT_REF kosong.
 *   - MENOLAK berjalan jika STAGING_SUPABASE_URL tidak cocok dengan https://<STAGING_PROJECT_REF>.supabase.co.
 *   - Password dibuat acak setiap kali dijalankan dan HANYA ditampilkan di terminal.
 */
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
  console.error('STOP! Skrip ini TIDAK boleh dijalankan saat NODE_ENV=production.');
  process.exit(1);
}

const url = (process.env.STAGING_SUPABASE_URL || '').trim();
const projectRef = (process.env.STAGING_PROJECT_REF || '').trim();
const serviceKey = (process.env.STAGING_SERVICE_ROLE_KEY || '').trim();

if (!url || !projectRef || !serviceKey) {
  console.error('STOP! Wajib menyetel STAGING_SUPABASE_URL, STAGING_PROJECT_REF, dan STAGING_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const expectedPrefix = `https://${projectRef}.supabase.co`;
if (!url.startsWith(expectedPrefix)) {
  console.error(`STOP! STAGING_SUPABASE_URL (${url}) tidak cocok dengan STAGING_PROJECT_REF (${expectedPrefix}).`);
  console.error('Eksekusi dibatalkan untuk mencegah penulisan ke project yang salah (mis. produksi).');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const TEST_ACCOUNTS = [
  { key: 'admin', email: 'admin@staging.test', fullName: 'Admin Uji (Staging)', roleName: 'Admin', department: 'Executive & IT' },
  { key: 'finance', email: 'finance@staging.test', fullName: 'Finance Uji (Staging)', roleName: 'Finance & Accounting', department: 'Finance & Accounting' },
  { key: 'manager', email: 'manager@staging.test', fullName: 'Manager Uji (Staging)', roleName: 'Manager', department: 'Operations' },
  { key: 'staff', email: 'staff@staging.test', fullName: 'Staff Uji (Staging)', roleName: 'Staff / Requester', department: 'Operations' },
  { key: 'tax', email: 'tax@staging.test', fullName: 'Tax Officer Uji (Staging)', roleName: 'Tax Officer', department: 'Taxation' }
];

async function run() {
  console.log(`\nMemulai seed data uji pada STAGING project: ${projectRef} ...`);

  // 1. Pastikan role ID tersedia di app_roles
  const { data: roles, error: rErr } = await supabase.from('app_roles').select('id, name');
  if (rErr) {
    throw new Error(`Gagal membaca tabel app_roles (pastikan migrasi auth/rbac sudah dijalankan): ${rErr.message}`);
  }
  const roleMap = new Map((roles || []).map((r) => [r.name, r.id]));

  // 2. Ambil daftar user yang sudah ada di auth.users agar idempotent
  const { data: authList, error: listErr } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (listErr) throw listErr;
  const authByEmail = new Map((authList?.users || []).map((u) => [String(u.email || '').toLowerCase(), u]));

  const summary = [];

  for (const acc of TEST_ACCOUNTS) {
    const tempPassword = `Stg-${crypto.randomBytes(9).toString('base64url')}!`;
    let authUser = authByEmail.get(acc.email);

    if (!authUser) {
      const { data: created, error: cErr } = await supabase.auth.admin.createUser({
        email: acc.email,
        password: tempPassword,
        email_confirm: true
      });
      if (cErr) throw new Error(`Gagal membuat user ${acc.email}: ${cErr.message}`);
      authUser = created.user;
    } else {
      const { error: uErr } = await supabase.auth.admin.updateUserById(authUser.id, {
        password: tempPassword,
        email_confirm: true
      });
      if (uErr) throw new Error(`Gagal memperbarui password ${acc.email}: ${uErr.message}`);
    }

    const roleId = roleMap.get(acc.roleName) || null;
    const { error: urErr } = await supabase.from('user_roles').upsert({
      user_id: authUser.id,
      role_id: roleId,
      role_name: acc.roleName,
      is_active: true,
      updated_at: new Date().toISOString()
    });
    if (urErr) throw new Error(`Gagal upsert user_roles untuk ${acc.email}: ${urErr.message}`);

    const { error: profErr } = await supabase.from('app_users').upsert({
      id: `stg-usr-${acc.key}`,
      auth_user_id: authUser.id,
      email: acc.email,
      full_name: acc.fullName,
      role: acc.roleName,
      department: acc.department,
      is_active: true
    });
    if (profErr) throw new Error(`Gagal upsert app_users untuk ${acc.email}: ${profErr.message}`);

    summary.push({
      Role: acc.roleName,
      Email: acc.email,
      Password_Sementara_Staging: tempPassword
    });
  }

  // 3. Seed 1 periode akuntansi terbuka (Open)
  const { error: perErr } = await supabase.from('accounting_periods').upsert({
    id: 'per-2026-12',
    period_code: '2026-12',
    period_name: 'Desember 2026 (Staging)',
    start_date: '2026-12-01',
    end_date: '2026-12-31',
    status: 'Open'
  });
  if (perErr) console.warn('Peringatan seed accounting_periods:', perErr.message);

  // 4. Seed 1 customer
  const { error: custErr } = await supabase.from('customers').upsert({
    id: 'cust-stg-001',
    code: 'CUST-STG-001',
    name: 'PT Pelanggan Uji Staging',
    email: 'customer@staging.test',
    phone: '081200000001',
    address: 'Jl. Uji Coba No. 1, Jakarta'
  });
  if (custErr) console.warn('Peringatan seed customers:', custErr.message);

  // 5. Seed 1 vendor
  const { error: vndErr } = await supabase.from('vendors').upsert({
    id: 'vnd-stg-001',
    code: 'VND-STG-001',
    name: 'PT Vendor Uji Staging',
    email: 'vendor@staging.test',
    phone: '081200000002',
    address: 'Jl. Supplier No. 2, Jakarta'
  });
  if (vndErr) console.warn('Peringatan seed vendors:', vndErr.message);

  // 6. Seed 1 paket tour
  const { error: tourErr } = await supabase.from('tours').upsert({
    id: 'tour-stg-001',
    tour_code: 'TOUR-STG-001',
    name: 'Paket Uji Jepang 5D4N (Staging)',
    category: 'International',
    destination: 'Tokyo - Osaka',
    departure_date: '2027-02-10',
    return_date: '2027-02-14',
    duration_days: 5,
    quota: 20,
    min_go: 10,
    status: 'Open'
  });
  if (tourErr) console.warn('Peringatan seed tours:', tourErr.message);

  console.log('\n=== SEED STAGING BERHASIL ===');
  console.log('Simpan kredensial berikut (HANYA UNTUK STAGING, JANGAN DI-SHARE / COMMIT):');
  console.table(summary);
  console.log('Data dummy dibuat: Periode 2026-12 (Open), CUST-STG-001, VND-STG-001, TOUR-STG-001.\n');
}

run().catch((err) => {
  console.error('\nSeed staging GAGAL:', err?.message || err);
  process.exit(1);
});

