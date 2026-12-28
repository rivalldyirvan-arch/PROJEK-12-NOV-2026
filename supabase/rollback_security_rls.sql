-- ==============================================================================
-- ROLLBACK TAHAP 3 (SEC-01) — HANYA UNTUK DARURAT MAINTENANCE LOKAL/STAGING
-- JANGAN gunakan di produksi permanen karena membuka akses anon!
-- ==============================================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('CREATE POLICY "Allow authenticated fallback %I" ON public.%I FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)', r.tablename, r.tablename);
  END LOOP;
END $$;

