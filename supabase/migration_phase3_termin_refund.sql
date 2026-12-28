-- ==============================================================================
-- FASE 3 (B.4 & B.5): JADWAL TERMIN FLEKSIBEL, DP MINIMUM,
--                     PEMBATALAN, CREDIT NOTE & REFUND (SoD 3 ORANG)
-- ==============================================================================
-- Catatan pajak: perlakuan PPN atas cancellation fee & credit note -> perlu konfirmasi pajak.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- B.4 PENGATURAN TERMIN & JADWAL PEMBAYARAN PER BOOKING
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_term_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  default_due_days INTEGER NOT NULL DEFAULT 7 CHECK (default_due_days >= 0),
  min_dp_percent NUMERIC(5, 2) NOT NULL DEFAULT 30.00 CHECK (min_dp_percent >= 0 AND min_dp_percent <= 100),
  settlement_cutoff_days_before_departure INTEGER NOT NULL DEFAULT 14 CHECK (settlement_cutoff_days_before_departure >= 0),
  reminder_days_before_due JSONB NOT NULL DEFAULT '[7,3,1]'::jsonb,
  updated_by_user_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.payment_term_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.payment_term_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_pts_select ON public.payment_term_settings;
CREATE POLICY rls_pts_select ON public.payment_term_settings FOR SELECT TO authenticated
  USING (public.has_permission('manage_sales') OR public.has_permission('view_finance'));
DROP POLICY IF EXISTS rls_pts_write ON public.payment_term_settings;
CREATE POLICY rls_pts_write ON public.payment_term_settings FOR ALL TO authenticated
  USING (public.is_admin() OR public.has_permission('manage_coa'))
  WITH CHECK (public.is_admin() OR public.has_permission('manage_coa'));

CREATE TABLE IF NOT EXISTS public.booking_payment_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id TEXT NOT NULL,
  sequence_no INTEGER NOT NULL DEFAULT 1,
  label TEXT NOT NULL,
  due_date DATE NOT NULL,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Paid', 'Overdue', 'Perlu Tindak Lanjut')),
  followup_flag BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_sent_at TIMESTAMPTZ,
  below_min_dp_approved_by UUID,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.booking_payment_schedules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_bps_select ON public.booking_payment_schedules;
CREATE POLICY rls_bps_select ON public.booking_payment_schedules FOR SELECT TO authenticated
  USING (public.has_permission('manage_sales') OR public.has_permission('view_finance') OR public.has_permission('view_audit'));

CREATE OR REPLACE FUNCTION public.save_booking_payment_schedule(
  p_booking_id TEXT,
  p_label TEXT,
  p_due_date DATE,
  p_amount NUMERIC,
  p_sequence_no INTEGER DEFAULT 1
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
  IF v_uid IS NULL OR NOT public.has_permission('manage_sales') THEN
    RAISE EXCEPTION 'Forbidden: memerlukan permission manage_sales.';
  END IF;
  INSERT INTO public.booking_payment_schedules (booking_id, sequence_no, label, due_date, amount, created_by_user_id)
  VALUES (p_booking_id, GREATEST(1, p_sequence_no), trim(p_label), p_due_date, p_amount, v_uid)
  RETURNING id INTO v_id;

  PERFORM public.log_audit_event(
    'CREATE_PAYMENT_SCHEDULE', 'booking_payment_schedules', v_id::TEXT, p_booking_id,
    NULL, jsonb_build_object('label', trim(p_label), 'due_date', p_due_date, 'amount', p_amount),
    'Jadwal termin booking dibuat'
  );
  RETURN jsonb_build_object('id', v_id, 'status', 'Pending');
END;
$$;

CREATE OR REPLACE FUNCTION public.flag_overdue_payment_schedules()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_permission('manage_sales') OR public.has_permission('view_finance')) THEN
    RAISE EXCEPTION 'Forbidden.';
  END IF;
  UPDATE public.booking_payment_schedules
  SET status = 'Perlu Tindak Lanjut',
      followup_flag = TRUE
  WHERE status IN ('Pending', 'Overdue')
    AND due_date < CURRENT_DATE
    AND paid_amount < amount;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('flagged', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.save_booking_payment_schedule(TEXT, TEXT, DATE, NUMERIC, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.flag_overdue_payment_schedules() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_booking_payment_schedule(TEXT, TEXT, DATE, NUMERIC, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.flag_overdue_payment_schedules() TO authenticated;

-- ------------------------------------------------------------------------------
-- B.5 KEBIJAKAN PEMBATALAN BERGANTI VERSI, AMBANG APPROVAL & REFUND (SoD 3 ORANG)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cancellation_policy_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version_code TEXT NOT NULL UNIQUE,
  effective_from DATE NOT NULL,
  effective_to DATE,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Active', 'Archived')),
  description TEXT,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cancellation_policy_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_version_id UUID NOT NULL REFERENCES public.cancellation_policy_versions(id) ON DELETE CASCADE,
  days_before_min INTEGER NOT NULL CHECK (days_before_min >= 0),
  days_before_max INTEGER CHECK (days_before_max IS NULL OR days_before_max >= days_before_min),
  fee_type TEXT NOT NULL CHECK (fee_type IN ('Percent', 'Fixed')),
  fee_value NUMERIC(18, 2) NOT NULL CHECK (fee_value >= 0),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS public.cancellation_approval_thresholds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  min_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  max_amount NUMERIC(18, 2),
  require_admin_approval BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO public.cancellation_approval_thresholds (min_amount, max_amount, require_admin_approval, is_active)
SELECT 0, 10000000, FALSE, TRUE
WHERE NOT EXISTS (SELECT 1 FROM public.cancellation_approval_thresholds);

CREATE TABLE IF NOT EXISTS public.booking_cancellations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cancel_number TEXT NOT NULL UNIQUE,
  booking_id TEXT NOT NULL,
  policy_version_id UUID REFERENCES public.cancellation_policy_versions(id),
  status TEXT NOT NULL DEFAULT 'Diajukan'
    CHECK (status IN ('Diajukan', 'Disetujui', 'Refund Dibayar', 'Selesai', 'Ditolak')),
  cancel_date DATE NOT NULL DEFAULT CURRENT_DATE,
  days_before_departure INTEGER NOT NULL DEFAULT 0,
  policy_fee_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  supplier_nonrefundable_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  supplier_refund_expected NUMERIC(18, 2) NOT NULL DEFAULT 0,
  override_requested BOOLEAN NOT NULL DEFAULT FALSE,
  override_reason TEXT,
  approved_fee_amount NUMERIC(18, 2),
  refund_amount_customer NUMERIC(18, 2) NOT NULL DEFAULT 0,
  requested_by_user_id UUID NOT NULL,
  approved_l1_by_user_id UUID,
  approved_l1_at TIMESTAMPTZ,
  approved_l2_by_user_id UUID,
  approved_l2_at TIMESTAMPTZ,
  paid_by_user_id UUID,
  paid_at TIMESTAMPTZ,
  rejected_reason TEXT,
  voided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number TEXT NOT NULL UNIQUE,
  cancellation_id UUID NOT NULL REFERENCES public.booking_cancellations(id),
  sales_invoice_id TEXT,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  dpp_reversal NUMERIC(18, 2) NOT NULL DEFAULT 0,
  tax_reversal NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_credit NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Posted' CHECK (status IN ('Posted', 'Voided')),
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.cancellation_policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cancellation_policy_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cancellation_approval_thresholds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_cpv_select ON public.cancellation_policy_versions;
CREATE POLICY rls_cpv_select ON public.cancellation_policy_versions FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS rls_cpr_select ON public.cancellation_policy_rules;
CREATE POLICY rls_cpr_select ON public.cancellation_policy_rules FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS rls_cat_select ON public.cancellation_approval_thresholds;
CREATE POLICY rls_cat_select ON public.cancellation_approval_thresholds FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS rls_bc_select ON public.booking_cancellations;
CREATE POLICY rls_bc_select ON public.booking_cancellations FOR SELECT TO authenticated
  USING (public.has_permission('manage_sales') OR public.has_permission('approve_refund') OR public.has_permission('pay_purchase') OR public.has_permission('view_finance') OR public.has_permission('view_audit'));
DROP POLICY IF EXISTS rls_cn_select ON public.credit_notes;
CREATE POLICY rls_cn_select ON public.credit_notes FOR SELECT TO authenticated
  USING (public.has_permission('manage_sales') OR public.has_permission('view_finance') OR public.has_permission('view_audit'));

-- RPC 1: Sales Mengajukan Pembatalan
CREATE OR REPLACE FUNCTION public.request_booking_cancellation(
  p_booking_id TEXT,
  p_days_before_departure INTEGER,
  p_policy_fee_amount NUMERIC,
  p_supplier_nonrefundable_amount NUMERIC,
  p_supplier_refund_expected NUMERIC,
  p_refund_amount_customer NUMERIC,
  p_override_requested BOOLEAN DEFAULT FALSE,
  p_override_reason TEXT DEFAULT '',
  p_cancel_date DATE DEFAULT CURRENT_DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_no TEXT;
  v_id UUID;
BEGIN
  IF v_uid IS NULL OR NOT public.has_permission('manage_sales') THEN
    RAISE EXCEPTION 'Forbidden: hanya Sales/Admin (manage_sales) yang dapat mengajukan pembatalan.';
  END IF;

  PERFORM public.assert_period_open(to_char(p_cancel_date, 'YYYY-MM'));

  IF p_policy_fee_amount < p_supplier_nonrefundable_amount AND NOT COALESCE(p_override_requested, FALSE) THEN
    RAISE EXCEPTION 'Biaya pembatalan (%) tidak boleh lebih kecil dari biaya non-refundable supplier (%) kecuali mengajukan override.', p_policy_fee_amount, p_supplier_nonrefundable_amount;
  END IF;
  IF COALESCE(p_override_requested, FALSE) AND COALESCE(trim(p_override_reason), '') = '' THEN
    RAISE EXCEPTION 'Alasan override wajib diisi.';
  END IF;

  v_no := public.next_document_number('CANCELLATION', 'CXL', to_char(p_cancel_date, 'YYYYMM'), 3);

  INSERT INTO public.booking_cancellations (
    cancel_number, booking_id, status, cancel_date, days_before_departure,
    policy_fee_amount, supplier_nonrefundable_amount, supplier_refund_expected,
    override_requested, override_reason, refund_amount_customer, requested_by_user_id
  ) VALUES (
    v_no, p_booking_id, 'Diajukan', p_cancel_date, GREATEST(0, p_days_before_departure),
    GREATEST(0, p_policy_fee_amount), GREATEST(0, p_supplier_nonrefundable_amount), GREATEST(0, p_supplier_refund_expected),
    COALESCE(p_override_requested, FALSE), NULLIF(trim(p_override_reason), ''), GREATEST(0, p_refund_amount_customer), v_uid
  ) RETURNING id INTO v_id;

  PERFORM public.log_audit_event(
    'REQUEST_BOOKING_CANCELLATION', 'booking_cancellations', v_id::TEXT, v_no,
    NULL, jsonb_build_object('booking_id', p_booking_id, 'refund_customer', p_refund_amount_customer),
    COALESCE(NULLIF(trim(p_override_reason), ''), 'Pengajuan pembatalan booking')
  );

  RETURN jsonb_build_object('id', v_id, 'cancel_number', v_no, 'status', 'Diajukan');
END;
$$;

-- RPC 2: Manager / Admin Menyetujui Pembatalan (SoD: Penyetuju != Pengaju) + Credit Note
CREATE OR REPLACE FUNCTION public.approve_booking_cancellation(
  p_cancellation_id UUID,
  p_approved_fee_amount NUMERIC DEFAULT NULL,
  p_sales_invoice_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_cxl RECORD;
  v_needs_admin BOOLEAN := FALSE;
  v_cn_no TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.has_permission('approve_refund') THEN
    RAISE EXCEPTION 'Forbidden: memerlukan permission approve_refund.';
  END IF;

  SELECT * INTO v_cxl FROM public.booking_cancellations WHERE id = p_cancellation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dokumen pembatalan tidak ditemukan.';
  END IF;
  PERFORM public.assert_period_open(to_char(v_cxl.cancel_date, 'YYYY-MM'));

  IF v_cxl.requested_by_user_id = v_uid THEN
    RAISE EXCEPTION 'Pemisahan Tugas (SoD): pengaju pembatalan tidak boleh menyetujui pengajuannya sendiri.';
  END IF;

  SELECT COALESCE(bool_or(require_admin_approval), FALSE) INTO v_needs_admin
  FROM public.cancellation_approval_thresholds
  WHERE is_active = TRUE
    AND v_cxl.refund_amount_customer >= min_amount
    AND (max_amount IS NULL OR v_cxl.refund_amount_customer <= max_amount);

  IF v_cxl.approved_l1_by_user_id IS NULL THEN
    IF v_needs_admin THEN
      UPDATE public.booking_cancellations
      SET approved_l1_by_user_id = v_uid,
          approved_l1_at = now(),
          approved_fee_amount = COALESCE(p_approved_fee_amount, v_cxl.policy_fee_amount)
      WHERE id = p_cancellation_id;

      PERFORM public.log_audit_event(
        'APPROVE_CANCELLATION_L1', 'booking_cancellations', p_cancellation_id::TEXT, v_cxl.cancel_number,
        jsonb_build_object('status', v_cxl.status), jsonb_build_object('status', 'Diajukan', 'awaiting_admin', TRUE),
        'Persetujuan Manager L1 — menunggu persetujuan Admin karena di atas ambang nominal'
      );
      RETURN jsonb_build_object('id', p_cancellation_id, 'status', 'Diajukan', 'awaiting_admin', TRUE);
    END IF;
  ELSE
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'Forbidden: persetujuan tahap kedua di atas ambang wajib dilakukan oleh Admin.';
    END IF;
    IF v_cxl.approved_l1_by_user_id = v_uid THEN
      RAISE EXCEPTION 'Pemisahan Tugas (SoD): penyetuju Admin tahap 2 harus berbeda dari penyetuju Manager tahap 1.';
    END IF;
    UPDATE public.booking_cancellations
    SET approved_l2_by_user_id = v_uid, approved_l2_at = now()
    WHERE id = p_cancellation_id;
  END IF;

  UPDATE public.booking_cancellations
  SET status = 'Disetujui',
      approved_l1_by_user_id = COALESCE(approved_l1_by_user_id, v_uid),
      approved_l1_at = COALESCE(approved_l1_at, now()),
      approved_fee_amount = COALESCE(p_approved_fee_amount, approved_fee_amount, v_cxl.policy_fee_amount)
  WHERE id = p_cancellation_id;

  v_cn_no := public.next_document_number('CREDIT_NOTE', 'CN', to_char(v_cxl.cancel_date, 'YYYYMM'), 3);
  INSERT INTO public.credit_notes (
    credit_note_number, cancellation_id, sales_invoice_id, issue_date,
    dpp_reversal, tax_reversal, total_credit, status, created_by_user_id
  ) VALUES (
    v_cn_no, p_cancellation_id, p_sales_invoice_id, v_cxl.cancel_date,
    v_cxl.refund_amount_customer, 0, v_cxl.refund_amount_customer, 'Posted', v_uid
  );

  PERFORM public.log_audit_event(
    'APPROVE_BOOKING_CANCELLATION', 'booking_cancellations', p_cancellation_id::TEXT, v_cxl.cancel_number,
    jsonb_build_object('status', v_cxl.status), jsonb_build_object('status', 'Disetujui', 'credit_note', v_cn_no),
    'Pembatalan disetujui & Credit Note diterbitkan'
  );

  RETURN jsonb_build_object('id', p_cancellation_id, 'status', 'Disetujui', 'credit_note_number', v_cn_no);
END;
$$;

-- RPC 3: Finance Membayar Refund (SoD 3 Orang: Pembayar != Pengaju != Penyetuju)
CREATE OR REPLACE FUNCTION public.pay_booking_refund(
  p_cancellation_id UUID,
  p_payment_date DATE DEFAULT CURRENT_DATE,
  p_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_cxl RECORD;
  v_next_status TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.has_permission('pay_purchase') THEN
    RAISE EXCEPTION 'Forbidden: hanya Finance (pay_purchase) yang dapat membayar refund.';
  END IF;

  SELECT * INTO v_cxl FROM public.booking_cancellations WHERE id = p_cancellation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dokumen pembatalan tidak ditemukan.';
  END IF;
  IF v_cxl.status <> 'Disetujui' THEN
    RAISE EXCEPTION 'Refund hanya dapat dibayar untuk pembatalan berstatus Disetujui (saat ini: %).', v_cxl.status;
  END IF;
  PERFORM public.assert_period_open(to_char(p_payment_date, 'YYYY-MM'));

  IF v_cxl.requested_by_user_id = v_uid
     OR v_cxl.approved_l1_by_user_id = v_uid
     OR (v_cxl.approved_l2_by_user_id IS NOT NULL AND v_cxl.approved_l2_by_user_id = v_uid) THEN
    RAISE EXCEPTION 'Pemisahan Tugas (SoD 3 Orang): pembayar refund harus berbeda dari pengaju maupun penyetuju.';
  END IF;

  v_next_status := CASE WHEN v_cxl.supplier_refund_expected <= 0 THEN 'Selesai' ELSE 'Refund Dibayar' END;

  UPDATE public.booking_cancellations
  SET status = v_next_status,
      paid_by_user_id = v_uid,
      paid_at = now()
  WHERE id = p_cancellation_id;

  PERFORM public.log_audit_event(
    'PAY_BOOKING_REFUND', 'booking_cancellations', p_cancellation_id::TEXT, v_cxl.cancel_number,
    jsonb_build_object('status', v_cxl.status),
    jsonb_build_object('status', v_next_status, 'refund_paid', v_cxl.refund_amount_customer),
    COALESCE(NULLIF(trim(p_note), ''), 'Pembayaran refund pelanggan')
  );

  RETURN jsonb_build_object('id', p_cancellation_id, 'status', v_next_status);
END;
$$;

REVOKE ALL ON FUNCTION public.request_booking_cancellation(TEXT, INTEGER, NUMERIC, NUMERIC, NUMERIC, NUMERIC, BOOLEAN, TEXT, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_booking_cancellation(UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pay_booking_refund(UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_booking_cancellation(TEXT, INTEGER, NUMERIC, NUMERIC, NUMERIC, NUMERIC, BOOLEAN, TEXT, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_booking_cancellation(UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pay_booking_refund(UUID, DATE, TEXT) TO authenticated;

