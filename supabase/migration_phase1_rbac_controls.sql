-- ==============================================================================
-- FASE 1 (B.2): RBAC GRANULAR, 3 ROLE BARU, DUAL CONTROL REKENING VENDOR,
--               APPROVAL PAYROLL, PENOMORAN ATOMIK & MASKING PII
-- ==============================================================================
-- AMAN UNTUK DATA: Idempotent, tidak menghapus transaksi maupun pengguna lama.
-- ==============================================================================

-- 1. ROLE BARU & PERMISSION GRANULAR PADA app_roles
INSERT INTO public.app_roles (id, name, description, permissions, is_system) VALUES
  ('role-sales', 'Sales / Reservasi', 'Tim penjualan & reservasi paket tour, booking, dan pengajuan pembatalan',
   '["manage_sales","manage_documents","create_purchase","view_reports"]'::jsonb, TRUE),
  ('role-ops', 'Operasional / Tour Leader', 'Tim operasional lapangan untuk pelaksanaan tour & pengajuan biaya',
   '["create_purchase","manage_documents","view_reports"]'::jsonb, TRUE),
  ('role-auditor', 'Auditor', 'Akses baca penuh (read-only) untuk pemeriksaan keuangan dan audit log',
   '["view_finance","view_audit","view_reports","export_data"]'::jsonb, TRUE)
ON CONFLICT (id) DO UPDATE SET
  description = EXCLUDED.description,
  permissions = EXCLUDED.permissions;

-- Perbarui permission role sistem eksisting agar mencakup 6 permission baru
UPDATE public.app_roles
SET permissions = '["manage_users","manage_roles","manage_coa","manage_vendors","create_purchase","approve_purchase","pay_purchase","manage_sales","manage_payroll","manage_taxes","manage_documents","post_manual_journal","void_payment","close_period","reopen_period","approve_refund","export_data","view_finance","view_payroll","view_audit","view_pii","view_reports"]'::jsonb
WHERE id = 'role-admin';

UPDATE public.app_roles
SET permissions = '["manage_coa","manage_vendors","create_purchase","approve_purchase","pay_purchase","manage_sales","manage_payroll","manage_taxes","manage_documents","post_manual_journal","void_payment","close_period","export_data","view_finance","view_payroll","view_pii","view_reports"]'::jsonb
WHERE id = 'role-finance';

UPDATE public.app_roles
SET permissions = '["manage_vendors","manage_taxes","export_data","view_finance","view_reports"]'::jsonb
WHERE id = 'role-tax';

UPDATE public.app_roles
SET permissions = '["create_purchase","approve_purchase","approve_refund","export_data","view_finance","view_reports"]'::jsonb
WHERE id = 'role-manager';

-- 2. PENOMORAN DOKUMEN ATOMIK DI SERVER (UPDATE ... RETURNING)
CREATE TABLE IF NOT EXISTS public.document_number_sequences (
  doc_type TEXT NOT NULL,
  period_code TEXT NOT NULL,
  prefix TEXT NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (doc_type, period_code)
);

ALTER TABLE public.document_number_sequences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_doc_seq_select ON public.document_number_sequences;
CREATE POLICY rls_doc_seq_select ON public.document_number_sequences
  FOR SELECT TO authenticated
  USING (public.has_permission('view_finance') OR public.has_permission('create_purchase') OR public.has_permission('manage_sales'));

CREATE OR REPLACE FUNCTION public.next_document_number(
  p_doc_type TEXT,
  p_prefix TEXT,
  p_period_code TEXT DEFAULT to_char(CURRENT_DATE, 'YYYYMM'),
  p_digits INTEGER DEFAULT 3
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: login diperlukan.';
  END IF;

  INSERT INTO public.document_number_sequences (doc_type, period_code, prefix, last_number, updated_at)
  VALUES (upper(trim(p_doc_type)), trim(p_period_code), upper(trim(p_prefix)), 1, now())
  ON CONFLICT (doc_type, period_code)
  DO UPDATE SET
    last_number = public.document_number_sequences.last_number + 1,
    updated_at = now()
  RETURNING last_number INTO v_seq;

  RETURN upper(trim(p_prefix)) || '-' || trim(p_period_code) || '-' || lpad(v_seq::TEXT, GREATEST(3, COALESCE(p_digits, 3)), '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_document_number(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_document_number(TEXT, TEXT, TEXT, INTEGER) TO authenticated;

-- 3. DUAL CONTROL PERUBAHAN REKENING VENDOR (SoD: Pengaju != Penyetuju)
CREATE TABLE IF NOT EXISTS public.vendor_bank_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id TEXT NOT NULL,
  old_bank_name TEXT,
  old_bank_account TEXT,
  old_bank_account_holder TEXT,
  new_bank_name TEXT NOT NULL,
  new_bank_account TEXT NOT NULL,
  new_bank_account_holder TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Menunggu Persetujuan' CHECK (status IN ('Menunggu Persetujuan', 'Disetujui', 'Ditolak')),
  requested_by_user_id UUID NOT NULL,
  requested_by_name TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by_user_id UUID,
  reviewed_by_name TEXT,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT
);

ALTER TABLE public.vendor_bank_change_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_vbcr_select ON public.vendor_bank_change_requests;
CREATE POLICY rls_vbcr_select ON public.vendor_bank_change_requests
  FOR SELECT TO authenticated
  USING (public.has_permission('manage_vendors') OR public.has_permission('approve_purchase') OR public.has_permission('view_audit'));

CREATE OR REPLACE FUNCTION public.request_vendor_bank_change(
  p_vendor_id TEXT,
  p_new_bank_name TEXT,
  p_new_bank_account TEXT,
  p_new_bank_account_holder TEXT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT := public.get_actor_display_name();
  v_vendor RECORD;
  v_req_id UUID;
BEGIN
  IF v_uid IS NULL OR NOT public.has_permission('manage_vendors') THEN
    RAISE EXCEPTION 'Forbidden: memerlukan permission manage_vendors.';
  END IF;
  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'Alasan perubahan rekening vendor wajib diisi.';
  END IF;

  SELECT id, bank_name, bank_account, bank_account_holder INTO v_vendor
  FROM public.vendors WHERE id = p_vendor_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vendor % tidak ditemukan.', p_vendor_id;
  END IF;

  INSERT INTO public.vendor_bank_change_requests (
    vendor_id, old_bank_name, old_bank_account, old_bank_account_holder,
    new_bank_name, new_bank_account, new_bank_account_holder,
    reason, requested_by_user_id, requested_by_name
  ) VALUES (
    v_vendor.id, v_vendor.bank_name, v_vendor.bank_account, v_vendor.bank_account_holder,
    trim(p_new_bank_name), trim(p_new_bank_account), trim(p_new_bank_account_holder),
    trim(p_reason), v_uid, v_actor
  ) RETURNING id INTO v_req_id;

  PERFORM public.log_audit_event(
    'REQUEST_VENDOR_BANK_CHANGE', 'vendor_bank_change_requests', v_req_id::TEXT, p_vendor_id,
    jsonb_build_object('bank_name', v_vendor.bank_name, 'bank_account', v_vendor.bank_account),
    jsonb_build_object('bank_name', trim(p_new_bank_name), 'bank_account', trim(p_new_bank_account)),
    trim(p_reason)
  );

  RETURN jsonb_build_object('id', v_req_id, 'status', 'Menunggu Persetujuan');
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_vendor_bank_change(
  p_request_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT := public.get_actor_display_name();
  v_req RECORD;
BEGIN
  IF v_uid IS NULL OR NOT public.has_permission('approve_purchase') THEN
    RAISE EXCEPTION 'Forbidden: memerlukan permission approve_purchase.';
  END IF;

  SELECT * INTO v_req FROM public.vendor_bank_change_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permintaan perubahan rekening tidak ditemukan.';
  END IF;
  IF v_req.status <> 'Menunggu Persetujuan' THEN
    RAISE EXCEPTION 'Permintaan sudah berstatus %.', v_req.status;
  END IF;
  IF v_req.requested_by_user_id = v_uid THEN
    RAISE EXCEPTION 'Pemisahan Tugas (SoD): pengaju perubahan rekening tidak boleh menyetujui permintaannya sendiri.';
  END IF;

  IF p_decision = 'Disetujui' THEN
    UPDATE public.vendors
    SET bank_name = v_req.new_bank_name,
        bank_account = v_req.new_bank_account,
        bank_account_holder = v_req.new_bank_account_holder
    WHERE id = v_req.vendor_id;
  ELSIF p_decision <> 'Ditolak' THEN
    RAISE EXCEPTION 'Keputusan harus Disetujui atau Ditolak.';
  END IF;

  UPDATE public.vendor_bank_change_requests
  SET status = p_decision,
      reviewed_by_user_id = v_uid,
      reviewed_by_name = v_actor,
      reviewed_at = now(),
      review_note = trim(COALESCE(p_note, ''))
  WHERE id = p_request_id;

  PERFORM public.log_audit_event(
    'REVIEW_VENDOR_BANK_CHANGE', 'vendor_bank_change_requests', p_request_id::TEXT, v_req.vendor_id,
    jsonb_build_object('status', v_req.status),
    jsonb_build_object('status', p_decision, 'new_bank_account', v_req.new_bank_account),
    COALESCE(NULLIF(trim(p_note), ''), p_decision)
  );

  RETURN jsonb_build_object('id', p_request_id, 'status', p_decision);
END;
$$;

REVOKE ALL ON FUNCTION public.request_vendor_bank_change(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_vendor_bank_change(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_vendor_bank_change(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_vendor_bank_change(UUID, TEXT, TEXT) TO authenticated;

-- 4. PERSETUJUAN SEBELUM POSTING PAYROLL (SoD: Pembuat != Penyetuju)
ALTER TABLE public.payroll_runs
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'Draft',
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS approved_by_user_id UUID,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.approve_payroll_run(
  p_payroll_run_id TEXT,
  p_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_run RECORD;
BEGIN
  IF v_uid IS NULL OR NOT (public.has_permission('approve_purchase') OR public.has_permission('approve_refund')) THEN
    RAISE EXCEPTION 'Forbidden: memerlukan hak persetujuan (approve_purchase).';
  END IF;

  SELECT * INTO v_run FROM public.payroll_runs WHERE id = p_payroll_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payroll run % tidak ditemukan.', p_payroll_run_id;
  END IF;
  IF v_run.created_by_user_id IS NOT NULL AND v_run.created_by_user_id = v_uid THEN
    RAISE EXCEPTION 'Pemisahan Tugas (SoD): pembuat payroll tidak boleh menyetujui payroll yang sama.';
  END IF;

  UPDATE public.payroll_runs
  SET approval_status = 'Disetujui',
      approved_by_user_id = v_uid,
      approved_at = now()
  WHERE id = p_payroll_run_id;

  PERFORM public.log_audit_event(
    'APPROVE_PAYROLL_RUN', 'payroll_runs', p_payroll_run_id, v_run.payroll_number,
    jsonb_build_object('approval_status', v_run.approval_status),
    jsonb_build_object('approval_status', 'Disetujui'),
    COALESCE(NULLIF(trim(p_note), ''), 'Persetujuan sebelum posting payroll')
  );

  RETURN jsonb_build_object('id', p_payroll_run_id, 'approval_status', 'Disetujui');
END;
$$;

REVOKE ALL ON FUNCTION public.approve_payroll_run(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_payroll_run(TEXT, TEXT) TO authenticated;

-- 5. VIEW MASKING PII (security_invoker = true) UNTUK PENEGAKAN view_pii
CREATE OR REPLACE VIEW public.v_vendors_masked
WITH (security_invoker = true) AS
SELECT
  id, code, name, type, category, city, payment_term, status,
  CASE WHEN public.has_permission('view_pii') THEN npwp ELSE '•••-MASKED-•••' END AS npwp,
  CASE WHEN public.has_permission('view_pii') THEN bank_name ELSE bank_name END AS bank_name,
  CASE WHEN public.has_permission('view_pii') THEN bank_account ELSE '••••••' || right(COALESCE(bank_account, ''), 4) END AS bank_account,
  CASE WHEN public.has_permission('view_pii') THEN bank_account_holder ELSE '***' END AS bank_account_holder
FROM public.vendors;

CREATE OR REPLACE VIEW public.v_employees_masked
WITH (security_invoker = true) AS
SELECT
  id, employee_code, full_name, department, position, employment_status, join_date, end_date,
  CASE WHEN public.has_permission('view_pii') THEN nik ELSE '••••••' || right(COALESCE(nik, ''), 4) END AS nik,
  CASE WHEN public.has_permission('view_pii') THEN npwp ELSE '•••-MASKED-•••' END AS npwp,
  CASE WHEN public.has_permission('view_pii') THEN bank_account ELSE '••••••' || right(COALESCE(bank_account, ''), 4) END AS bank_account
FROM public.employees;

GRANT SELECT ON public.v_vendors_masked, public.v_employees_masked TO authenticated;

