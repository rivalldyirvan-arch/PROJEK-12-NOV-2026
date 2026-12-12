-- ==============================================================================
-- MIGRATION: SALES INVOICE LINKING FOR RETAIL / FIT MARGIN REPORTING
-- ==============================================================================
-- Menambahkan kolom opsional referensi Invoice Penjualan pada purchase_requests
-- (alokasi per baris item tersimpan otomatis di kolom JSONB purchase_requests.items).

ALTER TABLE public.purchase_requests ADD COLUMN IF NOT EXISTS sales_invoice_id TEXT;
ALTER TABLE public.purchase_requests ADD COLUMN IF NOT EXISTS sales_invoice_number TEXT;

CREATE INDEX IF NOT EXISTS idx_pr_sales_invoice_id ON public.purchase_requests(sales_invoice_id);
CREATE INDEX IF NOT EXISTS idx_pr_sales_invoice_number ON public.purchase_requests(sales_invoice_number);
