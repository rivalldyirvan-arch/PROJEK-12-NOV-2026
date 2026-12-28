-- ROLLBACK TAHAP 4 (SEC-07): Cabut RPC approve_purchase_request & helper aktor
DROP FUNCTION IF EXISTS public.approve_purchase_request(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.get_actor_display_name();
-- Catatan: Untuk memulihkan versi lama post_journal_entry_atomic / create_payment_atomic,
-- jalankan kembali bagian fungsi dari migration_accounting_core.sql & migration_two_step_payments.sql.

