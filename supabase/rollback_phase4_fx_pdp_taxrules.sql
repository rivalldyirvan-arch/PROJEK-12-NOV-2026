-- ROLLBACK FASE 4 (B.3, B.6, B.8)
DROP TABLE IF EXISTS public.payroll_regulatory_versions;
DROP TABLE IF EXISTS public.tax_rule_versions;
DROP FUNCTION IF EXISTS public.log_document_access(TEXT, TEXT, TEXT);
DROP TABLE IF EXISTS public.document_access_logs;
DROP TABLE IF EXISTS public.data_subject_requests;
DROP TABLE IF EXISTS public.retention_deletion_logs;
DROP TABLE IF EXISTS public.retention_policies;
ALTER TABLE public.tour_bookings
  DROP COLUMN IF EXISTS privacy_consent_given,
  DROP COLUMN IF EXISTS privacy_consent_version,
  DROP COLUMN IF EXISTS privacy_consent_at;
DROP FUNCTION IF EXISTS public.save_exchange_rate(TEXT, DATE, TEXT, TEXT, NUMERIC, NUMERIC);
ALTER TABLE public.sales_invoices
  DROP COLUMN IF EXISTS currency_code,
  DROP COLUMN IF EXISTS exchange_rate_snapshot,
  DROP COLUMN IF EXISTS tax_exchange_rate_snapshot;
DROP TABLE IF EXISTS public.exchange_rates;

