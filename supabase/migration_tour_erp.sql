-- ==============================================================================
-- MIGRATION: TRAVEL ERP (TOUR CODE = PROJECT / JOB COSTING ID)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.tours (
  id TEXT PRIMARY KEY,
  tour_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'International',
  destination TEXT,
  departure_date DATE,
  return_date DATE,
  duration_days INT DEFAULT 1,
  quota INT DEFAULT 0,
  min_go INT DEFAULT 0,
  tour_leader TEXT,
  status TEXT DEFAULT 'Draft',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tour_itineraries (
  id TEXT PRIMARY KEY,
  tour_code TEXT NOT NULL REFERENCES public.tours(tour_code) ON UPDATE CASCADE ON DELETE CASCADE,
  days JSONB DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tour_budgets (
  id TEXT PRIMARY KEY,
  tour_code TEXT NOT NULL REFERENCES public.tours(tour_code) ON UPDATE CASCADE ON DELETE CASCADE,
  status TEXT DEFAULT 'Draft',
  pax_count INT DEFAULT 1,
  target_margin_percent NUMERIC DEFAULT 25,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  lines JSONB DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tour_bookings (
  id TEXT PRIMARY KEY,
  booking_number TEXT NOT NULL,
  tour_code TEXT NOT NULL REFERENCES public.tours(tour_code) ON UPDATE CASCADE ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  seats INT DEFAULT 1,
  price_per_pax NUMERIC DEFAULT 0,
  total_amount NUMERIC DEFAULT 0,
  booking_date DATE,
  status TEXT DEFAULT 'Confirmed',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tambahkan relasi tour_code pada tabel transaksi operasional & jurnal
ALTER TABLE public.purchase_requests ADD COLUMN IF NOT EXISTS tour_code TEXT;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS tour_code TEXT;
ALTER TABLE public.journal_entries ADD COLUMN IF NOT EXISTS tour_code TEXT;

CREATE INDEX IF NOT EXISTS idx_pr_tour_code ON public.purchase_requests(tour_code);
CREATE INDEX IF NOT EXISTS idx_si_tour_code ON public.sales_invoices(tour_code);
CREATE INDEX IF NOT EXISTS idx_je_tour_code ON public.journal_entries(tour_code);

ALTER TABLE public.tours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tour_itineraries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tour_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tour_bookings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public access tours" ON public.tours;
CREATE POLICY "Public access tours" ON public.tours FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Public access tour_itineraries" ON public.tour_itineraries;
CREATE POLICY "Public access tour_itineraries" ON public.tour_itineraries FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Public access tour_budgets" ON public.tour_budgets;
CREATE POLICY "Public access tour_budgets" ON public.tour_budgets FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Public access tour_bookings" ON public.tour_bookings;
CREATE POLICY "Public access tour_bookings" ON public.tour_bookings FOR ALL USING (true) WITH CHECK (true);
