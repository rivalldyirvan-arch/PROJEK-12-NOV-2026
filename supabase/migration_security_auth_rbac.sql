-- ==============================================================================
-- TAHAP 2 (SEC-02): SUPABASE AUTH, TABEL user_roles, & HELPER has_permission()
-- ==============================================================================
-- AMAN UNTUK DATA: Tidak menghapus transaksi, master, maupun pengguna yang ada.
-- ==============================================================================

-- 1. PERBARUI PERMISSION DEFAULT PER DOMAIN (view_finance, view_payroll, view_audit, view_pii, manage_sales, manage_payroll, manage_documents)
UPDATE public.app_roles
SET permissions = (
  SELECT jsonb_agg(DISTINCT val)
  FROM jsonb_array_elements_text(
    COALESCE(permissions, '[]'::jsonb) || '["manage_payroll", "manage_sales", "manage_documents", "view_finance", "view_payroll", "view_audit", "view_pii"]'::jsonb
  ) AS val
)
WHERE name = 'Admin';

UPDATE public.app_roles
SET permissions = (
  SELECT jsonb_agg(DISTINCT val)
  FROM jsonb_array_elements_text(
    COALESCE(permissions, '[]'::jsonb) || '["manage_payroll", "manage_sales", "manage_documents", "view_finance", "view_payroll", "view_pii"]'::jsonb
  ) AS val
)
WHERE name = 'Finance & Accounting';

UPDATE public.app_roles
SET permissions = (
  SELECT jsonb_agg(DISTINCT val)
  FROM jsonb_array_elements_text(
    COALESCE(permissions, '[]'::jsonb) || '["view_finance"]'::jsonb
  ) AS val
)
WHERE name IN ('Tax Officer', 'Manager');

-- 2. TABEL OTORITATIS ROLE PENGGUNA (BUKAN user_metadata)
CREATE TABLE IF NOT EXISTS public.user_roles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role_id TEXT REFERENCES public.app_roles(id) ON DELETE RESTRICT,
    role_name VARCHAR(50) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_roles_role_name ON public.user_roles(role_name);

-- 3. TAUTKAN app_users KE auth.users & TAMBAH created_by_user_id DI purchase_requests
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

-- Hapus kewajiban kolom password plaintext (DROP dilakukan opsional setelah migrasi terverifikasi)
ALTER TABLE public.app_users
  ALTER COLUMN password DROP NOT NULL;

ALTER TABLE public.purchase_requests
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- 4. HELPER FUNCTIONS OTORISASI SERVER-SIDE (SET search_path = public)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ur.role_name
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid()
    AND ur.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'Admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_has BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT ur.role_name INTO v_role
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid()
    AND ur.is_active = TRUE
  LIMIT 1;

  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'Admin' THEN
    RETURN TRUE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.app_roles ar
    WHERE ar.name = v_role
      AND ar.permissions ? p_permission
  ) INTO v_has;

  RETURN COALESCE(v_has, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission(TEXT) TO authenticated;

-- 5. PEMISAHAN TUGAS (SEGREGATION OF DUTIES) DI LEVEL DATABASE
-- Pembuat pembelian TIDAK BOLEH menyetujui pengajuan pembelian yang sama (berlaku ketat termasuk Admin)
CREATE OR REPLACE FUNCTION public.enforce_purchase_separation_of_duties()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.created_by_user_id IS NULL AND auth.uid() IS NOT NULL THEN
      NEW.created_by_user_id := auth.uid();
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Cegah manipulasi created_by_user_id
    NEW.created_by_user_id := OLD.created_by_user_id;

    -- Saat status berubah ke Disetujui / Disetujui - Belum Dibayar
    IF NEW.status IN ('Disetujui', 'Disetujui - Belum Dibayar')
       AND OLD.status IS DISTINCT FROM NEW.status THEN
      IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: wajib login untuk menyetujui pembelian.';
      END IF;
      IF NOT public.has_permission('approve_purchase') THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak memiliki izin approve_purchase.';
      END IF;
      IF OLD.created_by_user_id IS NOT NULL AND OLD.created_by_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Pemisahan tugas: pembuat pengajuan pembelian tidak boleh menyetujui pengajuannya sendiri.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_purchase_sod ON public.purchase_requests;
CREATE TRIGGER trg_purchase_sod
  BEFORE INSERT OR UPDATE ON public.purchase_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_purchase_separation_of_duties();

