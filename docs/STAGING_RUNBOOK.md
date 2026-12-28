# Runbook Migrasi Keamanan — Staging & Produksi
## ERP Tour & Travel (Finance & Tax Core)

> **Prinsip utama:** JANGAN mengaktifkan `migration_security_rls.sql` sebelum:
> 1. Frontend baru (Supabase Auth) **sudah ter-deploy**.
> 2. Minimal **1 Admin aktif** terverifikasi di `public.user_roles` (`scripts/check-active-admin.mjs`).
> 3. Backup penuh sudah diambil di luar jam kerja.

---

## 1. Urutan Migrasi (Wajib Berurutan)

1. **Backup database** dari Dashboard Supabase (Backup/PITR) dan simpan arsip terenkripsi.
2. **Matikan pendaftaran publik** di *Supabase Dashboard → Authentication → Providers → Email → Allow new users to sign up = OFF*.
3. **Jalankan SQL Tahap 2 (RBAC & SoD Trigger):**
   - `supabase/migration_security_auth_rbac.sql`
4. **Migrasi pengguna lama ke Supabase Auth:**
   ```powershell
   $env:SUPABASE_URL="https://<project-ref>.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
   node scripts/migrate-users-to-supabase-auth.mjs
   ```
5. **Buat / pastikan Admin pertama aktif:**
   - Buka *Supabase Dashboard → Authentication → Users*, reset password Admin (atau klik *Send password recovery email*).
   - Pastikan baris Admin ada di `public.user_roles` (`role_name = 'Admin'`, `is_active = true`).
   - Jalankan skrip pengaman:
     ```powershell
     node scripts/check-active-admin.mjs
     ```
     Harus tampil: **`AMAN: Ditemukan 1+ Admin aktif`**.
6. **Deploy Frontend Baru (Supabase Auth) terlebih dahulu** ke Vercel (Staging / Production), lalu uji login Admin berhasil.
   - Verifikasi bundle produksi tidak lagi menampilkan quick-login demo atau default password `admin123`.
7. **Jalankan SQL Tahap 3 & 4 (RLS Ketat & Hardening RPC):**
   - `supabase/migration_security_rls.sql`
   - `supabase/migration_security_rpc.sql`
8. **Jalankan Tes Live STAGING:**
   ```powershell
   $env:STAGING_SUPABASE_URL="https://<staging-ref>.supabase.co"
   $env:STAGING_SUPABASE_ANON_KEY="<staging-anon-key>"
   $env:STAGING_SERVICE_ROLE_KEY="<staging-service-role-key>"
   node --test tests/stagingSecurity.live.test.js
   ```
   Seluruh **13 skenario live** wajib **PASS**.

---

## 2. Prosedur Rollback (Jika Terjadi Kendala)

- **Frontend:** Revert deployment Vercel ke build stabil sebelumnya.
- **SQL (berurutan terbalik):**
  1. `supabase/rollback_security_rpc.sql`
  2. `supabase/rollback_security_rls.sql` *(hanya untuk maintenance sementara; tetap mewajibkan `authenticated`)*
  3. `supabase/rollback_security_auth_rbac.sql` *(tidak menghapus akun di `auth.users` maupun data bisnis)*
- **Data:** Jika diperlukan pemulihan penuh, restore dari backup sebelum migrasi.

---

## 3. Checklist Sebelum & Sesudah Go-Live Produksi

- [ ] Semua 13 tes live STAGING hijau + uji manual login, buat PR, approve oleh user berbeda, bayar, void, cetak slip gaji.
- [ ] Backup baru diambil; eksekusi dilakukan di luar jam kerja.
- [ ] Frontend baru ter-deploy & terverifikasi **sebelum** RLS dijalankan.
- [ ] Setelah login baru terbukti berjalan: hapus kolom `app_users.password` (`ALTER TABLE public.app_users DROP COLUMN IF EXISTS password;`).
- [ ] Rotasi key yang pernah ada di `.env`.
- [ ] Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GEMINI_API_KEY`, dan `ALLOWED_ORIGINS` di **Vercel Environment Variables**.
- [ ] Pasang **Budget Alert** di Google Cloud Billing untuk kuota Gemini API.
- [ ] Aktifkan **MFA (2FA)** untuk seluruh akun **Admin** dan **Finance & Accounting**.

