-- ROLLBACK FASE 1 (B.2)
DROP VIEW IF EXISTS public.v_employees_masked;
DROP VIEW IF EXISTS public.v_vendors_masked;
DROP FUNCTION IF EXISTS public.approve_payroll_run(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.approve_vendor_bank_change(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.request_vendor_bank_change(TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.next_document_number(TEXT, TEXT, TEXT, INTEGER);
DROP TABLE IF EXISTS public.vendor_bank_change_requests;
DROP TABLE IF EXISTS public.document_number_sequences;
ALTER TABLE public.payroll_runs
  DROP COLUMN IF EXISTS approval_status,
  DROP COLUMN IF EXISTS created_by_user_id,
  DROP COLUMN IF EXISTS approved_by_user_id,
  DROP COLUMN IF EXISTS approved_at;

