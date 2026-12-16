-- ==============================================================================
-- MIGRATION: TAMBAH TANGGAL BERAKHIR KERJA (end_date) PADA EMPLOYEES
--            + TABEL PAYROLL_SETTINGS (SINKRONISASI PENGATURAN BPJS & COA)
-- Aman dijalankan berulang kali (idempotent).
-- ==============================================================================

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS end_date DATE;

CREATE TABLE IF NOT EXISTS public.payroll_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.payroll_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public access payroll_settings" ON public.payroll_settings;
CREATE POLICY "Public access payroll_settings"
  ON public.payroll_settings
  FOR ALL
  USING (true)
  WITH CHECK (true);
