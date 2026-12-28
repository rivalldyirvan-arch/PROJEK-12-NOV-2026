-- ==============================================================================
-- TAHAP 4 (SEC-07): HARDENING RPC SECURITY DEFINER
-- - SET search_path = public
-- - Wajib auth.uid() & cek has_permission()
-- - Identitas aktor diambil dari JWT/app_users (BUKAN parameter p_user_name)
-- - REVOKE EXECUTE FROM PUBLIC, anon; GRANT TO authenticated
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.get_actor_display_name()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT full_name FROM public.app_users WHERE auth_user_id = auth.uid() LIMIT 1),
    auth.jwt() ->> 'email',
    auth.uid()::text
  );
$$;

REVOKE ALL ON FUNCTION public.get_actor_display_name() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_actor_display_name() TO authenticated;

-- 1. POST JOURNAL ENTRY ATOMIC (HARDENED)
CREATE OR REPLACE FUNCTION public.post_journal_entry_atomic(
    p_entry JSONB,
    p_lines JSONB,
    p_user_name TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_id TEXT;
    v_entry_date DATE;
    v_period_code VARCHAR(10);
    v_period_status VARCHAR(20);
    v_total_debit NUMERIC(18, 2) := 0;
    v_total_credit NUMERIC(18, 2) := 0;
    v_line JSONB;
    v_idx INT := 0;
    v_coa_exists INT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;

    IF NOT (public.has_permission('manage_coa') OR public.has_permission('pay_purchase') OR public.has_permission('manage_sales')) THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak diizinkan memposting jurnal.';
    END IF;

    -- Abaikan p_user_name dari klien; selalu ambil dari JWT / app_users
    v_actor := public.get_actor_display_name();
    PERFORM set_config('app.rpc_context', 'erp_rpc', true);

    v_id := COALESCE(p_entry->>'id', 'je-' || extract(epoch from now())::bigint::text);
    v_entry_date := (p_entry->>'entry_date')::DATE;
    v_period_code := COALESCE(NULLIF(p_entry->>'period_code', ''), to_char(v_entry_date, 'YYYY-MM'));

    SELECT status INTO v_period_status
    FROM public.accounting_periods
    WHERE period_code = v_period_code;

    IF v_period_status IS NOT NULL AND v_period_status IN ('Closed', 'Locked') THEN
        RAISE EXCEPTION 'Periode akuntansi % sudah berstatus %. Posting ditolak.', v_period_code, v_period_status;
    END IF;

    IF jsonb_array_length(p_lines) < 2 THEN
        RAISE EXCEPTION 'Jurnal wajib memiliki minimal 2 baris (Debit dan Kredit).';
    END IF;

    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
    LOOP
        SELECT COUNT(*) INTO v_coa_exists
        FROM public.coa
        WHERE code = v_line->>'accountCode' AND is_active = TRUE;

        IF v_coa_exists = 0 THEN
            RAISE EXCEPTION 'Akun COA "%" tidak ditemukan atau tidak aktif.', v_line->>'accountCode';
        END IF;

        v_total_debit := v_total_debit + COALESCE((v_line->>'debit')::NUMERIC, 0);
        v_total_credit := v_total_credit + COALESCE((v_line->>'credit')::NUMERIC, 0);
    END LOOP;

    IF v_total_debit <= 0 OR v_total_debit <> v_total_credit THEN
        RAISE EXCEPTION 'Jurnal tidak seimbang! Total Debit (%) != Total Kredit (%).', v_total_debit, v_total_credit;
    END IF;

    INSERT INTO public.journal_entries (
        id, entry_number, entry_date, period_code, journal_type, source_module,
        reference_id, reference_no, description, vendor_or_customer, department,
        tax_info, document_url, total_debit, total_credit, status,
        created_by, approved_by, posted_by, posted_at, reversed_from_id, lines
    ) VALUES (
        v_id,
        p_entry->>'entry_number',
        v_entry_date,
        v_period_code,
        COALESCE(p_entry->>'journal_type', 'Jurnal Umum'),
        COALESCE(p_entry->>'source_module', 'Manual'),
        p_entry->>'reference_id',
        p_entry->>'reference_no',
        p_entry->>'description',
        p_entry->>'vendor_or_customer',
        p_entry->>'department',
        COALESCE(p_entry->'tax_info', '{}'::jsonb),
        p_entry->>'document_url',
        v_total_debit,
        v_total_credit,
        'Posted',
        v_actor,
        v_actor,
        v_actor,
        NOW(),
        p_entry->>'reversed_from_id',
        p_lines
    )
    ON CONFLICT (id) DO UPDATE SET
        entry_date = EXCLUDED.entry_date,
        period_code = EXCLUDED.period_code,
        journal_type = EXCLUDED.journal_type,
        description = EXCLUDED.description,
        total_debit = EXCLUDED.total_debit,
        total_credit = EXCLUDED.total_credit,
        status = 'Posted',
        posted_by = v_actor,
        posted_at = NOW(),
        lines = EXCLUDED.lines,
        updated_at = NOW();

    DELETE FROM public.journal_lines WHERE journal_entry_id = v_id;

    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
    LOOP
        v_idx := v_idx + 1;
        INSERT INTO public.journal_lines (
            id, journal_entry_id, line_number, account_code, account_name,
            description, debit, credit
        ) VALUES (
            v_id || '-L' || v_idx,
            v_id,
            v_idx,
            v_line->>'accountCode',
            v_line->>'accountName',
            COALESCE(v_line->>'description', p_entry->>'description'),
            COALESCE((v_line->>'debit')::NUMERIC, 0),
            COALESCE((v_line->>'credit')::NUMERIC, 0)
        );
    END LOOP;

    INSERT INTO public.audit_logs (
        id, user_id, user_name, action, entity_type, entity_id, reference_no, after_data, reason
    ) VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*1000)::int,
        auth.uid()::text,
        v_actor,
        'POST_JOURNAL',
        'journal_entries',
        v_id,
        p_entry->>'entry_number',
        jsonb_build_object('total_debit', v_total_debit, 'total_credit', v_total_credit, 'period_code', v_period_code),
        'Posting jurnal atomik terverifikasi JWT'
    );

    RETURN jsonb_build_object('success', true, 'id', v_id, 'posted_by', v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.post_journal_entry_atomic(JSONB, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_journal_entry_atomic(JSONB, JSONB, TEXT) TO authenticated;

-- 2. CREATE PAYMENT ATOMIC (HARDENED)
CREATE OR REPLACE FUNCTION public.create_payment_atomic(
    p_payment JSONB,
    p_allocations JSONB,
    p_journal_entry JSONB,
    p_journal_lines JSONB,
    p_user_name TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_payment_id TEXT;
    v_payment_no VARCHAR(100);
    v_payment_date DATE;
    v_period_code VARCHAR(10);
    v_period_status VARCHAR(20);
    v_total_alloc NUMERIC(18, 2) := 0;
    v_alloc JSONB;
    v_inv_type TEXT;
    v_inv_id TEXT;
    v_alloc_amt NUMERIC(18, 2);
    v_inv_total NUMERIC(18, 2);
    v_already_paid NUMERIC(18, 2);
    v_journal_res JSONB;
    v_journal_id TEXT;
    v_journal_no TEXT;
    v_idx INT := 0;
    v_new_paid NUMERIC(18, 2);
    v_new_rem NUMERIC(18, 2);
    v_new_status VARCHAR(50);
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;

    IF NOT (public.has_permission('pay_purchase') OR public.has_permission('manage_sales')) THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak diizinkan mencatat pembayaran.';
    END IF;

    v_actor := public.get_actor_display_name();
    PERFORM set_config('app.rpc_context', 'erp_rpc', true);

    v_payment_id := COALESCE(p_payment->>'id', 'pay-' || extract(epoch from now())::bigint::text);
    v_payment_no := TRIM(COALESCE(p_payment->>'payment_number', ''));
    v_payment_date := (p_payment->>'payment_date')::DATE;
    v_period_code := to_char(v_payment_date, 'YYYY-MM');

    IF v_payment_no = '' THEN
        RAISE EXCEPTION 'Nomor pembayaran wajib diisi.';
    END IF;

    IF EXISTS (SELECT 1 FROM public.payments WHERE LOWER(payment_number) = LOWER(v_payment_no)) THEN
        RAISE EXCEPTION 'Nomor pembayaran "%" sudah digunakan. Gunakan nomor lain.', v_payment_no;
    END IF;

    SELECT status INTO v_period_status FROM public.accounting_periods WHERE period_code = v_period_code;
    IF v_period_status IS NOT NULL AND v_period_status IN ('Closed', 'Locked') THEN
        RAISE EXCEPTION 'Periode akuntansi % sudah berstatus %. Pembayaran ditolak.', v_period_code, v_period_status;
    END IF;

    IF jsonb_array_length(p_allocations) = 0 THEN
        RAISE EXCEPTION 'Minimal satu invoice wajib dipilih.';
    END IF;

    FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
    LOOP
        v_inv_type := v_alloc->>'invoice_type';
        v_inv_id := v_alloc->>'invoice_id';
        v_alloc_amt := COALESCE((v_alloc->>'amount')::NUMERIC, 0);

        IF v_alloc_amt <= 0 THEN
            RAISE EXCEPTION 'Jumlah alokasi untuk invoice % harus lebih dari 0.', v_alloc->>'invoice_number';
        END IF;

        v_total_alloc := v_total_alloc + v_alloc_amt;

        IF v_inv_type = 'sales' THEN
            SELECT total_amount INTO v_inv_total FROM public.sales_invoices WHERE id = v_inv_id;
        ELSE
            SELECT total_payable INTO v_inv_total FROM public.purchase_requests WHERE id = v_inv_id;
        END IF;

        IF v_inv_total IS NULL THEN
            RAISE EXCEPTION 'Invoice % tidak ditemukan.', v_alloc->>'invoice_number';
        END IF;

        SELECT COALESCE(SUM(pa.amount), 0) INTO v_already_paid
        FROM public.payment_allocations pa
        JOIN public.payments p ON p.id = pa.payment_id
        WHERE pa.invoice_type = v_inv_type AND pa.invoice_id = v_inv_id AND p.status = 'Posted';

        IF (v_already_paid + v_alloc_amt) > (v_inv_total + 0.01) THEN
            RAISE EXCEPTION 'Alokasi % melebihi sisa tagihan invoice %.', v_alloc_amt, v_alloc->>'invoice_number';
        END IF;
    END LOOP;

    v_journal_res := public.post_journal_entry_atomic(p_journal_entry, p_journal_lines, v_actor);
    v_journal_id := v_journal_res->>'id';
    v_journal_no := p_journal_entry->>'entry_number';

    INSERT INTO public.payments (
        id, payment_number, payment_type, payment_date, cash_account_code, cash_account_name,
        payment_method, partner_id, partner_name, total_amount, notes, status,
        journal_entry_id, journal_entry_number, created_by
    ) VALUES (
        v_payment_id, v_payment_no, p_payment->>'payment_type', v_payment_date,
        p_payment->>'cash_account_code', p_payment->>'cash_account_name',
        COALESCE(p_payment->>'payment_method', 'bank'),
        p_payment->>'partner_id', p_payment->>'partner_name',
        v_total_alloc, p_payment->>'notes', 'Posted',
        v_journal_id, v_journal_no, v_actor
    );

    FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
    LOOP
        v_idx := v_idx + 1;
        v_inv_type := v_alloc->>'invoice_type';
        v_inv_id := v_alloc->>'invoice_id';
        v_alloc_amt := (v_alloc->>'amount')::NUMERIC;

        INSERT INTO public.payment_allocations (id, payment_id, invoice_type, invoice_id, invoice_number, amount)
        VALUES (v_payment_id || '-A' || v_idx, v_payment_id, v_inv_type, v_inv_id, v_alloc->>'invoice_number', v_alloc_amt);

        SELECT COALESCE(SUM(pa.amount), 0) INTO v_new_paid
        FROM public.payment_allocations pa
        JOIN public.payments p ON p.id = pa.payment_id
        WHERE pa.invoice_type = v_inv_type AND pa.invoice_id = v_inv_id AND p.status = 'Posted';

        IF v_inv_type = 'sales' THEN
            SELECT total_amount INTO v_inv_total FROM public.sales_invoices WHERE id = v_inv_id;
            v_new_rem := GREATEST(0, v_inv_total - v_new_paid);
            v_new_status := CASE WHEN v_new_rem <= 0.01 THEN 'Lunas' WHEN v_new_paid > 0 THEN 'Sebagian Dibayar' ELSE 'Posted' END;
            UPDATE public.sales_invoices SET paid_amount = v_new_paid, remaining_amount = v_new_rem, status = v_new_status, updated_at = NOW() WHERE id = v_inv_id;
        ELSE
            SELECT total_payable INTO v_inv_total FROM public.purchase_requests WHERE id = v_inv_id;
            v_new_rem := GREATEST(0, v_inv_total - v_new_paid);
            v_new_status := CASE WHEN v_new_rem <= 0.01 THEN 'Lunas' WHEN v_new_paid > 0 THEN 'Sebagian Dibayar' ELSE 'Disetujui - Belum Dibayar' END;
            UPDATE public.purchase_requests SET paid_amount = v_new_paid, remaining_payable = v_new_rem, status = v_new_status WHERE id = v_inv_id;
        END IF;
    END LOOP;

    INSERT INTO public.audit_logs (id, user_id, user_name, action, entity_type, entity_id, reference_no, after_data, reason)
    VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*1000)::int,
        auth.uid()::text, v_actor, 'CREATE_PAYMENT', 'payments', v_payment_id, v_payment_no,
        jsonb_build_object('total_amount', v_total_alloc, 'journal_no', v_journal_no),
        'Pembayaran dua langkah & alokasi invoice (JWT verified)'
    );

    RETURN jsonb_build_object('success', true, 'id', v_payment_id, 'payment_number', v_payment_no, 'journal_id', v_journal_id, 'created_by', v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.create_payment_atomic(JSONB, JSONB, JSONB, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_payment_atomic(JSONB, JSONB, JSONB, JSONB, TEXT) TO authenticated;

-- 3. APPROVE PURCHASE REQUEST (STRICT SEGREGATION OF DUTIES DI SERVER)
CREATE OR REPLACE FUNCTION public.approve_purchase_request(
    p_pr_id TEXT,
    p_action TEXT DEFAULT 'approve' -- 'approve' | 'reject'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_pr RECORD;
    v_new_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;

    IF NOT public.has_permission('approve_purchase') THEN
        RAISE EXCEPTION 'Forbidden: Anda tidak memiliki izin approve_purchase.';
    END IF;

    SELECT * INTO v_pr FROM public.purchase_requests WHERE id = p_pr_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pengajuan pembelian % tidak ditemukan.', p_pr_id;
    END IF;

    IF p_action = 'approve' AND v_pr.created_by_user_id IS NOT NULL AND v_pr.created_by_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Pemisahan tugas: pembuat pengajuan pembelian tidak boleh menyetujui pengajuannya sendiri.';
    END IF;

    v_actor := public.get_actor_display_name();
    PERFORM set_config('app.rpc_context', 'erp_rpc', true);
    v_new_status := CASE WHEN p_action = 'reject' THEN 'Ditolak' ELSE 'Disetujui - Belum Dibayar' END;

    UPDATE public.purchase_requests
    SET status = v_new_status,
        approved_by = v_actor,
        approval_date = NOW()
    WHERE id = p_pr_id;

    INSERT INTO public.audit_logs (id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason)
    VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*1000)::int,
        auth.uid()::text, v_actor,
        CASE WHEN p_action = 'reject' THEN 'REJECT_PURCHASE' ELSE 'APPROVE_PURCHASE' END,
        'purchase_requests', p_pr_id, v_pr.request_number,
        jsonb_build_object('status', v_pr.status),
        jsonb_build_object('status', v_new_status),
        'Persetujuan pembelian via RPC terverifikasi JWT & SoD'
    );

    RETURN jsonb_build_object('success', true, 'id', p_pr_id, 'status', v_new_status, 'approved_by', v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.approve_purchase_request(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_purchase_request(TEXT, TEXT) TO authenticated;

-- 4. RPC AUDIT LOG APPEND-ONLY (AKTOR DARI auth.uid() / JWT)
CREATE OR REPLACE FUNCTION public.log_audit_event(
    p_action TEXT,
    p_entity_type TEXT,
    p_entity_id TEXT,
    p_reference_no TEXT DEFAULT NULL,
    p_before_data JSONB DEFAULT NULL,
    p_after_data JSONB DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_id TEXT := 'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*10000)::int;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;
    v_actor := public.get_actor_display_name();
    INSERT INTO public.audit_logs (
        id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason
    ) VALUES (
        v_id, auth.uid()::text, v_actor, p_action, p_entity_type, p_entity_id, p_reference_no, p_before_data, p_after_data, p_reason
    );
    RETURN jsonb_build_object('success', true, 'id', v_id, 'user_name', v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.log_audit_event(TEXT, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_audit_event(TEXT, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT) TO authenticated;

-- 5. RPC UBAH STATUS SALES INVOICE (SET app.rpc_context + KUNCI PERIODE + AUDIT)
CREATE OR REPLACE FUNCTION public.change_sales_invoice_status(
    p_invoice_id TEXT,
    p_new_status TEXT,
    p_reason TEXT DEFAULT ''
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_inv RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;
    IF NOT public.has_permission('manage_sales') THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak memiliki izin manage_sales.';
    END IF;
    IF p_new_status NOT IN ('Posted', 'Issued', 'Belum Dibayar', 'Void/Cancelled', 'Dibatalkan') THEN
        RAISE EXCEPTION 'Status penjualan tidak valid: %', p_new_status;
    END IF;

    SELECT * INTO v_inv FROM public.sales_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sales invoice % tidak ditemukan.', p_invoice_id;
    END IF;

    PERFORM public.assert_period_open(v_inv.invoice_date);
    PERFORM set_config('app.rpc_context', 'erp_rpc', true);
    v_actor := public.get_actor_display_name();

    UPDATE public.sales_invoices
    SET status = p_new_status, updated_at = NOW()
    WHERE id = p_invoice_id;

    INSERT INTO public.audit_logs (
        id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason
    ) VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*10000)::int,
        auth.uid()::text, v_actor, 'CHANGE_SALES_STATUS', 'sales_invoices', p_invoice_id, v_inv.invoice_number,
        jsonb_build_object('status', v_inv.status), jsonb_build_object('status', p_new_status), p_reason
    );

    RETURN jsonb_build_object('success', true, 'id', p_invoice_id, 'status', p_new_status, 'updated_by', v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.change_sales_invoice_status(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_sales_invoice_status(TEXT, TEXT, TEXT) TO authenticated;

-- 6. RPC VOID PEMBAYARAN ATOMIK (1 TRANSAKSI: REVERSAL + STATUS VOID + INVOICE + AUDIT)
CREATE OR REPLACE FUNCTION public.void_payment_atomic(
    p_payment_id TEXT,
    p_reason TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_pay RECORD;
    v_rev_id TEXT;
    v_rev_no TEXT;
    v_rev_lines JSONB;
    v_alloc RECORD;
    v_new_paid NUMERIC(18, 2);
    v_inv_total NUMERIC(18, 2);
    v_new_rem NUMERIC(18, 2);
    v_new_status TEXT;
    v_orig_je RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;
    IF NOT (public.has_permission('pay_purchase') OR public.has_permission('manage_sales')) THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak diizinkan membatalkan pembayaran.';
    END IF;
    IF TRIM(COALESCE(p_reason, '')) = '' THEN
        RAISE EXCEPTION 'Alasan pembatalan pembayaran wajib diisi.';
    END IF;

    SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pembayaran % tidak ditemukan.', p_payment_id;
    END IF;
    IF v_pay.status = 'Void' THEN
        RAISE EXCEPTION 'Pembayaran % sudah berstatus Void.', v_pay.payment_number;
    END IF;

    PERFORM public.assert_period_open(v_pay.payment_date);
    PERFORM set_config('app.rpc_context', 'erp_rpc', true);
    v_actor := public.get_actor_display_name();

    -- Buat Jurnal Pembalik otomatis bila pembayaran memiliki jurnal asal
    IF v_pay.journal_entry_id IS NOT NULL THEN
        SELECT * INTO v_orig_je FROM public.journal_entries WHERE id = v_pay.journal_entry_id;
        IF FOUND AND v_orig_je.status = 'Posted' THEN
            v_rev_id := 'je-rev-' || v_pay.id;
            v_rev_no := 'REV-' || v_orig_je.entry_number;

            SELECT jsonb_agg(
                jsonb_build_object(
                    'accountCode', elem->>'accountCode',
                    'accountName', elem->>'accountName',
                    'description', 'Pembalik: ' || COALESCE(elem->>'description', ''),
                    'debit', COALESCE((elem->>'credit')::NUMERIC, 0),
                    'credit', COALESCE((elem->>'debit')::NUMERIC, 0)
                )
            ) INTO v_rev_lines
            FROM jsonb_array_elements(COALESCE(v_orig_je.lines, '[]'::jsonb)) AS elem;

            PERFORM public.post_journal_entry_atomic(
                jsonb_build_object(
                    'id', v_rev_id,
                    'entry_number', v_rev_no,
                    'entry_date', CURRENT_DATE,
                    'journal_type', 'Jurnal Pembalik',
                    'source_module', 'Pembatalan Pembayaran',
                    'reference_id', v_pay.id,
                    'reference_no', v_rev_no,
                    'description', 'Jurnal Pembalik Void ' || v_pay.payment_number || ': ' || p_reason,
                    'reversed_from_id', v_orig_je.id
                ),
                v_rev_lines,
                v_actor
            );
            UPDATE public.journal_entries SET status = 'Reversed', updated_at = NOW() WHERE id = v_orig_je.id;
        END IF;
    END IF;

    UPDATE public.payments
    SET status = 'Void',
        voided_at = NOW(),
        voided_by = v_actor,
        void_reason = p_reason,
        reversal_journal_id = v_rev_id,
        reversal_journal_number = v_rev_no
    WHERE id = v_pay.id;

    -- Recalculate seluruh invoice terdampak
    FOR v_alloc IN SELECT * FROM public.payment_allocations WHERE payment_id = v_pay.id
    LOOP
        SELECT COALESCE(SUM(pa.amount), 0) INTO v_new_paid
        FROM public.payment_allocations pa
        JOIN public.payments p ON p.id = pa.payment_id
        WHERE pa.invoice_type = v_alloc.invoice_type
          AND pa.invoice_id = v_alloc.invoice_id
          AND p.status = 'Posted';

        IF v_alloc.invoice_type = 'sales' THEN
            SELECT total_amount INTO v_inv_total FROM public.sales_invoices WHERE id = v_alloc.invoice_id;
            v_new_rem := GREATEST(0, COALESCE(v_inv_total, 0) - v_new_paid);
            v_new_status := CASE WHEN v_new_paid <= 0 THEN 'Belum Dibayar' WHEN v_new_rem <= 0.01 THEN 'Lunas' ELSE 'Dibayar Sebagian' END;
            UPDATE public.sales_invoices SET paid_amount = v_new_paid, remaining_amount = v_new_rem, status = v_new_status, updated_at = NOW() WHERE id = v_alloc.invoice_id;
        ELSE
            SELECT total_payable INTO v_inv_total FROM public.purchase_requests WHERE id = v_alloc.invoice_id;
            v_new_rem := GREATEST(0, COALESCE(v_inv_total, 0) - v_new_paid);
            v_new_status := CASE WHEN v_new_paid <= 0 THEN 'Disetujui - Belum Dibayar' WHEN v_new_rem <= 0.01 THEN 'Lunas' ELSE 'Dibayar Sebagian' END;
            UPDATE public.purchase_requests SET paid_amount = v_new_paid, remaining_payable = v_new_rem, status = v_new_status WHERE id = v_alloc.invoice_id;
        END IF;
    END LOOP;

    INSERT INTO public.audit_logs (id, user_id, user_name, action, entity_type, entity_id, reference_no, after_data, reason)
    VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*10000)::int,
        auth.uid()::text, v_actor, 'VOID_PAYMENT', 'payments', v_pay.id, v_pay.payment_number,
        jsonb_build_object('status', 'Void', 'reversal_journal_number', v_rev_no), p_reason
    );

    RETURN jsonb_build_object('success', true, 'id', v_pay.id, 'status', 'Void', 'reversal_journal_number', v_rev_no, 'voided_by', v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.void_payment_atomic(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_payment_atomic(TEXT, TEXT) TO authenticated;

-- 7. RPC POSTING PAYROLL ATOMIK (1 TRANSAKSI: JURNAL + PR-PAYROLL + PAYROLL + PINJAMAN + AUDIT)
CREATE OR REPLACE FUNCTION public.post_payroll_run_atomic(
    p_run JSONB,
    p_items JSONB,
    p_journal_entry JSONB,
    p_journal_lines JSONB,
    p_pr JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_run_id TEXT := COALESCE(p_run->>'id', 'prl-' || extract(epoch from now())::bigint::text);
    v_payroll_date DATE := (p_run->>'payroll_date')::DATE;
    v_period_month INT := (p_run->>'period_month')::INT;
    v_period_year INT := (p_run->>'period_year')::INT;
    v_je_res JSONB;
    v_it JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;
    IF NOT public.has_permission('manage_payroll') THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak memiliki izin manage_payroll.';
    END IF;

    PERFORM public.assert_period_open(v_payroll_date);
    IF EXISTS (
        SELECT 1 FROM public.payroll_runs
        WHERE status = 'Posted' AND period_month = v_period_month AND period_year = v_period_year
    ) THEN
        RAISE EXCEPTION 'Penggajian periode %/% sudah diposting.', v_period_month, v_period_year;
    END IF;

    PERFORM set_config('app.rpc_context', 'erp_rpc', true);
    v_actor := public.get_actor_display_name();

    v_je_res := public.post_journal_entry_atomic(p_journal_entry, p_journal_lines, v_actor);

    INSERT INTO public.payroll_runs (
        id, payroll_number, period_month, period_year, payroll_date, status,
        total_gross, total_bpjs_company, total_bpjs_employee, total_pph21,
        total_loan_deduction, total_other_additions, total_other_deductions, total_net_pay,
        journal_entry_id, journal_entry_number, purchase_request_id, purchase_request_number,
        notes, created_by, posted_by, posted_at
    ) VALUES (
        v_run_id, p_run->>'payroll_number', v_period_month, v_period_year, v_payroll_date, 'Posted',
        COALESCE((p_run->>'total_gross')::NUMERIC, 0),
        COALESCE((p_run->>'total_bpjs_company')::NUMERIC, 0),
        COALESCE((p_run->>'total_bpjs_employee')::NUMERIC, 0),
        COALESCE((p_run->>'total_pph21')::NUMERIC, 0),
        COALESCE((p_run->>'total_loan_deduction')::NUMERIC, 0),
        COALESCE((p_run->>'total_other_additions')::NUMERIC, 0),
        COALESCE((p_run->>'total_other_deductions')::NUMERIC, 0),
        COALESCE((p_run->>'total_net_pay')::NUMERIC, 0),
        v_je_res->>'id', p_journal_entry->>'entry_number',
        p_pr->>'id', p_pr->>'request_number',
        p_run->>'notes', v_actor, v_actor, NOW()
    );

    FOR v_it IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        INSERT INTO public.payroll_items (
            id, payroll_run_id, employee_id, employee_code, employee_name, department, position,
            ptkp_status, tax_method, base_salary, allowances, overtime_bonus, other_additions,
            tax_allowance, bpjs_kes_company, bpjs_kes_emp, bpjs_jht_company, bpjs_jht_emp,
            bpjs_jp_company, bpjs_jp_emp, bpjs_jkk, bpjs_jkm, gross_income, pph21_amount,
            pph21_category, loan_deduction, other_deductions, net_pay, notes
        ) VALUES (
            COALESCE(v_it->>'id', v_run_id || '-' || (v_it->>'employee_id')),
            v_run_id, v_it->>'employee_id', v_it->>'employee_code', v_it->>'employee_name',
            v_it->>'department', v_it->>'position', v_it->>'ptkp_status', v_it->>'tax_method',
            COALESCE((v_it->>'base_salary')::NUMERIC, 0), COALESCE((v_it->>'allowances')::NUMERIC, 0),
            COALESCE((v_it->>'overtime_bonus')::NUMERIC, 0), COALESCE((v_it->>'other_additions')::NUMERIC, 0),
            COALESCE((v_it->>'tax_allowance')::NUMERIC, 0),
            COALESCE((v_it->>'bpjs_kes_company')::NUMERIC, 0), COALESCE((v_it->>'bpjs_kes_emp')::NUMERIC, 0),
            COALESCE((v_it->>'bpjs_jht_company')::NUMERIC, 0), COALESCE((v_it->>'bpjs_jht_emp')::NUMERIC, 0),
            COALESCE((v_it->>'bpjs_jp_company')::NUMERIC, 0), COALESCE((v_it->>'bpjs_jp_emp')::NUMERIC, 0),
            COALESCE((v_it->>'bpjs_jkk')::NUMERIC, 0), COALESCE((v_it->>'bpjs_jkm')::NUMERIC, 0),
            COALESCE((v_it->>'gross_income')::NUMERIC, 0), COALESCE((v_it->>'pph21_amount')::NUMERIC, 0),
            v_it->>'pph21_category', COALESCE((v_it->>'loan_deduction')::NUMERIC, 0),
            COALESCE((v_it->>'other_deductions')::NUMERIC, 0), COALESCE((v_it->>'net_pay')::NUMERIC, 0),
            v_it->>'notes'
        );
    END LOOP;

    IF p_pr IS NOT NULL AND p_pr->>'id' IS NOT NULL THEN
        INSERT INTO public.purchase_requests (
            id, request_number, request_date, requester_name, department, vendor_name, title,
            subtotal, dpp, total_payable, grand_total, status, approval_date, approved_by,
            coa_debit_account, coa_credit_account, created_by_user_id
        ) VALUES (
            p_pr->>'id', p_pr->>'request_number', v_payroll_date, v_actor,
            'HR & Finance', p_pr->>'vendor_name', p_pr->>'title',
            COALESCE((p_pr->>'total_payable')::NUMERIC, 0),
            COALESCE((p_pr->>'total_payable')::NUMERIC, 0),
            COALESCE((p_pr->>'total_payable')::NUMERIC, 0),
            COALESCE((p_pr->>'total_payable')::NUMERIC, 0),
            'Disetujui - Belum Dibayar', NOW(), v_actor,
            p_pr->>'coa_debit_account', p_pr->>'coa_credit_account', auth.uid()
        );
    END IF;

    INSERT INTO public.audit_logs (id, user_id, user_name, action, entity_type, entity_id, reference_no, after_data, reason)
    VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*10000)::int,
        auth.uid()::text, v_actor, 'POST_PAYROLL', 'payroll_runs', v_run_id, p_run->>'payroll_number',
        jsonb_build_object('total_net_pay', p_run->>'total_net_pay', 'journal_id', v_je_res->>'id'),
        'Posting payroll atomik'
    );

    RETURN jsonb_build_object('success', true, 'id', v_run_id, 'journal_id', v_je_res->>'id', 'posted_by', v_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.post_payroll_run_atomic(JSONB, JSONB, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_payroll_run_atomic(JSONB, JSONB, JSONB, JSONB, JSONB) TO authenticated;

-- 8. RPC TUTUP PERIODE AKUNTANSI ATOMIK (1 TRANSAKSI: JURNAL PENUTUP + LOCK + AUDIT)
CREATE OR REPLACE FUNCTION public.close_accounting_period_atomic(
    p_period_code TEXT,
    p_target_status TEXT DEFAULT 'Closed',
    p_closing_entry JSONB DEFAULT NULL,
    p_closing_lines JSONB DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT;
    v_per RECORD;
    v_je_res JSONB := NULL;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;
    IF NOT public.has_permission('manage_coa') THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak memiliki izin manage_coa untuk menutup periode.';
    END IF;
    IF p_target_status NOT IN ('Closed', 'Locked') THEN
        RAISE EXCEPTION 'Status penutupan periode tidak valid: %', p_target_status;
    END IF;

    SELECT * INTO v_per FROM public.accounting_periods WHERE period_code = p_period_code FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Periode akuntansi % tidak ditemukan.', p_period_code;
    END IF;

    PERFORM set_config('app.rpc_context', 'erp_rpc', true);
    v_actor := public.get_actor_display_name();

    IF p_closing_entry IS NOT NULL AND p_closing_lines IS NOT NULL THEN
        v_je_res := public.post_journal_entry_atomic(p_closing_entry, p_closing_lines, v_actor);
    END IF;

    UPDATE public.accounting_periods
    SET status = p_target_status,
        closed_at = CASE WHEN p_target_status = 'Closed' THEN NOW() ELSE closed_at END,
        closed_by = CASE WHEN p_target_status = 'Closed' THEN v_actor ELSE closed_by END,
        locked_at = CASE WHEN p_target_status = 'Locked' THEN NOW() ELSE locked_at END,
        locked_by = CASE WHEN p_target_status = 'Locked' THEN v_actor ELSE locked_by END,
        updated_at = NOW()
    WHERE period_code = p_period_code;

    INSERT INTO public.audit_logs (id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason)
    VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*10000)::int,
        auth.uid()::text, v_actor, 'CLOSE_ACCOUNTING_PERIOD', 'accounting_periods', v_per.id, p_period_code,
        jsonb_build_object('status', v_per.status), jsonb_build_object('status', p_target_status),
        'Penutupan periode akuntansi atomik'
    );

    RETURN jsonb_build_object('success', true, 'period_code', p_period_code, 'status', p_target_status, 'closed_by', v_actor, 'closing_journal', v_je_res);
END;
$$;

REVOKE ALL ON FUNCTION public.close_accounting_period_atomic(TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_accounting_period_atomic(TEXT, TEXT, JSONB, JSONB) TO authenticated;

