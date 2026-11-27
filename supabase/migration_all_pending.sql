-- ==============================================================================
-- GABUNGAN SEMUA MIGRASI SUPABASE YANG BELUM DIJALANKAN (IDEMPOTENT / AMAN DI-RUN ULANG)
-- Jalankan file ini di Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ==============================================================================

-- ==============================================================================
-- BAGIAN 1: PENAMBAHAN KOLOM VENDOR & PURCHASE REQUEST + AUDIT PEMBAYARAN
-- ==============================================================================
ALTER TABLE public.vendors
ADD COLUMN IF NOT EXISTS deposit_balance NUMERIC(15, 2) DEFAULT 0;

ALTER TABLE public.purchase_requests
ADD COLUMN IF NOT EXISTS remaining_payable NUMERIC(15, 2),
ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(15, 2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS payment_history JSONB DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.payment_transactions (
    id VARCHAR(50) PRIMARY KEY DEFAULT 'paytx-' || round(extract(epoch from now())),
    reference_no VARCHAR(100) NOT NULL,
    payment_date DATE NOT NULL,
    vendor_id TEXT REFERENCES public.vendors(id) ON DELETE SET NULL,
    vendor_name VARCHAR(255) NOT NULL,
    pr_numbers TEXT[] DEFAULT '{}',
    payment_method VARCHAR(50) NOT NULL,
    account_code VARCHAR(50),
    account_name VARCHAR(255),
    nominal_pengajuan NUMERIC(15, 2) NOT NULL,
    nominal_pembayaran_aktual NUMERIC(15, 2) NOT NULL,
    deposit_used NUMERIC(15, 2) DEFAULT 0,
    excess_amount NUMERIC(15, 2) DEFAULT 0,
    approved_excess_as_deposit BOOLEAN DEFAULT false,
    selisih NUMERIC(15, 2) DEFAULT 0,
    final_status VARCHAR(50) NOT NULL,
    paid_by VARCHAR(150),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.vendor_deposit_ledger (
    id VARCHAR(50) PRIMARY KEY DEFAULT 'dep-' || round(extract(epoch from now())),
    vendor_id TEXT REFERENCES public.vendors(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    type VARCHAR(10) NOT NULL CHECK (type IN ('IN', 'OUT')),
    amount NUMERIC(15, 2) NOT NULL,
    reference_no VARCHAR(100),
    memo TEXT,
    balance_after NUMERIC(15, 2) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_deposit_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public all access on payment_transactions" ON public.payment_transactions;
CREATE POLICY "Allow public all access on payment_transactions" ON public.payment_transactions FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on vendor_deposit_ledger" ON public.vendor_deposit_ledger;
CREATE POLICY "Allow public all access on vendor_deposit_ledger" ON public.vendor_deposit_ledger FOR ALL USING (true) WITH CHECK (true);


-- ==============================================================================
-- BAGIAN 2: MASTER DATA PRODUK & JASA (PRODUCTS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  barcode TEXT,
  name TEXT NOT NULL,
  description TEXT,
  unit TEXT NOT NULL DEFAULT 'Pcs',
  category TEXT,
  product_type TEXT NOT NULL DEFAULT 'Barang',
  image_url TEXT,
  is_purchased BOOLEAN DEFAULT TRUE,
  purchase_price NUMERIC DEFAULT 0,
  purchase_account_code TEXT,
  purchase_tax_type NUMERIC DEFAULT 0,
  is_sold BOOLEAN DEFAULT FALSE,
  selling_price NUMERIC DEFAULT 0,
  sales_account_code TEXT,
  sales_tax_type NUMERIC DEFAULT 0,
  discount_account_code TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_code ON public.products(code);
CREATE INDEX IF NOT EXISTS idx_products_type ON public.products(product_type);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products(category);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public access for products" ON public.products;
CREATE POLICY "Public access for products" ON public.products FOR ALL USING (true) WITH CHECK (true);

INSERT INTO public.products (
  id, code, barcode, name, description, unit, category, product_type,
  is_purchased, purchase_price, purchase_account_code, purchase_tax_type,
  is_sold, selling_price, sales_account_code, sales_tax_type, discount_account_code, is_active
) VALUES
('prd-1', 'PRD-ATK-001', '899100123001', 'Kertas HVS A4 80gr Sinar Dunia (Rim)', 'Kertas HVS ukuran A4 80 gram kualitas prima untuk printer laser & fotokopi, isi 500 lembar per rim.', 'Rim', 'Alat Tulis Kantor', 'Barang', true, 55000, '6105', 11, false, 0, '4101', 0, '4-40201', true),
('prd-2', 'PRD-IT-002', '899200543002', 'Laptop Dell Vostro Core i7 16GB SSD 512GB', 'Perangkat komputer kerja bisnis Dell Vostro Intel Core i7 13th Gen, RAM 16GB DDR5, SSD 512GB NVMe, Windows 11 Pro.', 'Unit', 'Perangkat IT & Komputer', 'Barang', true, 14500000, '1205', 11, true, 17200000, '4-41100', 11, '4-40201', true),
('prd-3', 'JSA-TAX-003', '', 'Jasa Konsultan Pajak & Audit Laporan Keuangan', 'Jasa asistensi kepatuhan perpajakan bulanan SPT Masa PPh & PPN serta review rekonsiliasi fiskal tahunan.', 'Bulan', 'Jasa Konsultan', 'Jasa', true, 15000000, '6103', 11, true, 20000000, '4101', 11, '4-40201', true),
('prd-4', 'JSA-BLD-004', '', 'Sewa Ruang Kantor & Service Charge Gedung', 'Biaya sewa ruang kantor operasional 250m2 termasuk fasilitas air, AC sentral, dan keamanan gedung.', 'Bulan', 'Sewa Gedung', 'Jasa', true, 40000000, '6102', 11, false, 0, '4101', 0, '4-40201', true),
('prd-5', 'JSA-REN-005', '', 'Pekerjaan Renovasi Partisi & Instalasi Listrik', 'Pekerjaan perbaikan ruangan, partisi kaca tempered 10mm, dan peremajaan instalasi kelistrikan kantor.', 'Paket', 'Pemeliharaan & Renovasi', 'Jasa', true, 22000000, '6107', 1.1, false, 0, '4101', 0, '4-40201', true)
ON CONFLICT (code) DO NOTHING;


-- ==============================================================================
-- BAGIAN 3: PERLUASAN COA & FONDASI AKUNTANSI (JURNAL, PERIODE, AUDIT TRAIL)
-- ==============================================================================
INSERT INTO public.coa (id, code, name, category, sub_category, normal_balance, level, parent_code, balance, is_active) VALUES
('1101', '1101', 'Kas Kecil / Kas Operasional', 'Asset', 'Kas & Bank', 'Debit', 3, '1100', 0, true),
('1102', '1102', 'Bank Operasional Utama', 'Asset', 'Kas & Bank', 'Debit', 3, '1100', 0, true),
('1120', '1120', 'Piutang Usaha (Accounts Receivable)', 'Asset', 'Piutang', 'Debit', 3, '1100', 0, true),
('1130', '1130', 'Persediaan Barang Dagang', 'Asset', 'Persediaan', 'Debit', 3, '1100', 0, true),
('1201', '1201', 'Aset Tetap Peralatan & Server', 'Asset', 'Aset Tetap', 'Debit', 3, '1200', 0, true),
('1601', '1601', 'PPN Masukan (Pajak Masukan)', 'Asset', 'Pajak Dibayar di Muka', 'Debit', 3, '1100', 0, true),
('2101', '2101', 'Utang Usaha (Accounts Payable)', 'Liability', 'Utang Usaha', 'Credit', 3, '2100', 0, true),
('2113', '2113', 'Utang Pajak PPh 23', 'Liability', 'Utang Pajak', 'Credit', 3, '2100', 0, true),
('2115', '2115', 'PPN Keluaran (Pajak Keluaran)', 'Liability', 'Utang Pajak', 'Credit', 3, '2100', 0, true),
('3201', '3201', 'Laba Ditahan (Retained Earnings)', 'Equity', 'Laba Ditahan', 'Credit', 3, '3100', 0, true),
('3901', '3901', 'Ikhtisar Laba Rugi (Income Summary)', 'Equity', 'Ikhtisar Penutup', 'Credit', 3, '3100', 0, true),
('4101', '4101', 'Pendapatan Penjualan / Jasa', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, '4000', 0, true),
('4-40201', '4-40201', 'Diskon & Retur Penjualan', 'Revenue', 'Pengurang Pendapatan', 'Debit', 3, '4000', 0, true),
('6105', '6105', 'Beban Pembelian & Pengadaan Operasional', 'Expense', 'Beban Operasional', 'Debit', 3, '6100', 0, true),
('7101', '7101', 'Pendapatan Lain-lain', 'Other Revenue', 'Pendapatan di Luar Usaha', 'Credit', 3, '7100', 0, true),
('7102', '7102', 'Pendapatan Bunga Bank & Jasa Giro', 'Other Revenue', 'Pendapatan di Luar Usaha', 'Credit', 3, '7100', 0, true),
('8101', '8101', 'Beban Administrasi Bank', 'Other Expense', 'Beban di Luar Usaha', 'Debit', 3, '8100', 0, true),
('8102', '8102', 'Beban Bunga & Keuangan', 'Other Expense', 'Beban Keuangan', 'Debit', 3, '8100', 0, true),
('8103', '8103', 'Beban Lain-lain', 'Other Expense', 'Beban di Luar Usaha', 'Debit', 3, '8100', 0, true)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.accounting_periods (
    id TEXT PRIMARY KEY,
    period_code VARCHAR(10) NOT NULL UNIQUE,
    fiscal_year INT NOT NULL,
    period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
    period_name VARCHAR(50) NOT NULL,
    quarter INT NOT NULL CHECK (quarter BETWEEN 1 AND 4),
    status VARCHAR(20) NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Closed', 'Locked')),
    opened_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    opened_by VARCHAR(150),
    closed_at TIMESTAMP WITH TIME ZONE,
    closed_by VARCHAR(150),
    locked_at TIMESTAMP WITH TIME ZONE,
    locked_by VARCHAR(150),
    reopen_reason TEXT,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accounting_periods_code ON public.accounting_periods(period_code);
CREATE INDEX IF NOT EXISTS idx_accounting_periods_year_month ON public.accounting_periods(fiscal_year, period_month);

INSERT INTO public.accounting_periods (id, period_code, fiscal_year, period_month, period_name, quarter, status, opened_by) VALUES
('per-2026-10', '2026-10', 2026, 10, 'Oktober 2026', 4, 'Open', 'Sistem'),
('per-2026-11', '2026-11', 2026, 11, 'November 2026', 4, 'Open', 'Sistem'),
('per-2026-12', '2026-12', 2026, 12, 'Desember 2026', 4, 'Open', 'Sistem')
ON CONFLICT (period_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.journal_number_sequences (
    id TEXT PRIMARY KEY,
    journal_type VARCHAR(50) NOT NULL UNIQUE,
    prefix VARCHAR(15) NOT NULL,
    format_pattern VARCHAR(50) NOT NULL DEFAULT '{PREFIX}-{YYYY}{MM}-{SEQ}',
    seq_digits INT NOT NULL DEFAULT 4,
    last_number INT NOT NULL DEFAULT 0,
    reset_monthly BOOLEAN DEFAULT TRUE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

INSERT INTO public.journal_number_sequences (id, journal_type, prefix, format_pattern, seq_digits) VALUES
('seq-umum', 'Jurnal Umum', 'GEN', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-penjualan', 'Jurnal Penjualan', 'SAL', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-pembelian', 'Jurnal Pembelian', 'PUR', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-kas-masuk', 'Jurnal Penerimaan Kas', 'CRJ', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-kas-keluar', 'Jurnal Pengeluaran Kas', 'CDJ', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-bank', 'Jurnal Bank', 'BNK', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-penyesuaian', 'Jurnal Penyesuaian', 'ADJ', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-penyusutan', 'Jurnal Penyusutan', 'DEP', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-akrual', 'Jurnal Akrual', 'ACR', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-pembalik', 'Jurnal Pembalik', 'REV', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4),
('seq-penutup', 'Jurnal Penutup', 'CLS', '{PREFIX}-{YYYY}{MM}-{SEQ}', 4)
ON CONFLICT (journal_type) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.coa_default_mappings (
    id TEXT PRIMARY KEY,
    mapping_key VARCHAR(60) NOT NULL UNIQUE,
    label VARCHAR(150) NOT NULL,
    module_group VARCHAR(50) NOT NULL,
    account_code VARCHAR(20) NOT NULL REFERENCES public.coa(code) ON UPDATE CASCADE,
    description TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

INSERT INTO public.coa_default_mappings (id, mapping_key, label, module_group, account_code, description) VALUES
('map-sales', 'default_sales', 'Pendapatan Penjualan Default', 'Penjualan', '4101', 'Akun kredit pendapatan utama saat faktur penjualan diposting'),
('map-sales-disc', 'default_sales_discount', 'Diskon / Retur Penjualan', 'Penjualan', '4-40201', 'Akun debit pengurang pendapatan penjualan'),
('map-ar', 'default_ar', 'Piutang Usaha (Accounts Receivable)', 'Piutang', '1120', 'Akun piutang dagang pelanggan'),
('map-purchase', 'default_purchase_expense', 'Beban Pembelian / Pengadaan Default', 'Pembelian', '6105', 'Akun beban default saat transaksi pembelian'),
('map-ap', 'default_ap', 'Utang Usaha (Accounts Payable)', 'Utang', '2101', 'Akun hutang usaha rekanan/vendor'),
('map-cash', 'default_cash', 'Kas Kecil / Kas Operasional', 'Kas & Bank', '1101', 'Akun kas default untuk transaksi tunai'),
('map-bank', 'default_bank', 'Bank Operasional Utama', 'Kas & Bank', '1102', 'Akun bank default untuk transfer & pelunasan'),
('map-ppn-in', 'default_ppn_masukan', 'PPN Masukan (Input VAT)', 'Pajak', '1601', 'Akun PPN Masukan atas pembelian'),
('map-ppn-out', 'default_ppn_keluaran', 'PPN Keluaran (Output VAT)', 'Pajak', '2115', 'Akun PPN Keluaran atas penjualan'),
('map-pph23', 'default_pph23_payable', 'Utang Pajak PPh 23', 'Pajak', '2113', 'Akun pemotongan PPh 23'),
('map-inventory', 'default_inventory', 'Persediaan Barang Dagang', 'Persediaan', '1130', 'Akun persediaan barang dagang'),
('map-asset', 'default_fixed_asset', 'Aset Tetap Peralatan & Server', 'Aset Tetap', '1201', 'Akun kapitalisasi aset tetap default'),
('map-retained', 'default_retained_earnings', 'Laba Ditahan (Retained Earnings)', 'Ekuitas', '3201', 'Akun tujuan pemindahan laba/rugi saat closing'),
('map-summary', 'default_income_summary', 'Ikhtisar Laba Rugi', 'Closing', '3901', 'Akun penampung sementara saat jurnal penutup')
ON CONFLICT (mapping_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.journal_entries (
    id TEXT PRIMARY KEY,
    entry_number VARCHAR(100) NOT NULL UNIQUE,
    entry_date DATE NOT NULL,
    period_code VARCHAR(10),
    journal_type VARCHAR(50) NOT NULL DEFAULT 'Jurnal Umum',
    source_module VARCHAR(50) NOT NULL DEFAULT 'Manual',
    reference_id TEXT,
    reference_no VARCHAR(100),
    description TEXT NOT NULL,
    vendor_or_customer VARCHAR(255),
    department VARCHAR(100),
    tax_info JSONB DEFAULT '{}'::jsonb,
    document_url TEXT,
    total_debit NUMERIC(18, 2) NOT NULL DEFAULT 0,
    total_credit NUMERIC(18, 2) NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Pending Approval', 'Posted', 'Reversed', 'Void')),
    created_by VARCHAR(150),
    approved_by VARCHAR(150),
    posted_by VARCHAR(150),
    posted_at TIMESTAMP WITH TIME ZONE,
    reversed_from_id TEXT,
    lines JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT chk_journal_balanced CHECK (
        status IN ('Draft', 'Pending Approval') OR (total_debit = total_credit AND total_debit > 0)
    )
);

ALTER TABLE public.journal_entries
ADD COLUMN IF NOT EXISTS period_code VARCHAR(10),
ADD COLUMN IF NOT EXISTS journal_type VARCHAR(50) NOT NULL DEFAULT 'Jurnal Umum',
ADD COLUMN IF NOT EXISTS vendor_or_customer VARCHAR(255),
ADD COLUMN IF NOT EXISTS department VARCHAR(100),
ADD COLUMN IF NOT EXISTS tax_info JSONB DEFAULT '{}'::jsonb,
ADD COLUMN IF NOT EXISTS document_url TEXT,
ADD COLUMN IF NOT EXISTS created_by VARCHAR(150),
ADD COLUMN IF NOT EXISTS approved_by VARCHAR(150),
ADD COLUMN IF NOT EXISTS reversed_from_id TEXT;

CREATE INDEX IF NOT EXISTS idx_journal_entries_date ON public.journal_entries(entry_date);
CREATE INDEX IF NOT EXISTS idx_journal_entries_period ON public.journal_entries(period_code);
CREATE INDEX IF NOT EXISTS idx_journal_entries_type ON public.journal_entries(journal_type);
CREATE INDEX IF NOT EXISTS idx_journal_entries_status ON public.journal_entries(status);
CREATE INDEX IF NOT EXISTS idx_journal_entries_ref ON public.journal_entries(reference_no);

CREATE TABLE IF NOT EXISTS public.journal_lines (
    id TEXT PRIMARY KEY,
    journal_entry_id TEXT NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
    line_no INT NOT NULL DEFAULT 1,
    account_code VARCHAR(20) NOT NULL REFERENCES public.coa(code) ON UPDATE CASCADE,
    account_name VARCHAR(255) NOT NULL,
    description TEXT,
    debit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
    department VARCHAR(100),
    partner_name VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT chk_line_side CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON public.journal_lines(journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON public.journal_lines(account_code);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    user_name VARCHAR(150) NOT NULL,
    action VARCHAR(80) NOT NULL,
    entity_type VARCHAR(80) NOT NULL,
    entity_id TEXT,
    reference_no VARCHAR(100),
    before_data JSONB,
    after_data JSONB,
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_number_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coa_default_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public all access on accounting_periods" ON public.accounting_periods;
CREATE POLICY "Allow public all access on accounting_periods" ON public.accounting_periods FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on journal_number_sequences" ON public.journal_number_sequences;
CREATE POLICY "Allow public all access on journal_number_sequences" ON public.journal_number_sequences FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on coa_default_mappings" ON public.coa_default_mappings;
CREATE POLICY "Allow public all access on coa_default_mappings" ON public.coa_default_mappings FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on journal_entries" ON public.journal_entries;
CREATE POLICY "Allow public all access on journal_entries" ON public.journal_entries FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on journal_lines" ON public.journal_lines;
CREATE POLICY "Allow public all access on journal_lines" ON public.journal_lines FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on audit_logs" ON public.audit_logs;
CREATE POLICY "Allow public all access on audit_logs" ON public.audit_logs FOR ALL USING (true) WITH CHECK (true);


-- ==============================================================================
-- BAGIAN 4: MODUL ASET TETAP (FIXED ASSETS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.asset_categories (
    id TEXT PRIMARY KEY,
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    asset_account_code VARCHAR(20) NOT NULL,
    accum_deprec_account_code VARCHAR(20) NOT NULL,
    deprec_expense_account_code VARCHAR(20) NOT NULL,
    default_deprec_method VARCHAR(50) NOT NULL DEFAULT 'Garis Lurus',
    default_useful_life_years INT NOT NULL DEFAULT 4,
    default_salvage_value_pct NUMERIC(5, 2) DEFAULT 0,
    tax_group VARCHAR(50) NOT NULL DEFAULT 'Kelompok 1',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fixed_assets (
    id TEXT PRIMARY KEY,
    asset_number VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    category_id TEXT REFERENCES public.asset_categories(id) ON DELETE SET NULL,
    category_name VARCHAR(150),
    description TEXT,
    acquisition_date DATE NOT NULL,
    in_service_date DATE NOT NULL,
    location VARCHAR(150) NOT NULL DEFAULT 'Kantor Pusat',
    department VARCHAR(100) NOT NULL DEFAULT 'Operasional',
    custodian VARCHAR(150),
    serial_number VARCHAR(100),
    condition VARCHAR(50) NOT NULL DEFAULT 'Baik',
    vendor_id TEXT REFERENCES public.vendors(id) ON DELETE SET NULL,
    vendor_name VARCHAR(255),
    purchase_invoice_no VARCHAR(100),
    purchase_request_id TEXT REFERENCES public.purchase_requests(id) ON DELETE SET NULL,
    purchase_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
    delivery_cost NUMERIC(18, 2) DEFAULT 0,
    installation_cost NUMERIC(18, 2) DEFAULT 0,
    other_capitalized_cost NUMERIC(18, 2) DEFAULT 0,
    discount_amount NUMERIC(18, 2) DEFAULT 0,
    non_creditable_vat NUMERIC(18, 2) DEFAULT 0,
    acquisition_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
    depreciation_method VARCHAR(50) NOT NULL DEFAULT 'Garis Lurus',
    useful_life_years NUMERIC(5, 2) NOT NULL DEFAULT 4,
    useful_life_months INT NOT NULL DEFAULT 48,
    salvage_value NUMERIC(18, 2) DEFAULT 0,
    depreciation_rate_pct NUMERIC(6, 3) DEFAULT 25.0,
    monthly_depreciation NUMERIC(18, 2) DEFAULT 0,
    accumulated_depreciation NUMERIC(18, 2) DEFAULT 0,
    book_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
    total_estimated_units NUMERIC(18, 2) DEFAULT 0,
    units_produced_to_date NUMERIC(18, 2) DEFAULT 0,
    tax_group VARCHAR(50) NOT NULL DEFAULT 'Kelompok 1',
    tax_depreciation_method VARCHAR(50) NOT NULL DEFAULT 'Garis Lurus',
    tax_useful_life_years INT NOT NULL DEFAULT 4,
    tax_rate_pct NUMERIC(6, 3) DEFAULT 25.0,
    tax_monthly_depreciation NUMERIC(18, 2) DEFAULT 0,
    tax_accumulated_depreciation NUMERIC(18, 2) DEFAULT 0,
    tax_book_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
    status VARCHAR(50) NOT NULL DEFAULT 'Active',
    last_depreciation_date DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.asset_depreciation_schedules (
    id TEXT PRIMARY KEY,
    asset_id TEXT REFERENCES public.fixed_assets(id) ON DELETE CASCADE,
    period_year INT NOT NULL,
    period_month INT NOT NULL,
    period_date DATE NOT NULL,
    schedule_type VARCHAR(20) NOT NULL DEFAULT 'Commercial',
    opening_book_value NUMERIC(18, 2) NOT NULL,
    depreciation_amount NUMERIC(18, 2) NOT NULL,
    accumulated_depreciation NUMERIC(18, 2) NOT NULL,
    closing_book_value NUMERIC(18, 2) NOT NULL,
    is_posted BOOLEAN DEFAULT FALSE,
    journal_entry_id TEXT REFERENCES public.journal_entries(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.asset_depreciation_postings (
    id TEXT PRIMARY KEY,
    posting_number VARCHAR(100) NOT NULL UNIQUE,
    posting_date DATE NOT NULL,
    period_year INT NOT NULL,
    period_month INT NOT NULL,
    total_assets_processed INT NOT NULL DEFAULT 0,
    total_depreciation_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    journal_entry_id TEXT REFERENCES public.journal_entries(id) ON DELETE SET NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Posted',
    posted_by VARCHAR(150),
    posted_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.asset_movements (
    id TEXT PRIMARY KEY,
    movement_number VARCHAR(100) NOT NULL UNIQUE,
    asset_id TEXT REFERENCES public.fixed_assets(id) ON DELETE CASCADE,
    movement_date DATE NOT NULL,
    movement_type VARCHAR(50) NOT NULL,
    previous_location VARCHAR(150),
    previous_department VARCHAR(100),
    previous_custodian VARCHAR(150),
    previous_condition VARCHAR(50),
    previous_useful_life INT,
    previous_salvage_value NUMERIC(18, 2),
    new_location VARCHAR(150),
    new_department VARCHAR(100),
    new_custodian VARCHAR(150),
    new_condition VARCHAR(50),
    new_useful_life INT,
    new_salvage_value NUMERIC(18, 2),
    reason TEXT NOT NULL,
    performed_by VARCHAR(150),
    approved_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.asset_disposals (
    id TEXT PRIMARY KEY,
    disposal_number VARCHAR(100) NOT NULL UNIQUE,
    asset_id TEXT REFERENCES public.fixed_assets(id) ON DELETE CASCADE,
    asset_number VARCHAR(50) NOT NULL,
    asset_name VARCHAR(255) NOT NULL,
    disposal_date DATE NOT NULL,
    disposal_type VARCHAR(50) NOT NULL,
    acquisition_cost NUMERIC(18, 2) NOT NULL,
    accumulated_depreciation NUMERIC(18, 2) NOT NULL,
    book_value_at_disposal NUMERIC(18, 2) NOT NULL,
    selling_price NUMERIC(18, 2) DEFAULT 0,
    disposal_expenses NUMERIC(18, 2) DEFAULT 0,
    net_proceeds NUMERIC(18, 2) DEFAULT 0,
    gain_or_loss NUMERIC(18, 2) NOT NULL,
    buyer_info VARCHAR(255),
    payment_account_code VARCHAR(20),
    journal_entry_id TEXT REFERENCES public.journal_entries(id) ON DELETE SET NULL,
    notes TEXT,
    disposed_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.asset_audit_logs (
    id TEXT PRIMARY KEY,
    asset_id TEXT,
    asset_number VARCHAR(50),
    action VARCHAR(50) NOT NULL,
    performed_by VARCHAR(150),
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    details JSONB DEFAULT '{}'::jsonb,
    ip_address VARCHAR(50)
);

ALTER TABLE public.asset_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_depreciation_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_depreciation_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_disposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public all access on asset_categories" ON public.asset_categories;
CREATE POLICY "Allow public all access on asset_categories" ON public.asset_categories FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on fixed_assets" ON public.fixed_assets;
CREATE POLICY "Allow public all access on fixed_assets" ON public.fixed_assets FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on asset_depreciation_schedules" ON public.asset_depreciation_schedules;
CREATE POLICY "Allow public all access on asset_depreciation_schedules" ON public.asset_depreciation_schedules FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on asset_depreciation_postings" ON public.asset_depreciation_postings;
CREATE POLICY "Allow public all access on asset_depreciation_postings" ON public.asset_depreciation_postings FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on asset_movements" ON public.asset_movements;
CREATE POLICY "Allow public all access on asset_movements" ON public.asset_movements FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on asset_disposals" ON public.asset_disposals;
CREATE POLICY "Allow public all access on asset_disposals" ON public.asset_disposals FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on asset_audit_logs" ON public.asset_audit_logs;
CREATE POLICY "Allow public all access on asset_audit_logs" ON public.asset_audit_logs FOR ALL USING (true) WITH CHECK (true);


-- ==============================================================================
-- BAGIAN 5: MODUL TRANSAKSI & DOKUMEN (DOKUMEN, PENJUALAN, BIAYA, KAS/BANK)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.documents (
    id TEXT PRIMARY KEY,
    doc_number VARCHAR(100) NOT NULL,
    doc_type VARCHAR(60) NOT NULL,
    category VARCHAR(60) NOT NULL,
    doc_date DATE NOT NULL,
    partner_name VARCHAR(255),
    partner_npwp VARCHAR(50),
    description TEXT,
    dpp_amount NUMERIC(18, 2) DEFAULT 0,
    ppn_amount NUMERIC(18, 2) DEFAULT 0,
    pph_amount NUMERIC(18, 2) DEFAULT 0,
    total_amount NUMERIC(18, 2) DEFAULT 0,
    payment_info TEXT,
    file_name VARCHAR(255),
    file_type VARCHAR(50),
    file_size INT DEFAULT 0,
    file_data_url TEXT,
    ocr_extracted BOOLEAN DEFAULT FALSE,
    ocr_confirmed BOOLEAN DEFAULT FALSE,
    validation_status VARCHAR(40) DEFAULT 'Valid',
    validation_notes TEXT,
    journal_entry_id TEXT REFERENCES public.journal_entries(id) ON DELETE SET NULL,
    journal_entry_number VARCHAR(100),
    account_code VARCHAR(20),
    version INT DEFAULT 1,
    retention_until DATE,
    is_locked BOOLEAN DEFAULT FALSE,
    uploaded_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_number ON public.documents(doc_number);
CREATE INDEX IF NOT EXISTS idx_documents_date ON public.documents(doc_date);
CREATE INDEX IF NOT EXISTS idx_documents_category ON public.documents(category);

CREATE TABLE IF NOT EXISTS public.customers (
    id TEXT PRIMARY KEY,
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    npwp VARCHAR(50),
    email VARCHAR(150),
    phone VARCHAR(50),
    address TEXT,
    payment_term VARCHAR(50) DEFAULT 'Net 30',
    status VARCHAR(20) DEFAULT 'Aktif',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sales_invoices (
    id TEXT PRIMARY KEY,
    invoice_number VARCHAR(80) NOT NULL UNIQUE,
    invoice_date DATE NOT NULL,
    due_date DATE,
    customer_id TEXT REFERENCES public.customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(255) NOT NULL,
    title VARCHAR(255) NOT NULL,
    department VARCHAR(100) DEFAULT 'Marketing & Sales',
    subtotal NUMERIC(18, 2) DEFAULT 0,
    discount NUMERIC(18, 2) DEFAULT 0,
    dpp NUMERIC(18, 2) DEFAULT 0,
    ppn_rate NUMERIC(5, 2) DEFAULT 11,
    ppn_amount NUMERIC(18, 2) DEFAULT 0,
    total_amount NUMERIC(18, 2) DEFAULT 0,
    paid_amount NUMERIC(18, 2) DEFAULT 0,
    remaining_amount NUMERIC(18, 2) DEFAULT 0,
    status VARCHAR(30) DEFAULT 'Draft',
    ar_account_code VARCHAR(20) DEFAULT '1120',
    sales_account_code VARCHAR(20) DEFAULT '4101',
    items JSONB DEFAULT '[]'::jsonb,
    payment_history JSONB DEFAULT '[]'::jsonb,
    journal_entry_id TEXT,
    journal_entry_number VARCHAR(100),
    created_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.operational_expenses (
    id TEXT PRIMARY KEY,
    expense_number VARCHAR(80) NOT NULL UNIQUE,
    expense_date DATE NOT NULL,
    category VARCHAR(100) NOT NULL,
    department VARCHAR(100) DEFAULT 'Operations',
    payee_name VARCHAR(255),
    description TEXT NOT NULL,
    expense_account_code VARCHAR(20) NOT NULL,
    expense_account_name VARCHAR(255),
    payment_account_code VARCHAR(20) NOT NULL,
    payment_account_name VARCHAR(255),
    dpp_amount NUMERIC(18, 2) DEFAULT 0,
    ppn_amount NUMERIC(18, 2) DEFAULT 0,
    total_amount NUMERIC(18, 2) DEFAULT 0,
    reference_no VARCHAR(100),
    status VARCHAR(30) DEFAULT 'Draft',
    journal_entry_id TEXT,
    journal_entry_number VARCHAR(100),
    created_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cash_bank_transactions (
    id TEXT PRIMARY KEY,
    tx_number VARCHAR(80) NOT NULL UNIQUE,
    tx_date DATE NOT NULL,
    tx_type VARCHAR(30) NOT NULL,
    cash_account_code VARCHAR(20) NOT NULL,
    cash_account_name VARCHAR(255),
    contra_account_code VARCHAR(20) NOT NULL,
    contra_account_name VARCHAR(255),
    partner_name VARCHAR(255),
    reference_no VARCHAR(100),
    description TEXT NOT NULL,
    amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    is_reconciled BOOLEAN DEFAULT FALSE,
    reconciled_at TIMESTAMP WITH TIME ZONE,
    reconciled_by VARCHAR(150),
    bank_statement_ref VARCHAR(100),
    status VARCHAR(30) DEFAULT 'Posted',
    journal_entry_id TEXT,
    journal_entry_number VARCHAR(100),
    created_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_bank_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public all access on documents" ON public.documents;
CREATE POLICY "Allow public all access on documents" ON public.documents FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on customers" ON public.customers;
CREATE POLICY "Allow public all access on customers" ON public.customers FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on sales_invoices" ON public.sales_invoices;
CREATE POLICY "Allow public all access on sales_invoices" ON public.sales_invoices FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on operational_expenses" ON public.operational_expenses;
CREATE POLICY "Allow public all access on operational_expenses" ON public.operational_expenses FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on cash_bank_transactions" ON public.cash_bank_transactions;
CREATE POLICY "Allow public all access on cash_bank_transactions" ON public.cash_bank_transactions FOR ALL USING (true) WITH CHECK (true);


-- ==============================================================================
-- BAGIAN 6: ATOMIC POSTING RPC FUNCTION
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.post_journal_entry_atomic(
    p_entry JSONB,
    p_lines JSONB,
    p_user_name TEXT DEFAULT 'Sistem'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_id TEXT;
    v_entry_date DATE;
    v_period_code VARCHAR(10);
    v_period_status VARCHAR(20);
    v_total_debit NUMERIC(18, 2) := 0;
    v_total_credit NUMERIC(18, 2) := 0;
    v_line JSONB;
    v_idx INT := 0;
    v_coa_exists INT;
BEGIN
    v_id := COALESCE(p_entry->>'id', 'je-' || extract(epoch from now())::bigint::text);
    v_entry_date := (p_entry->>'entry_date')::DATE;
    v_period_code := COALESCE(NULLIF(p_entry->>'period_code', ''), to_char(v_entry_date, 'YYYY-MM'));

    SELECT status INTO v_period_status
    FROM public.accounting_periods
    WHERE period_code = v_period_code;

    IF v_period_status IS NOT NULL AND v_period_status IN ('Closed', 'Locked') THEN
        RAISE EXCEPTION 'Periode akuntansi % sudah berstatus %. Posting ditolak.', v_period_code, v_period_status;
    END IF;

    IF jsonb_array_length(p_lines) < 2 THEN
        RAISE EXCEPTION 'Jurnal wajib memiliki minimal 2 baris (Debit dan Kredit).';
    END IF;

    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
    LOOP
        v_total_debit := v_total_debit + COALESCE((v_line->>'debit')::NUMERIC, 0);
        v_total_credit := v_total_credit + COALESCE((v_line->>'credit')::NUMERIC, 0);

        SELECT COUNT(*) INTO v_coa_exists FROM public.coa WHERE code = v_line->>'accountCode';
        IF v_coa_exists = 0 THEN
            RAISE EXCEPTION 'Kode akun COA % tidak ditemukan di master COA.', v_line->>'accountCode';
        END IF;
    END LOOP;

    IF v_total_debit <= 0 OR v_total_debit <> v_total_credit THEN
        RAISE EXCEPTION 'Jurnal tidak seimbang! Total Debit (%) != Total Kredit (%).', v_total_debit, v_total_credit;
    END IF;

    INSERT INTO public.journal_entries (
        id, entry_number, entry_date, period_code, journal_type, source_module,
        reference_id, reference_no, description, vendor_or_customer, department,
        tax_info, document_url, total_debit, total_credit, status,
        created_by, approved_by, posted_by, posted_at, reversed_from_id, lines
    ) VALUES (
        v_id,
        p_entry->>'entry_number',
        v_entry_date,
        v_period_code,
        COALESCE(p_entry->>'journal_type', 'Jurnal Umum'),
        COALESCE(p_entry->>'source_module', 'Manual'),
        p_entry->>'reference_id',
        p_entry->>'reference_no',
        p_entry->>'description',
        p_entry->>'vendor_or_customer',
        p_entry->>'department',
        COALESCE(p_entry->'tax_info', '{}'::jsonb),
        p_entry->>'document_url',
        v_total_debit,
        v_total_credit,
        'Posted',
        COALESCE(p_entry->>'created_by', p_user_name),
        COALESCE(p_entry->>'approved_by', p_user_name),
        p_user_name,
        NOW(),
        p_entry->>'reversed_from_id',
        p_lines
    )
    ON CONFLICT (id) DO UPDATE SET
        entry_date = EXCLUDED.entry_date,
        period_code = EXCLUDED.period_code,
        journal_type = EXCLUDED.journal_type,
        description = EXCLUDED.description,
        total_debit = EXCLUDED.total_debit,
        total_credit = EXCLUDED.total_credit,
        status = 'Posted',
        posted_by = EXCLUDED.posted_by,
        posted_at = NOW(),
        lines = EXCLUDED.lines,
        updated_at = NOW();

    DELETE FROM public.journal_lines WHERE journal_entry_id = v_id;

    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
    LOOP
        v_idx := v_idx + 1;
        INSERT INTO public.journal_lines (
            id, journal_entry_id, line_no, account_code, account_name,
            description, debit, credit, department, partner_name
        ) VALUES (
            v_id || '-L' || v_idx,
            v_id,
            v_idx,
            v_line->>'accountCode',
            COALESCE(v_line->>'accountName', ''),
            COALESCE(v_line->>'description', p_entry->>'description'),
            COALESCE((v_line->>'debit')::NUMERIC, 0),
            COALESCE((v_line->>'credit')::NUMERIC, 0),
            p_entry->>'department',
            p_entry->>'vendor_or_customer'
        );
    END LOOP;

    INSERT INTO public.audit_logs (
        id, user_name, action, entity_type, entity_id, reference_no, after_data, reason
    ) VALUES (
        'aud-' || extract(epoch from now())::bigint::text || '-' || floor(random()*1000)::int,
        p_user_name,
        'POST_JOURNAL',
        'journal_entries',
        v_id,
        p_entry->>'entry_number',
        jsonb_build_object('total_debit', v_total_debit, 'total_credit', v_total_credit, 'period_code', v_period_code),
        'Posting jurnal double entry'
    );

    RETURN jsonb_build_object('success', true, 'id', v_id, 'total_debit', v_total_debit, 'total_credit', v_total_credit);
END;
$$;

