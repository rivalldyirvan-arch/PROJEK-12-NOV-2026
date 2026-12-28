-- ==============================================================================
-- TAHAP 3 (SEC-01 HARDENED): RLS PER DOMAIN, WRITE-ONLY-VIA-RPC, & STORAGE PRIVAT
-- ==============================================================================
-- - Mengganti view_reports dengan permission domain:
--   view_finance, view_payroll, view_audit, view_pii, manage_sales, manage_documents
-- - Tulis langsung ke journal_entries, journal_lines, payments, payment_allocations,
--   dan audit_logs DITUTUP (hanya melalui RPC SECURITY DEFINER / trigger).
-- - customers, tour_bookings, documents dibatasi per role + bucket Storage privat.
-- - Trigger menolak perubahan periode Closed/Locked, dokumen Posted, & ubah status
--   purchase_requests / sales_invoices di luar RPC.
-- ==============================================================================

-- 1. HAPUS SELURUH POLICY LAMA DI SCHEMA public
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;
END $$;

-- 2. AKTIFKAN RLS DI SEMUA TABEL PUBLIC
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.safe_exec(p_table TEXT, p_sql TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = p_table) THEN
    EXECUTE p_sql;
  END IF;
END $$;

-- 3. ROLES & USER_ROLES (Otoritatif RBAC)
SELECT pg_temp.safe_exec('app_roles', $$
  CREATE POLICY rls_app_roles_select ON public.app_roles FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
  CREATE POLICY rls_app_roles_write ON public.app_roles FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
$$);

SELECT pg_temp.safe_exec('user_roles', $$
  CREATE POLICY rls_user_roles_select ON public.user_roles FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_admin());
  CREATE POLICY rls_user_roles_write ON public.user_roles FOR ALL TO authenticated
    USING (public.is_admin()) WITH CHECK (public.is_admin());
$$);

-- 4. APP_USERS (Profil tanpa password)
SELECT pg_temp.safe_exec('app_users', $$
  CREATE POLICY rls_app_users_select ON public.app_users FOR SELECT TO authenticated
    USING (auth_user_id = auth.uid() OR public.has_permission('manage_users'));
  CREATE POLICY rls_app_users_insert ON public.app_users FOR INSERT TO authenticated
    WITH CHECK (public.has_permission('manage_users'));
  CREATE POLICY rls_app_users_update ON public.app_users FOR UPDATE TO authenticated
    USING (public.has_permission('manage_users')) WITH CHECK (public.has_permission('manage_users'));
  CREATE POLICY rls_app_users_delete ON public.app_users FOR DELETE TO authenticated
    USING (public.is_admin());
$$);

-- 5. AUDIT LOGS — READ-ONLY (view_audit), TULIS HANYA VIA RPC/TRIGGER
SELECT pg_temp.safe_exec('audit_logs', $$
  CREATE POLICY rls_audit_logs_select ON public.audit_logs FOR SELECT TO authenticated
    USING (public.has_permission('view_audit'));
$$);

SELECT pg_temp.safe_exec('asset_audit_logs', $$
  CREATE POLICY rls_asset_audit_logs_select ON public.asset_audit_logs FOR SELECT TO authenticated
    USING (public.has_permission('view_audit'));
$$);

-- 6. PAYROLL & DATA SENSITIF KARYAWAN (view_payroll / manage_payroll)
SELECT pg_temp.safe_exec('employees', $$
  CREATE POLICY rls_employees_select ON public.employees FOR SELECT TO authenticated
    USING (public.has_permission('view_payroll') OR public.has_permission('manage_payroll'));
  CREATE POLICY rls_employees_insert ON public.employees FOR INSERT TO authenticated
    WITH CHECK (public.has_permission('manage_payroll'));
  CREATE POLICY rls_employees_update ON public.employees FOR UPDATE TO authenticated
    USING (public.has_permission('manage_payroll')) WITH CHECK (public.has_permission('manage_payroll'));
  CREATE POLICY rls_employees_delete ON public.employees FOR DELETE TO authenticated
    USING (public.is_admin());
$$);

SELECT pg_temp.safe_exec('employee_loans', $$
  CREATE POLICY rls_employee_loans_select ON public.employee_loans FOR SELECT TO authenticated
    USING (public.has_permission('view_payroll') OR public.has_permission('manage_payroll'));
  CREATE POLICY rls_employee_loans_write ON public.employee_loans FOR ALL TO authenticated
    USING (public.has_permission('manage_payroll')) WITH CHECK (public.has_permission('manage_payroll'));
$$);

SELECT pg_temp.safe_exec('payroll_runs', $$
  CREATE POLICY rls_payroll_runs_select ON public.payroll_runs FOR SELECT TO authenticated
    USING (public.has_permission('view_payroll') OR public.has_permission('manage_payroll'));
  CREATE POLICY rls_payroll_runs_write ON public.payroll_runs FOR ALL TO authenticated
    USING (public.has_permission('manage_payroll')) WITH CHECK (public.has_permission('manage_payroll'));
$$);

SELECT pg_temp.safe_exec('payroll_items', $$
  CREATE POLICY rls_payroll_items_select ON public.payroll_items FOR SELECT TO authenticated
    USING (public.has_permission('view_payroll') OR public.has_permission('manage_payroll'));
  CREATE POLICY rls_payroll_items_write ON public.payroll_items FOR ALL TO authenticated
    USING (public.has_permission('manage_payroll')) WITH CHECK (public.has_permission('manage_payroll'));
$$);

SELECT pg_temp.safe_exec('payroll_settings', $$
  CREATE POLICY rls_payroll_settings_select ON public.payroll_settings FOR SELECT TO authenticated
    USING (public.has_permission('view_payroll') OR public.has_permission('manage_payroll'));
  CREATE POLICY rls_payroll_settings_write ON public.payroll_settings FOR ALL TO authenticated
    USING (public.has_permission('manage_payroll')) WITH CHECK (public.has_permission('manage_payroll'));
$$);

-- 7. JURNAL & PEMBAYARAN — TULIS LANGSUNG DITUTUP, HANYA LEWAT RPC SECURITY DEFINER
SELECT pg_temp.safe_exec('journal_entries', $$
  CREATE POLICY rls_je_select ON public.journal_entries FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('manage_coa'));
$$);

SELECT pg_temp.safe_exec('journal_lines', $$
  CREATE POLICY rls_jl_select ON public.journal_lines FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('manage_coa'));
$$);

SELECT pg_temp.safe_exec('payments', $$
  CREATE POLICY rls_payments_select ON public.payments FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('pay_purchase') OR public.has_permission('manage_sales'));
$$);

SELECT pg_temp.safe_exec('payment_allocations', $$
  CREATE POLICY rls_pa_select ON public.payment_allocations FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('pay_purchase') OR public.has_permission('manage_sales'));
$$);

-- 8. PURCHASE REQUESTS (IDOR PROTECTION; PERUBAHAN STATUS HANYA VIA RPC)
SELECT pg_temp.safe_exec('purchase_requests', $$
  CREATE POLICY rls_pr_select ON public.purchase_requests FOR SELECT TO authenticated
    USING (
      created_by_user_id = auth.uid()
      OR public.has_permission('approve_purchase')
      OR public.has_permission('pay_purchase')
      OR public.has_permission('view_finance')
      OR public.has_permission('manage_taxes')
    );
  CREATE POLICY rls_pr_insert ON public.purchase_requests FOR INSERT TO authenticated
    WITH CHECK (
      public.has_permission('create_purchase')
      AND (created_by_user_id IS NULL OR created_by_user_id = auth.uid())
      AND status IN ('Draft', 'Menunggu Persetujuan')
    );
  CREATE POLICY rls_pr_update ON public.purchase_requests FOR UPDATE TO authenticated
    USING (
      (created_by_user_id = auth.uid() AND status IN ('Draft', 'Menunggu Persetujuan'))
      OR public.has_permission('pay_purchase')
      OR public.has_permission('manage_coa')
    )
    WITH CHECK (
      (created_by_user_id = auth.uid() AND status IN ('Draft', 'Menunggu Persetujuan'))
      OR public.has_permission('pay_purchase')
      OR public.has_permission('manage_coa')
    );
  CREATE POLICY rls_pr_delete ON public.purchase_requests FOR DELETE TO authenticated
    USING ((created_by_user_id = auth.uid() AND status = 'Draft') OR public.is_admin());
$$);

-- 9. SALES INVOICES & BILLING SUMMARIES (PERUBAHAN STATUS HANYA VIA RPC)
SELECT pg_temp.safe_exec('sales_invoices', $$
  CREATE POLICY rls_si_select ON public.sales_invoices FOR SELECT TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('view_finance') OR public.has_permission('manage_taxes'));
  CREATE POLICY rls_si_insert ON public.sales_invoices FOR INSERT TO authenticated
    WITH CHECK (public.has_permission('manage_sales') AND status = 'Draft');
  CREATE POLICY rls_si_update ON public.sales_invoices FOR UPDATE TO authenticated
    USING (public.has_permission('manage_sales') AND status = 'Draft')
    WITH CHECK (public.has_permission('manage_sales'));
  CREATE POLICY rls_si_delete ON public.sales_invoices FOR DELETE TO authenticated
    USING (public.has_permission('manage_sales') AND status = 'Draft');
$$);

SELECT pg_temp.safe_exec('billing_summaries', $$
  CREATE POLICY rls_bs_select ON public.billing_summaries FOR SELECT TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('view_finance'));
  CREATE POLICY rls_bs_write ON public.billing_summaries FOR ALL TO authenticated
    USING (public.has_permission('manage_sales')) WITH CHECK (public.has_permission('manage_sales'));
$$);

-- 10. AKUNTANSI INTI & PENGELUARAN
SELECT pg_temp.safe_exec('coa', $$
  CREATE POLICY rls_coa_select ON public.coa FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('create_purchase') OR public.has_permission('manage_sales'));
  CREATE POLICY rls_coa_write ON public.coa FOR ALL TO authenticated
    USING (public.has_permission('manage_coa')) WITH CHECK (public.has_permission('manage_coa'));
$$);

SELECT pg_temp.safe_exec('coa_default_mappings', $$
  CREATE POLICY rls_coa_map_select ON public.coa_default_mappings FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('manage_taxes'));
  CREATE POLICY rls_coa_map_write ON public.coa_default_mappings FOR ALL TO authenticated
    USING (public.has_permission('manage_coa')) WITH CHECK (public.has_permission('manage_coa'));
$$);

SELECT pg_temp.safe_exec('journal_number_sequences', $$
  CREATE POLICY rls_jns_select ON public.journal_number_sequences FOR SELECT TO authenticated
    USING (public.has_permission('view_finance'));
  CREATE POLICY rls_jns_write ON public.journal_number_sequences FOR ALL TO authenticated
    USING (public.has_permission('manage_coa')) WITH CHECK (public.has_permission('manage_coa'));
$$);

SELECT pg_temp.safe_exec('accounting_periods', $$
  CREATE POLICY rls_periods_select ON public.accounting_periods FOR SELECT TO authenticated
    USING (public.has_permission('view_finance'));
  CREATE POLICY rls_periods_write ON public.accounting_periods FOR ALL TO authenticated
    USING (public.has_permission('manage_coa')) WITH CHECK (public.has_permission('manage_coa'));
$$);

SELECT pg_temp.safe_exec('payment_transactions', $$
  CREATE POLICY rls_pt_select ON public.payment_transactions FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('pay_purchase'));
  CREATE POLICY rls_pt_write ON public.payment_transactions FOR ALL TO authenticated
    USING (public.has_permission('pay_purchase')) WITH CHECK (public.has_permission('pay_purchase'));
$$);

SELECT pg_temp.safe_exec('vendor_deposit_ledger', $$
  CREATE POLICY rls_vdl_select ON public.vendor_deposit_ledger FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('pay_purchase'));
  CREATE POLICY rls_vdl_write ON public.vendor_deposit_ledger FOR ALL TO authenticated
    USING (public.has_permission('pay_purchase')) WITH CHECK (public.has_permission('pay_purchase'));
$$);

SELECT pg_temp.safe_exec('operational_expenses', $$
  CREATE POLICY rls_exp_select ON public.operational_expenses FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('pay_purchase'));
  CREATE POLICY rls_exp_write ON public.operational_expenses FOR ALL TO authenticated
    USING (public.has_permission('pay_purchase') OR public.has_permission('manage_coa'))
    WITH CHECK (public.has_permission('pay_purchase') OR public.has_permission('manage_coa'));
$$);

SELECT pg_temp.safe_exec('cash_bank_transactions', $$
  CREATE POLICY rls_cb_select ON public.cash_bank_transactions FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('pay_purchase'));
  CREATE POLICY rls_cb_write ON public.cash_bank_transactions FOR ALL TO authenticated
    USING (public.has_permission('pay_purchase') OR public.has_permission('manage_coa'))
    WITH CHECK (public.has_permission('pay_purchase') OR public.has_permission('manage_coa'));
$$);

-- 11. MASTER VENDOR, CUSTOMER (PII TERBATAS), PRODUK
SELECT pg_temp.safe_exec('vendors', $$
  CREATE POLICY rls_vendors_select ON public.vendors FOR SELECT TO authenticated
    USING (public.has_permission('manage_vendors') OR public.has_permission('create_purchase') OR public.has_permission('view_finance'));
  CREATE POLICY rls_vendors_write ON public.vendors FOR ALL TO authenticated
    USING (public.has_permission('manage_vendors')) WITH CHECK (public.has_permission('manage_vendors'));
$$);

SELECT pg_temp.safe_exec('customers', $$
  CREATE POLICY rls_customers_select ON public.customers FOR SELECT TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('manage_vendors') OR public.has_permission('view_pii'));
  CREATE POLICY rls_customers_write ON public.customers FOR ALL TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('manage_vendors'))
    WITH CHECK (public.has_permission('manage_sales') OR public.has_permission('manage_vendors'));
$$);

SELECT pg_temp.safe_exec('products', $$
  CREATE POLICY rls_products_select ON public.products FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
  CREATE POLICY rls_products_write ON public.products FOR ALL TO authenticated
    USING (public.has_permission('manage_vendors') OR public.has_permission('manage_coa'))
    WITH CHECK (public.has_permission('manage_vendors') OR public.has_permission('manage_coa'));
$$);

-- 12. PAJAK
SELECT pg_temp.safe_exec('tax_records', $$
  CREATE POLICY rls_tax_select ON public.tax_records FOR SELECT TO authenticated
    USING (public.has_permission('manage_taxes') OR public.has_permission('view_finance'));
  CREATE POLICY rls_tax_write ON public.tax_records FOR ALL TO authenticated
    USING (public.has_permission('manage_taxes')) WITH CHECK (public.has_permission('manage_taxes'));
$$);

-- 13. TOUR ERP (tour_bookings DIBATASI PER ROLE KARENA MEMUAT DATA KLIEN)
SELECT pg_temp.safe_exec('tours', $$
  CREATE POLICY rls_tours_select ON public.tours FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('manage_sales') OR public.has_permission('create_purchase'));
  CREATE POLICY rls_tours_write ON public.tours FOR ALL TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin())
    WITH CHECK (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin());
$$);

SELECT pg_temp.safe_exec('tour_itineraries', $$
  CREATE POLICY rls_ti_select ON public.tour_itineraries FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('manage_sales'));
  CREATE POLICY rls_ti_write ON public.tour_itineraries FOR ALL TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin())
    WITH CHECK (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin());
$$);

SELECT pg_temp.safe_exec('tour_budgets', $$
  CREATE POLICY rls_tb_select ON public.tour_budgets FOR SELECT TO authenticated
    USING (public.has_permission('view_finance') OR public.has_permission('manage_sales'));
  CREATE POLICY rls_tb_write ON public.tour_budgets FOR ALL TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin())
    WITH CHECK (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin());
$$);

SELECT pg_temp.safe_exec('tour_bookings', $$
  CREATE POLICY rls_tbk_select ON public.tour_bookings FOR SELECT TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('view_finance') OR public.has_permission('view_pii'));
  CREATE POLICY rls_tbk_write ON public.tour_bookings FOR ALL TO authenticated
    USING (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin())
    WITH CHECK (public.has_permission('manage_sales') OR public.has_permission('approve_purchase') OR public.is_admin());
$$);

-- 14. ASET TETAP
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'asset_categories', 'fixed_assets', 'asset_depreciation_schedules',
    'asset_depreciation_postings', 'asset_movements', 'asset_disposals'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl) THEN
      EXECUTE format('CREATE POLICY rls_%I_select ON public.%I FOR SELECT TO authenticated USING (public.has_permission(''view_finance'') OR public.has_permission(''manage_coa''))', tbl, tbl);
      EXECUTE format('CREATE POLICY rls_%I_write ON public.%I FOR ALL TO authenticated USING (public.has_permission(''manage_coa'')) WITH CHECK (public.has_permission(''manage_coa''))', tbl, tbl);
    END IF;
  END LOOP;
END $$;

-- 15. DOKUMEN (TERBATAS PER ROLE) & PENGATURAN APLIKASI
SELECT pg_temp.safe_exec('documents', $$
  CREATE POLICY rls_docs_select ON public.documents FOR SELECT TO authenticated
    USING (public.has_permission('manage_documents') OR public.has_permission('view_finance') OR public.has_permission('view_audit'));
  CREATE POLICY rls_docs_insert ON public.documents FOR INSERT TO authenticated
    WITH CHECK (public.has_permission('manage_documents') OR public.has_permission('manage_coa'));
  CREATE POLICY rls_docs_update ON public.documents FOR UPDATE TO authenticated
    USING (public.has_permission('manage_documents') OR public.has_permission('manage_coa') OR public.is_admin())
    WITH CHECK (public.has_permission('manage_documents') OR public.has_permission('manage_coa') OR public.is_admin());
  CREATE POLICY rls_docs_delete ON public.documents FOR DELETE TO authenticated
    USING (public.is_admin());
$$);

SELECT pg_temp.safe_exec('app_settings', $$
  CREATE POLICY rls_settings_select ON public.app_settings FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
  CREATE POLICY rls_settings_write ON public.app_settings FOR ALL TO authenticated
    USING (public.is_admin()) WITH CHECK (public.is_admin());
$$);

-- 16. STORAGE BUCKET PRIVAT UNTUK DOKUMEN & LAMPIRAN
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES ('erp-documents', 'erp-documents', false)
    ON CONFLICT (id) DO UPDATE SET public = false;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    EXECUTE 'DROP POLICY IF EXISTS rls_storage_erp_docs_select ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS rls_storage_erp_docs_insert ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS rls_storage_erp_docs_delete ON storage.objects';

    EXECUTE $p$
      CREATE POLICY rls_storage_erp_docs_select ON storage.objects FOR SELECT TO authenticated
        USING (bucket_id = 'erp-documents' AND (public.has_permission('manage_documents') OR public.has_permission('view_finance') OR public.has_permission('view_audit')));
    $p$;
    EXECUTE $p$
      CREATE POLICY rls_storage_erp_docs_insert ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'erp-documents' AND (public.has_permission('manage_documents') OR public.has_permission('manage_coa')));
    $p$;
    EXECUTE $p$
      CREATE POLICY rls_storage_erp_docs_delete ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id = 'erp-documents' AND public.is_admin());
    $p$;
  END IF;
END $$;

-- 17. TRIGGER INTEGRITAS: KUNCI PERIODE, PROTEKSI POSTED, & STATUS HANYA VIA RPC
CREATE OR REPLACE FUNCTION public.assert_period_open(p_date DATE)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period TEXT := to_char(p_date, 'YYYY-MM');
  v_status TEXT;
BEGIN
  SELECT status INTO v_status FROM public.accounting_periods WHERE period_code = v_period;
  IF v_status IS NOT NULL AND v_status IN ('Closed', 'Locked') THEN
    RAISE EXCEPTION 'Periode akuntansi % sudah berstatus %. Perubahan ditolak.', v_period, v_status;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_guard_journal_and_period()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctx TEXT := COALESCE(current_setting('app.rpc_context', true), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.assert_period_open(OLD.entry_date);
    IF OLD.status = 'Posted' THEN
      RAISE EXCEPTION 'Jurnal berstatus Posted tidak boleh dihapus. Gunakan Jurnal Pembalik.';
    END IF;
    RETURN OLD;
  END IF;

  PERFORM public.assert_period_open(NEW.entry_date);
  IF TG_OP = 'UPDATE' THEN
    PERFORM public.assert_period_open(OLD.entry_date);
    IF OLD.status = 'Posted' AND v_ctx <> 'erp_rpc' THEN
      RAISE EXCEPTION 'Jurnal Posted hanya boleh diubah melalui RPC resmi.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_je_guard ON public.journal_entries;
CREATE TRIGGER trg_je_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_journal_and_period();

CREATE OR REPLACE FUNCTION public.trg_guard_status_via_rpc()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctx TEXT := COALESCE(current_setting('app.rpc_context', true), '');
BEGIN
  IF TG_TABLE_NAME = 'purchase_requests' THEN
    PERFORM public.assert_period_open(COALESCE(NEW.request_date, CURRENT_DATE));
    IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND v_ctx <> 'erp_rpc' THEN
      RAISE EXCEPTION 'Perubahan status purchase_requests wajib melalui RPC resmi.';
    END IF;
  ELSIF TG_TABLE_NAME = 'sales_invoices' THEN
    PERFORM public.assert_period_open(COALESCE(NEW.invoice_date, CURRENT_DATE));
    IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND v_ctx <> 'erp_rpc' THEN
      RAISE EXCEPTION 'Perubahan status sales_invoices wajib melalui RPC resmi.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pr_status_rpc ON public.purchase_requests;
CREATE TRIGGER trg_pr_status_rpc
  BEFORE INSERT OR UPDATE ON public.purchase_requests
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_status_via_rpc();

DROP TRIGGER IF EXISTS trg_si_status_rpc ON public.sales_invoices;
CREATE TRIGGER trg_si_status_rpc
  BEFORE INSERT OR UPDATE ON public.sales_invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_status_via_rpc();
