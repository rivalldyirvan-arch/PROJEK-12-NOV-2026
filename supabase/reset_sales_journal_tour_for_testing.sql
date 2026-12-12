-- ==============================================================================
-- RESET DATA PENGUJIAN: PENJUALAN, JURNAL & NOMINAL COA, SERTA MASTER TOUR
-- ==============================================================================
-- YANG DIKOSONGKAN:
--   1. Data Penjualan (sales_invoices) + alokasi & pembayaran penerimaan penjualan
--   2. Semua Jurnal Umum & Rincian Jurnal (journal_lines, journal_entries) + reset saldo COA = 0
--   3. Data Master Tour beserta itinerary, budget, dan booking
--
-- YANG TETAP UTUH (TIDAK DIHAPUS):
--   - Master COA (daftar akun tetap ada, hanya saldo di-reset ke 0)
--   - Master Customer, Master Supplier/Vendor, Master Produk & Jasa
--   - Pengaturan Pajak & COA, Pengaturan Penomoran, Master User & Role
-- ==============================================================================

BEGIN;

-- 1. Kosongkan alokasi & pembayaran (Penjualan & Pembelian)
DELETE FROM public.payment_allocations;
DELETE FROM public.payments;
DELETE FROM public.payment_transactions;

-- 2. Kosongkan Faktur Penjualan & Pengajuan Pembelian
DELETE FROM public.sales_invoices;
DELETE FROM public.purchase_requests;

-- 3. Kosongkan Data Master Tour (anak tabel terlebih dahulu)
DELETE FROM public.tour_bookings;
DELETE FROM public.tour_budgets;
DELETE FROM public.tour_itineraries;
DELETE FROM public.tours;

-- 4. Kosongkan Jurnal & Reset Nominal Saldo COA ke 0
DELETE FROM public.journal_lines;
DELETE FROM public.journal_entries;
UPDATE public.coa SET balance = 0;

-- 5. Catat di Audit Log
INSERT INTO public.audit_logs (
  id, user_name, action, entity_type, entity_id, reference_no, reason
) VALUES (
  'aud-reset-test-' || extract(epoch from now())::bigint,
  'Admin',
  'RESET_TEST_DATA',
  'system',
  'sales-journal-tour',
  'RESET-TEST',
  'Mengosongkan data Penjualan, Jurnal Umum/Saldo COA, dan Master Tour untuk pengujian ulang.'
);

COMMIT;

-- Verifikasi jumlah baris setelah reset
SELECT 'sales_invoices' AS tabel, COUNT(*) AS sisa_baris FROM public.sales_invoices
UNION ALL SELECT 'journal_entries', COUNT(*) FROM public.journal_entries
UNION ALL SELECT 'journal_lines', COUNT(*) FROM public.journal_lines
UNION ALL SELECT 'tours', COUNT(*) FROM public.tours
UNION ALL SELECT 'tour_bookings', COUNT(*) FROM public.tour_bookings
UNION ALL SELECT 'coa_accounts', COUNT(*) FROM public.coa;

