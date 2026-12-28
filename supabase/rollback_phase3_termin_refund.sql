-- ROLLBACK FASE 3 (B.4 & B.5)
DROP FUNCTION IF EXISTS public.pay_booking_refund(UUID, DATE, TEXT);
DROP FUNCTION IF EXISTS public.approve_booking_cancellation(UUID, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS public.request_booking_cancellation(TEXT, INTEGER, NUMERIC, NUMERIC, NUMERIC, NUMERIC, BOOLEAN, TEXT, DATE);
DROP FUNCTION IF EXISTS public.flag_overdue_payment_schedules();
DROP FUNCTION IF EXISTS public.save_booking_payment_schedule(TEXT, TEXT, DATE, NUMERIC, INTEGER);
DROP TABLE IF EXISTS public.credit_notes;
DROP TABLE IF EXISTS public.booking_cancellations;
DROP TABLE IF EXISTS public.cancellation_approval_thresholds;
DROP TABLE IF EXISTS public.cancellation_policy_rules;
DROP TABLE IF EXISTS public.cancellation_policy_versions;
DROP TABLE IF EXISTS public.booking_payment_schedules;
DROP TABLE IF EXISTS public.payment_term_settings;

