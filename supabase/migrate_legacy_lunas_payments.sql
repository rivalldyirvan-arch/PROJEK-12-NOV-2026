-- ==============================================================================
-- TAHAP 5: MIGRASI AMAN DATA LAMA BERSTATUS "LUNAS" KE POLA TWO-STEP PAYMENTS
-- ==============================================================================
-- TUJUAN:
--   Membuatkan record `payments` dan `payment_allocations` untuk invoice Penjualan
--   dan Pengajuan Pembelian lama yang sudah berstatus 'Lunas' agar konsisten
--   dengan alur baru, TANPA membuat jurnal baru dan TANPA mengubah angka laporan
--   (saldo Hutang Usaha, Piutang Usaha, dan Kas/Bank tetap 100% identik).
--
-- PRASYARAT:
--   Jalankan `supabase/migration_two_step_payments.sql` terlebih dahulu.
-- ==============================================================================

BEGIN;

-- 1. MIGRASI INVOICE PENJUALAN LAMA YANG SUDAH BERSTATUS 'Lunas'
WITH legacy_sales AS (
  SELECT
    si.id,
    si.invoice_number,
    COALESCE(si.invoice_date, CURRENT_DATE) AS tx_date,
    si.customer_id,
    COALESCE(si.customer_name, 'Pelanggan') AS partner_name,
    COALESCE(NULLIF(si.paid_amount, 0), si.total_amount, 0) AS paid_amt,
    (
      SELECT je.id
      FROM public.journal_entries je
      WHERE je.status = 'Posted'
        AND (
          je.reference_id = si.id
          OR je.reference_no = si.invoice_number
          OR je.reference_no = ('RCV-' || si.invoice_number)
        )
        AND je.journal_type IN ('Jurnal Penerimaan Kas', 'Penerimaan Bayaran')
      ORDER BY je.created_at DESC
      LIMIT 1
    ) AS linked_journal_id,
    (
      SELECT je.entry_number
      FROM public.journal_entries je
      WHERE je.status = 'Posted'
        AND (
          je.reference_id = si.id
          OR je.reference_no = si.invoice_number
          OR je.reference_no = ('RCV-' || si.invoice_number)
        )
        AND je.journal_type IN ('Jurnal Penerimaan Kas', 'Penerimaan Bayaran')
      ORDER BY je.created_at DESC
      LIMIT 1
    ) AS linked_journal_number
  FROM public.sales_invoices si
  WHERE si.status = 'Lunas'
    AND COALESCE(NULLIF(si.paid_amount, 0), si.total_amount, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM public.payment_allocations pa
      JOIN public.payments p ON p.id = pa.payment_id
      WHERE pa.invoice_type = 'sales'
        AND pa.invoice_id = si.id
        AND p.status <> 'Void'
    )
),
inserted_sales_payments AS (
  INSERT INTO public.payments (
    id, payment_number, payment_type, payment_date,
    cash_account_code, cash_account_name, payment_method,
    partner_id, partner_name, total_amount, notes, status,
    journal_entry_id, journal_entry_number, created_by
  )
  SELECT
    'pay-legacy-sales-' || ls.id,
    'PAY-IN-LEGACY-' || ls.invoice_number,
    'penerimaan',
    ls.tx_date,
    '1-1002',
    'Bank Operasional (Migrasi Data Lama)',
    'bank',
    ls.customer_id,
    ls.partner_name,
    ls.paid_amt,
    'Migrasi otomatis invoice Lunas lama: ' || ls.invoice_number || ' (tanpa jurnal baru)',
    'Posted',
    ls.linked_journal_id,
    ls.linked_journal_number,
    'System Migration'
  FROM legacy_sales ls
  ON CONFLICT (id) DO NOTHING
  RETURNING id
)
INSERT INTO public.payment_allocations (
  id, payment_id, invoice_type, invoice_id, invoice_number, amount
)
SELECT
  'pa-legacy-sales-' || ls.id,
  'pay-legacy-sales-' || ls.id,
  'sales',
  ls.id,
  ls.invoice_number,
  ls.paid_amt
FROM legacy_sales ls
ON CONFLICT (id) DO NOTHING;

-- 2. MIGRASI PENGAJUAN PEMBELIAN LAMA YANG SUDAH BERSTATUS 'Lunas'
WITH legacy_purchases AS (
  SELECT
    pr.id,
    pr.request_number,
    COALESCE(pr.request_date, CURRENT_DATE) AS tx_date,
    pr.vendor_id,
    COALESCE(pr.vendor_name, 'Vendor') AS partner_name,
    COALESCE(NULLIF(pr.paid_amount, 0), pr.total_payable, pr.grand_total, 0) AS paid_amt,
    (
      SELECT je.id
      FROM public.journal_entries je
      WHERE je.status = 'Posted'
        AND (
          je.reference_id = pr.id
          OR je.reference_no = pr.request_number
        )
        AND je.journal_type IN ('Jurnal Pengeluaran Kas', 'Pengiriman Bayaran')
      ORDER BY je.created_at DESC
      LIMIT 1
    ) AS linked_journal_id,
    (
      SELECT je.entry_number
      FROM public.journal_entries je
      WHERE je.status = 'Posted'
        AND (
          je.reference_id = pr.id
          OR je.reference_no = pr.request_number
        )
        AND je.journal_type IN ('Jurnal Pengeluaran Kas', 'Pengiriman Bayaran')
      ORDER BY je.created_at DESC
      LIMIT 1
    ) AS linked_journal_number
  FROM public.purchase_requests pr
  WHERE pr.status = 'Lunas'
    AND COALESCE(NULLIF(pr.paid_amount, 0), pr.total_payable, pr.grand_total, 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM public.payment_allocations pa
      JOIN public.payments p ON p.id = pa.payment_id
      WHERE pa.invoice_type = 'purchase'
        AND pa.invoice_id = pr.id
        AND p.status <> 'Void'
    )
),
inserted_pr_payments AS (
  INSERT INTO public.payments (
    id, payment_number, payment_type, payment_date,
    cash_account_code, cash_account_name, payment_method,
    partner_id, partner_name, total_amount, notes, status,
    journal_entry_id, journal_entry_number, created_by
  )
  SELECT
    'pay-legacy-pr-' || lp.id,
    'PAY-OUT-LEGACY-' || lp.request_number,
    'pengiriman',
    lp.tx_date,
    '1-1002',
    'Bank Operasional (Migrasi Data Lama)',
    'bank',
    lp.vendor_id,
    lp.partner_name,
    lp.paid_amt,
    'Migrasi otomatis pembelian Lunas lama: ' || lp.request_number || ' (tanpa jurnal baru)',
    'Posted',
    lp.linked_journal_id,
    lp.linked_journal_number,
    'System Migration'
  FROM legacy_purchases lp
  ON CONFLICT (id) DO NOTHING
  RETURNING id
)
INSERT INTO public.payment_allocations (
  id, payment_id, invoice_type, invoice_id, invoice_number, amount
)
SELECT
  'pa-legacy-pr-' || lp.id,
  'pay-legacy-pr-' || lp.id,
  'purchase',
  lp.id,
  lp.request_number,
  lp.paid_amt
FROM legacy_purchases lp
ON CONFLICT (id) DO NOTHING;

-- 3. CATAT AUDIT LOG MIGRASI
INSERT INTO public.audit_logs (
  id, user_name, action, entity_type, entity_id, reference_no, reason
) VALUES (
  'aud-mig-legacy-lunas-' || extract(epoch from now())::bigint,
  'System Migration',
  'MIGRATE_LEGACY_LUNAS_PAYMENTS',
  'payments',
  'legacy-batch',
  'LEGACY-MIGRATION',
  'Migrasi record pembayaran & alokasi untuk invoice Lunas lama tanpa mengubah saldo COA/Jurnal.'
);

COMMIT;

-- 4. VERIFIKASI HASIL MIGRASI (Read-Only Check)
SELECT
  p.payment_type,
  COUNT(DISTINCT p.id) AS total_legacy_payments,
  COALESCE(SUM(pa.amount), 0) AS total_allocated_amount
FROM public.payments p
JOIN public.payment_allocations pa ON pa.payment_id = p.id
WHERE p.id LIKE 'pay-legacy-%'
GROUP BY p.payment_type;

