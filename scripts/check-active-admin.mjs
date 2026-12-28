/**
 * Pre-flight Guard: Pastikan minimal ada 1 Admin aktif di public.user_roles
 * yang terhubung ke akun valid di auth.users SEBELUM menjalankan migration_security_rls.sql.
 *
 * Cara menjalankan:
 *   $env:SUPABASE_URL="https://<project-ref>.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
 *   node scripts/check-active-admin.mjs
 */
import { createClient } from '@supabase/supabase-js';

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!url || !serviceKey) {
  console.error('ERROR: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib disetel.');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

async function main() {
  const { data: admins, error } = await supabase
    .from('user_roles')
    .select('user_id, role_name, is_active')
    .eq('role_name', 'Admin')
    .eq('is_active', true);

  if (error) {
    console.error('GAGAL membaca public.user_roles:', error.message);
    process.exit(1);
  }

  if (!admins || admins.length === 0) {
    console.error('STOP! Tidak ditemukan Admin aktif di public.user_roles. Jangan jalankan RLS dulu agar tidak terkunci!');
    process.exit(1);
  }

  const validAdmins = [];
  for (const row of admins) {
    const { data: authRes, error: authErr } = await supabase.auth.admin.getUserById(row.user_id);
    if (!authErr && authRes?.user?.email) {
      validAdmins.push({ user_id: row.user_id, email: authRes.user.email });
    }
  }

  if (validAdmins.length === 0) {
    console.error('STOP! Admin di user_roles tidak ada yang tertaut ke akun valid di auth.users.');
    process.exit(1);
  }

  console.log(`AMAN: Ditemukan ${validAdmins.length} Admin aktif di Supabase Auth + user_roles:`);
  validAdmins.forEach((a) => console.log(`  - ${a.email} (${a.user_id})`));
}

main().catch((err) => {
  console.error('Error:', err?.message || err);
  process.exit(1);
});

