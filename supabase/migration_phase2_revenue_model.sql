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
INSERT INTO public.coa_default_mappings (id, mapping_key, description, account_code)
VALUES
  ('map-supplier-escrow', 'supplier_escrow_payable', 'Titipan / Hutang Supplier (Model Agen)', '2-1001'),
  ('map-cancel-fee-rev', 'cancellation_fee_revenue', 'Pendapatan Biaya Pembatalan Booking', '4-1005'),
  ('map-customer-refund', 'customer_refund_payable', 'Hutang Refund Pelanggan', '2-1003'),
  ('map-supplier-nonref', 'supplier_nonrefundable_expense', 'Beban Pembatalan Supplier Non-Refundable', '5-1005'),
  ('map-fx-gain', 'fx_gain_realized', 'Laba Selisih Kurs Terealisasi', '4-1005'),
  ('map-fx-loss', 'fx_loss_realized', 'Rugi Selisih Kurs Terealisasi', '6-1006')
ON CONFLICT (mapping_key) DO NOTHING;

