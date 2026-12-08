-- ==============================================================================
-- MIGRATION: TRAVEL ERP INTEGRATED SALES & ACCOUNTING WORKFLOW (MODULES 1 - 8)
-- ==============================================================================
-- Menambahkan relasi & kolom workflow pada tabel existing tanpa merusak data lama.

-- 1. Kolom relasi & workflow JSONB pada tour_bookings
ALTER TABLE public.tour_bookings ADD COLUMN IF NOT EXISTS customer_id TEXT;
ALTER TABLE public.tour_bookings ADD COLUMN IF NOT EXISTS sales_order_id TEXT;
ALTER TABLE public.tour_bookings ADD COLUMN IF NOT EXISTS sales_invoice_id TEXT;
ALTER TABLE public.tour_bookings ADD COLUMN IF NOT EXISTS workflow_data JSONB DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_tb_customer_id ON public.tour_bookings(customer_id);
CREATE INDEX IF NOT EXISTS idx_tb_sales_order_id ON public.tour_bookings(sales_order_id);
CREATE INDEX IF NOT EXISTS idx_tb_sales_invoice_id ON public.tour_bookings(sales_invoice_id);

-- 2. Kolom relasi Booking / Sales Order & Deferred Revenue pada sales_invoices
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS booking_id TEXT;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS sales_order_id TEXT;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS defer_revenue BOOLEAN DEFAULT false;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS deferred_revenue_amount NUMERIC DEFAULT 0;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS advance_allocated NUMERIC DEFAULT 0;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS payment_term_type TEXT;

CREATE INDEX IF NOT EXISTS idx_si_booking_id ON public.sales_invoices(booking_id);
CREATE INDEX IF NOT EXISTS idx_si_sales_order_id ON public.sales_invoices(sales_order_id);

-- 3. Kolom closing audit pada tours
ALTER TABLE public.tours ADD COLUMN IF NOT EXISTS closed_by TEXT;
ALTER TABLE public.tours ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
