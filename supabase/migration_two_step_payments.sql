-- ==============================================================================
-- MIGRATION: ALUR PEMBAYARAN DUA LANGKAH (PAYMENTS & PAYMENT ALLOCATIONS)
-- MENIRU POLA JURNAL.ID UNTUK PEMBELIAN & PENJUALAN (ATOMIC TRANSACTION)
-- ==============================================================================

-- 1. TABEL: PAYMENTS (Header Transaksi Pengiriman & Penerimaan Bayaran)
CREATE TABLE IF NOT EXISTS public.payments (
    id TEXT PRIMARY KEY,
    payment_number VARCHAR(100) NOT NULL UNIQUE,
    payment_type VARCHAR(30) NOT NULL CHECK (payment_type IN ('pengiriman', 'penerimaan')),
    payment_date DATE NOT NULL,
    cash_account_code VARCHAR(30) NOT NULL,
    cash_account_name VARCHAR(255),
    payment_method VARCHAR(30) NOT NULL DEFAULT 'bank' CHECK (payment_method IN ('bank', 'kas', 'deposit')),
    partner_id TEXT,
    partner_name VARCHAR(255),
    total_amount NUMERIC(18, 2) NOT NULL CHECK (total_amount > 0),
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Posted' CHECK (status IN ('Posted', 'Void')),
    journal_entry_id TEXT REFERENCES public.journal_entries(id) ON DELETE SET NULL,
    journal_entry_number VARCHAR(100),
    reversal_journal_id TEXT,
    reversal_journal_number VARCHAR(100),
    created_by VARCHAR(150),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    voided_at TIMESTAMPTZ,
    voided_by VARCHAR(150),
    void_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_payments_number ON public.payments(payment_number);
CREATE INDEX IF NOT EXISTS idx_payments_type ON public.payments(payment_type);
CREATE INDEX IF NOT EXISTS idx_payments_date ON public.payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(status);

-- 2. TABEL: PAYMENT ALLOCATIONS (Mendukung Pembayaran Sebagian & Multi-Invoice)
CREATE TABLE IF NOT EXISTS public.payment_allocations (
    id TEXT PRIMARY KEY,
    payment_id TEXT NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
    invoice_type VARCHAR(20) NOT NULL CHECK (invoice_type IN ('purchase', 'sales')),
    invoice_id TEXT NOT NULL,
    invoice_number VARCHAR(100) NOT NULL,
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pa_payment_id ON public.payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_pa_invoice ON public.payment_allocations(invoice_type, invoice_id);

-- 3. RLS POLICIES
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public all access on payments" ON public.payments;
CREATE POLICY "Allow public all access on payments" ON public.payments FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on payment_allocations" ON public.payment_allocations;
CREATE POLICY "Allow public all access on payment_allocations" ON public.payment_allocations FOR ALL USING (true) WITH CHECK (true);

-- 4. KONFIGURASI PENOMORAN PEMBAYARAN OTOMATIS
INSERT INTO public.journal_number_sequences (id, journal_type, prefix, format_pattern, seq_digits) VALUES
('seq-pay-out', 'Pengiriman Bayaran', 'PAY-OUT', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-pay-in', 'Penerimaan Bayaran', 'PAY-IN', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4)
ON CONFLICT (journal_type) DO NOTHING;

-- 5. ATOMIC RPC: BUAT PEMBAYARAN + ALOKASI + JURNAL + UPDATE STATUS INVOICE + AUDIT LOG
CREATE OR REPLACE FUNCTION public.create_payment_atomic(
    p_payment JSONB,
    p_allocations JSONB,
    p_journal_entry JSONB,
    p_journal_lines JSONB,
    p_user_name TEXT DEFAULT 'Sistem'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_payment_id TEXT;
    v_payment_no VARCHAR(100);
    v_payment_date DATE;
    v_period_code VARCHAR(10);
    v_period_status VARCHAR(20);
    v_journal_res JSONB;
    v_journal_id TEXT;
    v_journal_no TEXT;
    v_alloc JSONB;
    v_idx INT := 0;
    v_inv_type TEXT;
    v_inv_id TEXT;
    v_alloc_amt NUMERIC(18, 2);
    v_total_alloc NUMERIC(18, 2) := 0;
    v_inv_total NUMERIC(18, 2);
    v_already_paid NUMERIC(18, 2);
    v_new_paid NUMERIC(18, 2);
    v_new_rem NUMERIC(18, 2);
    v_new_status TEXT;
BEGIN
    v_payment_id := COALESCE(p_payment->>'id', 'pay-' || extract(epoch from now())::bigint::text);
    v_payment_no := p_payment->>'payment_number';
    v_payment_date := (p_payment->>'payment_date')::DATE;
    v_period_code := to_char(v_payment_date, 'YYYY-MM');

    -- Cek duplikasi nomor pembayaran
    IF EXISTS (SELECT 1 FROM public.payments WHERE payment_number = v_payment_no) THEN
        RAISE EXCEPTION 'Nomor pembayaran % sudah digunakan.', v_payment_no;
    END IF;

    -- Cek periode terkunci
    SELECT status INTO v_period_status FROM public.accounting_periods WHERE period_code = v_period_code;
    IF v_period_status IS NOT NULL AND v_period_status IN ('Closed', 'Locked') THEN
        RAISE EXCEPTION 'Periode akuntansi % sudah berstatus %. Pembayaran ditolak.', v_period_code, v_period_status;
    END IF;

    -- Validasi alokasi & sisa tagihan
    FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
    LOOP
        v_inv_type := v_alloc->>'invoice_type';
        v_inv_id := v_alloc->>'invoice_id';
        v_alloc_amt := COALESCE((v_alloc->>'amount')::NUMERIC, 0);
        v_total_alloc := v_total_alloc + v_alloc_amt;

        IF v_alloc_amt <= 0 THEN
            RAISE EXCEPTION 'Nominal alokasi harus lebih dari 0.';
        END IF;

        SELECT COALESCE(SUM(pa.amount), 0) INTO v_already_paid
        FROM public.payment_allocations pa
        JOIN public.payments p ON p.id = pa.payment_id
        WHERE pa.invoice_type = v_inv_type AND pa.invoice_id = v_inv_id AND p.status = 'Posted';

        IF v_inv_type = 'sales' THEN
            SELECT total_amount INTO v_inv_total FROM public.sales_invoices WHERE id = v_inv_id;
        ELSE
            SELECT total_payable INTO v_inv_total FROM public.purchase_requests WHERE id = v_inv_id;
        END IF;

        IF v_inv_total IS NULL THEN
            RAISE EXCEPTION 'Invoice % (%) tidak ditemukan.', v_inv_id, v_inv_type;
        END IF;

        IF (v_already_paid + v_alloc_amt) > (v_inv_total + 0.01) THEN
            RAISE EXCEPTION 'Alokasi % melebihi sisa tagihan invoice %.', v_alloc_amt, v_alloc->>'invoice_number';
        END IF;
    END LOOP;

    -- Posting jurnal secara atomik
    v_journal_res := public.post_journal_entry_atomic(p_journal_entry, p_journal_lines, p_user_name);
    v_journal_id := v_journal_res->>'id';
    v_journal_no := p_journal_entry->>'entry_number';

    -- Insert payment header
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
        v_journal_id, v_journal_no, p_user_name
    );

    -- Insert allocations & update status masing-masing invoice dari total alokasi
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

    -- Catat audit log
    INSERT INTO public.audit_logs (id, user_name, action, entity_type, entity_id, reference_no, after_data, reason)
    VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*1000)::int,
        p_user_name, 'CREATE_PAYMENT', 'payments', v_payment_id, v_payment_no,
        jsonb_build_object('total_amount', v_total_alloc, 'journal_no', v_journal_no),
        'Pembayaran dua langkah & alokasi invoice'
    );

    RETURN jsonb_build_object('success', true, 'id', v_payment_id, 'payment_number', v_payment_no, 'journal_id', v_journal_id);
END;
$$;

