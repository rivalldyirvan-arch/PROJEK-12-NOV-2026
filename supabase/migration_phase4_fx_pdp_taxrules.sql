-- ==============================================================================
-- FASE 4 (B.3, B.6, B.8): KURS & SELISIH KURS, KEPATUHAN UU PDP & RETENSI,
--                         SERTA ATURAN PAJAK/PTKP/TER/BPJS BERTANGGAL BERLAKU
-- ==============================================================================
-- Catatan pajak: seluruh aturan PPN/PPh pada tax_rule_versions -> perlu konfirmasi pajak.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- B.3 TABEL KURS MULTI-SOURCE, LOCK KURS INVOICE & KURS PAJAK
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exchange_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  currency_code VARCHAR(10) NOT NULL,
  rate_date DATE NOT NULL,
  rate_source TEXT NOT NULL,
  rate_type TEXT NOT NULL CHECK (rate_type IN ('Beli', 'Jual', 'Tengah', 'Kurs Pajak')),
  rate_to_idr NUMERIC(18, 4) NOT NULL CHECK (rate_to_idr > 0),
  tax_rate_to_idr NUMERIC(18, 4),
  input_by_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (currency_code, rate_date, rate_source, rate_type)
);

ALTER TABLE public.exchange_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_fx_select ON public.exchange_rates;
CREATE POLICY rls_fx_select ON public.exchange_rates FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);

ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS currency_code VARCHAR(10) NOT NULL DEFAULT 'IDR',
  ADD COLUMN IF NOT EXISTS exchange_rate_snapshot NUMERIC(18, 4) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS tax_exchange_rate_snapshot NUMERIC(18, 4);

CREATE OR REPLACE FUNCTION public.save_exchange_rate(
  p_currency_code TEXT,
  p_rate_date DATE,
  p_rate_source TEXT,
  p_rate_type TEXT,
  p_rate_to_idr NUMERIC,
  p_tax_rate_to_idr NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
BEGIN
  IF v_uid IS NULL OR NOT (public.has_permission('manage_coa') OR public.has_permission('manage_taxes')) THEN
    RAISE EXCEPTION 'Forbidden: memerlukan permission manage_coa atau manage_taxes.';
  END IF;
  IF p_rate_to_idr <= 0 THEN
    RAISE EXCEPTION 'Nilai kurs harus lebih besar dari 0.';
  END IF;

  INSERT INTO public.exchange_rates (
    currency_code, rate_date, rate_source, rate_type, rate_to_idr, tax_rate_to_idr, input_by_user_id
  ) VALUES (
    upper(trim(p_currency_code)), p_rate_date, trim(p_rate_source), p_rate_type, p_rate_to_idr, p_tax_rate_to_idr, v_uid
  )
  ON CONFLICT (currency_code, rate_date, rate_source, rate_type)
  DO UPDATE SET
    rate_to_idr = EXCLUDED.rate_to_idr,
    tax_rate_to_idr = EXCLUDED.tax_rate_to_idr,
    input_by_user_id = v_uid
  RETURNING id INTO v_id;

  PERFORM public.log_audit_event(
    'SAVE_EXCHANGE_RATE', 'exchange_rates', v_id::TEXT, upper(trim(p_currency_code)) || '-' || p_rate_date::TEXT,
    NULL, jsonb_build_object('source', p_rate_source, 'type', p_rate_type, 'rate', p_rate_to_idr, 'tax_rate', p_tax_rate_to_idr),
    'Input/pembaruan kurs mata uang'
  );

  RETURN jsonb_build_object('id', v_id, 'currency_code', upper(trim(p_currency_code)), 'rate_to_idr', p_rate_to_idr);
END;
$$;

REVOKE ALL ON FUNCTION public.save_exchange_rate(TEXT, DATE, TEXT, TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_exchange_rate(TEXT, DATE, TEXT, TEXT, NUMERIC, NUMERIC) TO authenticated;

-- ------------------------------------------------------------------------------
-- B.6 KEPATUHAN UU PDP: PERSETUJUAN, RETENSI, DSR & LOG AKSES DOKUMEN IDENTITAS
-- ------------------------------------------------------------------------------
ALTER TABLE public.tour_bookings
  ADD COLUMN IF NOT EXISTS privacy_consent_given BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS privacy_consent_version TEXT,
  ADD COLUMN IF NOT EXISTS privacy_consent_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.retention_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_category TEXT NOT NULL UNIQUE,
  retention_months_after_completion INTEGER NOT NULL DEFAULT 6 CHECK (retention_months_after_completion >= 1),
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by_user_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.retention_policies (document_category, retention_months_after_completion, description)
VALUES
  ('identity_ktp_passport', 6, 'Dokumen identitas peserta (KTP/Paspor) dihapus N bulan setelah tour selesai (default awal: 6 bulan)'),
  ('tax_invoice_archive', 120, 'Arsip perpajakan & pembukuan (10 tahun)')
ON CONFLICT (document_category) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.retention_deletion_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id TEXT,
  document_category TEXT NOT NULL,
  storage_path TEXT,
  policy_months INTEGER NOT NULL,
  reason TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'Deleted'
);

CREATE TABLE IF NOT EXISTS public.data_subject_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type TEXT NOT NULL CHECK (request_type IN ('Akses', 'Koreksi', 'Hapus')),
  requester_name TEXT NOT NULL,
  requester_contact TEXT NOT NULL,
  booking_id TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'Diajukan' CHECK (status IN ('Diajukan', 'Diproses', 'Selesai', 'Ditolak')),
  due_date DATE NOT NULL DEFAULT (CURRENT_DATE + 3),
  handled_by_user_id UUID,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.document_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id TEXT NOT NULL,
  actor_user_id UUID NOT NULL,
  actor_name TEXT,
  action TEXT NOT NULL CHECK (action IN ('VIEW', 'DOWNLOAD')),
  purpose TEXT,
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retention_deletion_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_subject_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_access_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_rp_select ON public.retention_policies;
CREATE POLICY rls_rp_select ON public.retention_policies FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS rls_rp_write ON public.retention_policies;
CREATE POLICY rls_rp_write ON public.retention_policies FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS rls_rdl_select ON public.retention_deletion_logs;
CREATE POLICY rls_rdl_select ON public.retention_deletion_logs FOR SELECT TO authenticated
  USING (public.has_permission('view_audit') OR public.has_permission('manage_documents'));

DROP POLICY IF EXISTS rls_dsr_select ON public.data_subject_requests;
CREATE POLICY rls_dsr_select ON public.data_subject_requests FOR SELECT TO authenticated
  USING (public.has_permission('view_pii') OR public.has_permission('view_audit') OR public.is_admin());

DROP POLICY IF EXISTS rls_dal_select ON public.document_access_logs;
CREATE POLICY rls_dal_select ON public.document_access_logs FOR SELECT TO authenticated
  USING (public.has_permission('view_audit') OR public.is_admin());

CREATE OR REPLACE FUNCTION public.log_document_access(
  p_document_id TEXT,
  p_action TEXT,
  p_purpose TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT := public.get_actor_display_name();
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: login diperlukan.';
  END IF;
  IF p_action NOT IN ('VIEW', 'DOWNLOAD') THEN
    RAISE EXCEPTION 'Aksi harus VIEW atau DOWNLOAD.';
  END IF;

  INSERT INTO public.document_access_logs (document_id, actor_user_id, actor_name, action, purpose)
  VALUES (p_document_id, v_uid, v_actor, p_action, NULLIF(trim(p_purpose), ''))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id, 'logged', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.log_document_access(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_document_access(TEXT, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- B.8 ATURAN PAJAK, PTKP, TER & BATAS BPJS BERTANGGAL BERLAKU
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tax_rule_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_code TEXT NOT NULL,
  revenue_model TEXT NOT NULL DEFAULT 'All' CHECK (revenue_model IN ('All', 'Agen', 'Principal')),
  rate_percent NUMERIC(7, 4) NOT NULL CHECK (rate_percent >= 0),
  dpp_multiplier NUMERIC(7, 4) NOT NULL DEFAULT 1.0000 CHECK (dpp_multiplier >= 0),
  effective_from DATE NOT NULL,
  effective_to DATE,
  is_creditable BOOLEAN NOT NULL DEFAULT TRUE,
  coa_account_code TEXT,
  legal_reference TEXT,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Active', 'Archived')),
  notes TEXT,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payroll_regulatory_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version_code TEXT NOT NULL UNIQUE,
  effective_from DATE NOT NULL,
  effective_to DATE,
  bpjs_kes_cap NUMERIC(18, 2) NOT NULL DEFAULT 12000000,
  bpjs_jp_cap NUMERIC(18, 2) NOT NULL DEFAULT 10547400,
  bpjs_rates JSONB NOT NULL DEFAULT '{}'::jsonb,
  ptkp_table JSONB NOT NULL DEFAULT '{}'::jsonb,
  ter_table_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  legal_reference TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Draft', 'Active', 'Archived')),
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.tax_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_regulatory_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_trv_select ON public.tax_rule_versions;
CREATE POLICY rls_trv_select ON public.tax_rule_versions FOR SELECT TO authenticated
  USING (public.has_permission('manage_taxes') OR public.has_permission('view_finance'));
DROP POLICY IF EXISTS rls_trv_write ON public.tax_rule_versions;
CREATE POLICY rls_trv_write ON public.tax_rule_versions FOR ALL TO authenticated
  USING (public.has_permission('manage_taxes') OR public.is_admin())
  WITH CHECK (public.has_permission('manage_taxes') OR public.is_admin());

DROP POLICY IF EXISTS rls_prv_select ON public.payroll_regulatory_versions;
CREATE POLICY rls_prv_select ON public.payroll_regulatory_versions FOR SELECT TO authenticated
  USING (public.has_permission('view_payroll') OR public.has_permission('manage_payroll'));
DROP POLICY IF EXISTS rls_prv_write ON public.payroll_regulatory_versions;
CREATE POLICY rls_prv_write ON public.payroll_regulatory_versions FOR ALL TO authenticated
  USING (public.has_permission('manage_payroll') OR public.is_admin())
  WITH CHECK (public.has_permission('manage_payroll') OR public.is_admin());

