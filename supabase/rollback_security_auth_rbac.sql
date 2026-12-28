-- ==============================================================================
-- ROLLBACK TAHAP 2 (SEC-02): Hapus trigger SoD, helper RBAC, & tabel user_roles
-- CATATAN: Tidak menghapus akun di auth.users maupun data transaksi.
-- ==============================================================================

DROP TRIGGER IF EXISTS trg_purchase_sod ON public.purchase_requests;
DROP FUNCTION IF EXISTS public.enforce_purchase_separation_of_duties();
DROP FUNCTION IF EXISTS public.has_permission(TEXT);
DROP FUNCTION IF EXISTS public.is_admin();
DROP FUNCTION IF EXISTS public.current_user_role();
DROP TABLE IF EXISTS public.user_roles;

