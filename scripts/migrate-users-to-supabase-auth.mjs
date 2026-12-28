/**
 * Skrip Migrasi Idempotent: app_users lama -> Supabase Auth (auth.users) + public.user_roles
 *
 * CARA MENJALANKAN (HANYA OLEH ADMIN, JANGAN COMMIT SERVICE_ROLE_KEY):
 *   SUPABASE_URL="https://xxx.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="eyJ..." \
 *   node scripts/migrate-users-to-supabase-auth.mjs
 *
 * - Tidak menghapus data user lama di app_users.
 * - Tidak pernah mencetak password plaintext atau password sementara.
 * - User yang dibuat akan di-set email_confirm: true dengan password acak kuat,
 *   lalu Admin/User melakukan Reset Password via Supabase Auth / Dashboard.
 */
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!url || !serviceKey) {
  console.error('ERROR: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib disetel di environment.');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

async function run() {
  const [{ data: roles, error: rErr }, { data: legacyUsers, error: uErr }] = await Promise.all([
    supabase.from('app_roles').select('id, name'),
    supabase.from('app_users').select('id, email, full_name, role, is_active, auth_user_id')
  ]);

  if (rErr) throw rErr;
  if (uErr) throw uErr;

  const roleMap = new Map((roles || []).map((r) => [r.name, r.id]));
  const { data: authList, error: listErr } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (listErr) throw listErr;

  const authByEmail = new Map((authList?.users || []).map((u) => [String(u.email || '').toLowerCase(), u]));

  let created = 0;
  let linked = 0;
  const resetList = [];

  for (const u of legacyUsers || []) {
    const email = String(u.email || '').trim().toLowerCase();
    if (!email) continue;

    let authUser = authByEmail.get(email);
    if (!authUser) {
      const tempPassword = crypto.randomBytes(24).toString('base64url');
      const { data: createdRes, error: cErr } = await supabase.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true
      });
      if (cErr) {
        console.error(`Gagal membuat auth.user untuk ${email}:`, cErr.message);
        continue;
      }
      authUser = createdRes.user;
      created += 1;
      resetList.push(email);
    }

    const roleId = roleMap.get(u.role) || roleMap.get('Staff / Requester') || null;
    const { error: urErr } = await supabase.from('user_roles').upsert({
      user_id: authUser.id,
      role_id: roleId,
      role_name: u.role || 'Staff / Requester',
      is_active: u.is_active !== false,
      updated_at: new Date().toISOString()
    });
    if (urErr) {
      console.error(`Gagal upsert user_roles untuk ${email}:`, urErr.message);
      continue;
    }

    const { error: linkErr } = await supabase
      .from('app_users')
      .update({ auth_user_id: authUser.id, password: null })
      .eq('id', u.id);
    if (linkErr) {
      console.error(`Gagal menautkan app_users untuk ${email}:`, linkErr.message);
      continue;
    }
    linked += 1;
  }

  console.log(`Migrasi selesai: ${created} user baru dibuat di auth.users, ${linked} user ditautkan ke user_roles.`);
  if (resetList.length > 0) {
    console.log('Email berikut wajib melakukan Reset Password di Supabase Auth Dashboard / email reset:');
    resetList.forEach((em) => console.log(`  - ${em}`));
  }
}

run().catch((err) => {
  console.error('Migrasi gagal:', err?.message || err);
  process.exit(1);
});

