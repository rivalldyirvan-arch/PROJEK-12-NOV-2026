-- ==============================================================================
-- MIGRATION: TABEL PENGATURAN APLIKASI TERPUSAT (TEMPLATE DOKUMEN, DLL.)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.app_settings (
    id TEXT PRIMARY KEY,
    setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by VARCHAR(150),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public all access on app_settings" ON public.app_settings;
CREATE POLICY "Allow public all access on app_settings" ON public.app_settings FOR ALL USING (true) WITH CHECK (true);

