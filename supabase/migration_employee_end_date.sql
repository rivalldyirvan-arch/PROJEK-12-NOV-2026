-- ==============================================================================
-- MIGRATION: TAMBAH TANGGAL BERAKHIR KERJA (end_date) PADA TABEL EMPLOYEES
-- Aman dijalankan berulang kali (idempotent).
-- ==============================================================================

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS end_date DATE;
