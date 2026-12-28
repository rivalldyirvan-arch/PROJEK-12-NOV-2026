-- ==============================================================================
-- FASE 2 (B.1): MODEL PENDAPATAN AGEN / PRINCIPAL & TITIPAN SUPPLIER
-- ==============================================================================
-- AMAN UNTUK DATA: Tidak mengubah jurnal historis; hanya menambah kolom default
-- dan mapping COA baru untuk transaksi baru.
-- Catatan pajak: perlakuan PPN atas skema Agen vs Principal -> perlu konfirmasi pajak.
-- ==============================================================================

-- 1. Kolom revenue_model per produk/jasa
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS revenue_model TEXT NOT NULL DEFAULT 'Agen'
    CHECK (revenue_model IN ('Agen', 'Principal')),
  ADD COLUMN IF NOT EXISTS supplier_payable_account_code TEXT;

-- 2. Snapshot model pendapatan pada sales_invoices
ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS revenue_model TEXT DEFAULT 'Agen'
    CHECK (revenue_model IN ('Agen', 'Principal')),
  ADD COLUMN IF NOT EXISTS supplier_portion_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS agency_fee_amount NUMERIC(18, 2) NOT NULL DEFAULT 0;

-- 3. Snapshot model pendapatan pada tour_bookings
ALTER TABLE public.tour_bookings
  ADD COLUMN IF NOT EXISTS revenue_model TEXT DEFAULT 'Agen'
    CHECK (revenue_model IN ('Agen', 'Principal')),
  ADD COLUMN IF NOT EXISTS supplier_portion_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS agency_fee_amount NUMERIC(18, 2) NOT NULL DEFAULT 0;

-- 4. Mapping COA default baru untuk Agen, Pembatalan/Refund & Selisih Kurs
INSERT INTO public.coa_default_mappings (id, mapping_key, label, module_group, account_code, description)
VALUES
  ('map-supplier-escrow', 'supplier_escrow_payable', 'Titipan / Hutang Supplier (Agen)', 'Penjualan & Tour', '2-1001', 'Titipan / Hutang Supplier (Model Agen)'),
  ('map-cancel-fee-rev', 'cancellation_fee_revenue', 'Pendapatan Biaya Pembatalan', 'Pembatalan & Refund', '4-1005', 'Pendapatan Biaya Pembatalan Booking'),
  ('map-customer-refund', 'customer_refund_payable', 'Hutang Refund Pelanggan', 'Pembatalan & Refund', '2-1003', 'Hutang Refund Pelanggan'),
  ('map-supplier-nonref', 'supplier_nonrefundable_expense', 'Beban Pembatalan Supplier', 'Pembatalan & Refund', '5-1005', 'Beban Pembatalan Supplier Non-Refundable'),
  ('map-fx-gain', 'fx_gain_realized', 'Laba Selisih Kurs Terealisasi', 'Valas / FX', '4-1005', 'Laba Selisih Kurs Terealisasi'),
  ('map-fx-loss', 'fx_loss_realized', 'Rugi Selisih Kurs Terealisasi', 'Valas / FX', '6-1006', 'Rugi Selisih Kurs Terealisasi')
ON CONFLICT (mapping_key) DO NOTHING;

