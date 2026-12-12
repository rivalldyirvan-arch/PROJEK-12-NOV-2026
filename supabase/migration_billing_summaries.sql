-- ==============================================================================
-- MIGRATION: BILLING SUMMARIES (REKAPITULASI PENAGIHAN MULTI-INVOICE)
-- ==============================================================================
-- Mengelompokkan beberapa Sales Invoice ke dalam 1 dokumen Billing Summary
-- tanpa menggandakan jurnal Piutang / Pendapatan.

CREATE TABLE IF NOT EXISTS public.billing_summaries (
  id TEXT PRIMARY KEY,
  summary_number TEXT UNIQUE NOT NULL,
  summary_date DATE NOT NULL,
  due_date DATE,
  customer_id TEXT,
  customer_name TEXT NOT NULL,
  billing_address TEXT,
  title TEXT,
  notes TEXT,
  bank_account_id TEXT,
  invoice_ids JSONB DEFAULT '[]'::jsonb,
  invoice_snapshots JSONB DEFAULT '[]'::jsonb,
  status TEXT DEFAULT 'Aktif',
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bs_customer_id ON public.billing_summaries(customer_id);
CREATE INDEX IF NOT EXISTS idx_bs_summary_date ON public.billing_summaries(summary_date);

ALTER TABLE public.billing_summaries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public access billing_summaries" ON public.billing_summaries;
CREATE POLICY "Public access billing_summaries" ON public.billing_summaries FOR ALL USING (true) WITH CHECK (true);
