-- ==============================================================================
-- PATCH PERBAIKAN 4 TEMUAN LIVE STAGING (Tests #6, #9, #11, #13)
-- Jalankan di Supabase STAGING -> SQL Editor -> Run
-- ==============================================================================

-- 1. PERBAIKAN Tests #9 & #13: tambah kolom line_number yang hilang di journal_lines
ALTER TABLE public.journal_lines
  ADD COLUMN IF NOT EXISTS line_number INTEGER;

-- 2. PERBAIKAN Test #11: kunci periode pada purchase_requests & sales_invoices
CREATE OR REPLACE FUNCTION public.trg_guard_pr_period()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.request_date IS NOT NULL THEN
    PERFORM public.assert_period_open(NEW.request_date);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.request_date IS NOT NULL THEN
    PERFORM public.assert_period_open(OLD.request_date);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pr_period_lock ON public.purchase_requests;
CREATE TRIGGER trg_pr_period_lock
  BEFORE INSERT OR UPDATE ON public.purchase_requests
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_pr_period();

CREATE OR REPLACE FUNCTION public.trg_guard_si_period()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.invoice_date IS NOT NULL THEN
    PERFORM public.assert_period_open(NEW.invoice_date);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.invoice_date IS NOT NULL THEN
    PERFORM public.assert_period_open(OLD.invoice_date);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_si_period_lock ON public.sales_invoices;
CREATE TRIGGER trg_si_period_lock
  BEFORE INSERT OR UPDATE ON public.sales_invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_si_period();

-- 3. PERBAIKAN Test #6: pastikan perubahan status sales_invoices & purchase_requests
--    di luar RPC langsung melempar exception (bukan diam-diam 0 rows oleh RLS).
DROP POLICY IF EXISTS rls_si_update ON public.sales_invoices;
CREATE POLICY rls_si_update ON public.sales_invoices FOR UPDATE TO authenticated
  USING (public.has_permission('manage_sales'))
  WITH CHECK (public.has_permission('manage_sales'));

DROP TRIGGER IF EXISTS trg_si_status_rpc ON public.sales_invoices;
CREATE TRIGGER trg_si_status_rpc
  BEFORE UPDATE ON public.sales_invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_status_via_rpc();

DROP TRIGGER IF EXISTS trg_pr_status_rpc ON public.purchase_requests;
CREATE TRIGGER trg_pr_status_rpc
  BEFORE UPDATE ON public.purchase_requests
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_status_via_rpc();

