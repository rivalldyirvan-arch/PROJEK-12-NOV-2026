-- ROLLBACK FASE 2 (B.1)
DELETE FROM public.coa_default_mappings
WHERE mapping_key IN (
  'supplier_escrow_payable',
  'cancellation_fee_revenue',
  'customer_refund_payable',
  'supplier_nonrefundable_expense',
  'fx_gain_realized',
  'fx_loss_realized'
);

ALTER TABLE public.tour_bookings
  DROP COLUMN IF EXISTS revenue_model,
  DROP COLUMN IF EXISTS supplier_portion_amount,
  DROP COLUMN IF EXISTS agency_fee_amount;

ALTER TABLE public.sales_invoices
  DROP COLUMN IF EXISTS revenue_model,
  DROP COLUMN IF EXISTS supplier_portion_amount,
  DROP COLUMN IF EXISTS agency_fee_amount;

ALTER TABLE public.products
  DROP COLUMN IF EXISTS revenue_model,
  DROP COLUMN IF EXISTS supplier_payable_account_code;

