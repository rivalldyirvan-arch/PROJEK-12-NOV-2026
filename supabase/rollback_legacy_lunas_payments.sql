-- ==============================================================================
-- ROLLBACK TAHAP 5: HAPUS RECORD MIGRASI DATA LAMA (TANPA MENYENTUH JURNAL/COA)
-- ==============================================================================

BEGIN;

DELETE FROM public.payment_allocations
WHERE id LIKE 'pa-legacy-%';

DELETE FROM public.payments
WHERE id LIKE 'pay-legacy-%';

INSERT INTO public.audit_logs (
  id, user_name, action, entity_type, entity_id, reference_no, reason
) VALUES (
  'aud-rb-legacy-lunas-' || extract(epoch from now())::bigint,
  'System Migration',
  'ROLLBACK_LEGACY_LUNAS_PAYMENTS',
  'payments',
  'legacy-batch',
  'LEGACY-ROLLBACK',
  'Rollback record migrasi pembayaran Lunas lama. Jurnal & saldo COA tetap utuh.'
);

COMMIT;

