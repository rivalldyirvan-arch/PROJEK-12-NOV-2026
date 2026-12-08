-- ==============================================================================
-- ROLLBACK: ALUR PEMBAYARAN DUA LANGKAH
-- Jalankan hanya jika ingin membatalkan skema tabel payments & payment_allocations
-- ==============================================================================

DROP FUNCTION IF EXISTS public.create_payment_atomic(JSONB, JSONB, JSONB, JSONB, TEXT);
DROP TABLE IF EXISTS public.payment_allocations;
DROP TABLE IF EXISTS public.payments;
DELETE FROM public.journal_number_sequences WHERE journal_type IN ('Pengiriman Bayaran', 'Penerimaan Bayaran');

