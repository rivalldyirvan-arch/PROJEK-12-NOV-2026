-- ============================================================================
-- ATOMIC SALES INVOICE + JOURNAL POSTING RPC (Anti-Jurnal-Yatim 100%)
--
-- Menggabungkan simpan `sales_invoices`, pembuatan `journal_entries` + `journal_lines`,
-- penautan `journal_entry_id` / `journal_entry_number`, dan pencatatan `audit_logs`
-- dalam SATU transaksi PostgreSQL.
-- Jika ada error apa pun (duplikat, periode terkunci, COA tidak aktif, jaringan putus),
-- PostgreSQL otomatis me-ROLLBACK seluruh perubahan -> NOL jurnal yatim.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.post_sales_invoice_atomic(
    p_invoice JSONB,
    p_journal_entry JSONB,
    p_journal_lines JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_actor TEXT;
    v_inv_id TEXT;
    v_inv_no TEXT;
    v_inv_date DATE;
    v_due_date DATE;
    v_dup_je TEXT;
    v_je_res JSONB;
    v_je_id TEXT;
    v_je_no TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: token autentikasi tidak valid.';
    END IF;

    IF NOT public.has_permission('manage_sales') THEN
        RAISE EXCEPTION 'Forbidden: role Anda tidak memiliki izin manage_sales.';
    END IF;

    v_inv_id := COALESCE(NULLIF(TRIM(p_invoice->>'id'), ''), 'sinv-' || extract(epoch from now())::bigint::text);
    v_inv_no := NULLIF(TRIM(p_invoice->>'invoice_number'), '');
    v_inv_date := NULLIF(TRIM(p_invoice->>'invoice_date'), '')::DATE;
    v_due_date := NULLIF(TRIM(p_invoice->>'due_date'), '')::DATE;

    IF v_inv_no IS NULL OR v_inv_date IS NULL THEN
        RAISE EXCEPTION 'Nomor invoice dan tanggal invoice wajib diisi.';
    END IF;

    -- 1. Pastikan periode akuntansi masih terbuka
    PERFORM public.assert_period_open(v_inv_date);

    -- 2. Cegah duplikasi referensi jurnal aktif pada modul Penjualan
    SELECT entry_number INTO v_dup_je
    FROM public.journal_entries
    WHERE LOWER(TRIM(COALESCE(reference_no, ''))) = LOWER(v_inv_no)
      AND source_module = 'Penjualan'
      AND status NOT IN ('Void', 'Reversed')
    LIMIT 1;

    IF v_dup_je IS NOT NULL THEN
        RAISE EXCEPTION 'Nomor referensi "%" sudah digunakan pada jurnal %.', v_inv_no, v_dup_je;
    END IF;

    PERFORM set_config('app.rpc_context', 'erp_rpc', true);
    v_actor := public.get_actor_display_name();

    -- 3. Post jurnal secara atomik dalam transaksi yang sama
    --    (memvalidasi COA aktif, minimal 2 baris, Debit = Kredit > 0, & menulis journal_lines)
    v_je_res := public.post_journal_entry_atomic(p_journal_entry, p_journal_lines, NULL);
    v_je_id := COALESCE(v_je_res->>'id', p_journal_entry->>'id');
    v_je_no := COALESCE(v_je_res->>'entry_number', p_journal_entry->>'entry_number');

    -- 4. Upsert sales_invoices langsung tertaut ke jurnal dalam transaksi yang sama
    INSERT INTO public.sales_invoices (
        id, invoice_number, invoice_date, due_date, customer_id, customer_name,
        title, department, subtotal, discount, dpp, ppn_rate, ppn_amount,
        total_amount, paid_amount, remaining_amount, status,
        ar_account_code, sales_account_code, items, payment_history,
        journal_entry_id, journal_entry_number, created_by, updated_at
    ) VALUES (
        v_inv_id,
        v_inv_no,
        v_inv_date,
        v_due_date,
        NULLIF(TRIM(p_invoice->>'customer_id'), ''),
        COALESCE(NULLIF(TRIM(p_invoice->>'customer_name'), ''), 'Pelanggan Umum'),
        COALESCE(NULLIF(TRIM(p_invoice->>'title'), ''), 'Faktur Penjualan ' || v_inv_no),
        COALESCE(NULLIF(TRIM(p_invoice->>'department'), ''), 'Marketing & Sales'),
        COALESCE((p_invoice->>'subtotal')::NUMERIC, 0),
        COALESCE((p_invoice->>'discount')::NUMERIC, 0),
        COALESCE((p_invoice->>'dpp')::NUMERIC, 0),
        COALESCE((p_invoice->>'ppn_rate')::NUMERIC, 0),
        COALESCE((p_invoice->>'ppn_amount')::NUMERIC, 0),
        COALESCE((p_invoice->>'total_amount')::NUMERIC, 0),
        COALESCE((p_invoice->>'paid_amount')::NUMERIC, 0),
        COALESCE((p_invoice->>'remaining_amount')::NUMERIC, 0),
        'Posted',
        COALESCE(NULLIF(TRIM(p_invoice->>'ar_account_code'), ''), '1-1003'),
        COALESCE(NULLIF(TRIM(p_invoice->>'sales_account_code'), ''), '4-1001'),
        COALESCE(p_invoice->'items', '[]'::JSONB),
        COALESCE(p_invoice->'payment_history', '[]'::JSONB),
        v_je_id,
        v_je_no,
        v_actor,
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        invoice_number = EXCLUDED.invoice_number,
        invoice_date = EXCLUDED.invoice_date,
        due_date = EXCLUDED.due_date,
        customer_id = EXCLUDED.customer_id,
        customer_name = EXCLUDED.customer_name,
        title = EXCLUDED.title,
        department = EXCLUDED.department,
        subtotal = EXCLUDED.subtotal,
        discount = EXCLUDED.discount,
        dpp = EXCLUDED.dpp,
        ppn_rate = EXCLUDED.ppn_rate,
        ppn_amount = EXCLUDED.ppn_amount,
        total_amount = EXCLUDED.total_amount,
        paid_amount = EXCLUDED.paid_amount,
        remaining_amount = EXCLUDED.remaining_amount,
        status = 'Posted',
        ar_account_code = EXCLUDED.ar_account_code,
        sales_account_code = EXCLUDED.sales_account_code,
        items = EXCLUDED.items,
        journal_entry_id = EXCLUDED.journal_entry_id,
        journal_entry_number = EXCLUDED.journal_entry_number,
        updated_at = NOW();

    -- 5. Audit log tanpa PII
    INSERT INTO public.audit_logs (
        id, user_id, user_name, action, entity_type, entity_id, reference_no, before_data, after_data, reason
    ) VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random() * 100000)::int,
        v_uid::text,
        v_actor,
        'POST_SALES_INVOICE_ATOMIC',
        'sales_invoices',
        v_inv_id,
        v_inv_no,
        NULL,
        jsonb_build_object(
            'status', 'Posted',
            'total_amount', COALESCE((p_invoice->>'total_amount')::NUMERIC, 0),
            'journal_entry_number', v_je_no
        ),
        'Posting atomik faktur penjualan & jurnal (1 transaksi PostgreSQL)'
    );

    RETURN jsonb_build_object(
        'ok', true,
        'invoiceId', v_inv_id,
        'invoiceNumber', v_inv_no,
        'journalEntryId', v_je_id,
        'journalEntryNumber', v_je_no,
        'status', 'Posted'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.post_sales_invoice_atomic(JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_sales_invoice_atomic(JSONB, JSONB, JSONB) TO authenticated;
