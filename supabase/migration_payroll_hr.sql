-- ==============================================================================
-- MIGRATION: MODUL KARYAWAN, BPJS, PPh 21 (TER PP 58/2023), PINJAMAN & SLIP GAJI
-- ==============================================================================

-- 1. TABEL MASTER KARYAWAN
CREATE TABLE IF NOT EXISTS public.employees (
    id TEXT PRIMARY KEY,
    employee_code VARCHAR(50) NOT NULL UNIQUE,
    full_name VARCHAR(255) NOT NULL,
    nik VARCHAR(50),
    npwp VARCHAR(50),
    ptkp_status VARCHAR(20) NOT NULL DEFAULT 'TK/0',
    department VARCHAR(100) DEFAULT 'Operations',
    position VARCHAR(100),
    join_date DATE,
    employment_status VARCHAR(50) DEFAULT 'Tetap',
    bank_name VARCHAR(100),
    bank_account VARCHAR(100),
    bank_account_holder VARCHAR(255),
    base_salary NUMERIC(18, 2) NOT NULL DEFAULT 0,
    fixed_allowances JSONB DEFAULT '[]'::jsonb,
    tax_method VARCHAR(20) NOT NULL DEFAULT 'Gross' CHECK (tax_method IN ('Gross', 'Gross-Up', 'Nett')),
    bpjs_borne_by_company BOOLEAN DEFAULT FALSE,
    ikut_bpjs_kes BOOLEAN DEFAULT TRUE,
    ikut_bpjs_tk BOOLEAN DEFAULT TRUE,
    ikut_jp BOOLEAN DEFAULT TRUE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.employees
ADD COLUMN IF NOT EXISTS bpjs_borne_by_company BOOLEAN DEFAULT FALSE;

-- 2. TABEL PINJAMAN / KASBON KARYAWAN
CREATE TABLE IF NOT EXISTS public.employee_loans (
    id TEXT PRIMARY KEY,
    loan_number VARCHAR(80) NOT NULL UNIQUE,
    employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
    employee_name VARCHAR(255) NOT NULL,
    loan_date DATE NOT NULL,
    principal_amount NUMERIC(18, 2) NOT NULL CHECK (principal_amount > 0),
    tenor_months INT NOT NULL DEFAULT 1 CHECK (tenor_months >= 1),
    monthly_installment NUMERIC(18, 2) NOT NULL CHECK (monthly_installment > 0),
    paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    remaining_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    cash_account_code VARCHAR(30),
    receivable_account_code VARCHAR(30) DEFAULT '1-1004',
    notes TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'Active' CHECK (status IN ('Pending', 'Active', 'Lunas', 'Dibatalkan')),
    journal_entry_id TEXT,
    journal_entry_number VARCHAR(100),
    created_by VARCHAR(150),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. TABEL HEADER PENGGAJIAN BULANAN (PAYROLL RUNS)
CREATE TABLE IF NOT EXISTS public.payroll_runs (
    id TEXT PRIMARY KEY,
    payroll_number VARCHAR(80) NOT NULL UNIQUE,
    period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
    period_year INT NOT NULL,
    payroll_date DATE NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Posted', 'Void')),
    total_gross NUMERIC(18, 2) DEFAULT 0,
    total_bpjs_company NUMERIC(18, 2) DEFAULT 0,
    total_bpjs_employee NUMERIC(18, 2) DEFAULT 0,
    total_pph21 NUMERIC(18, 2) DEFAULT 0,
    total_loan_deduction NUMERIC(18, 2) DEFAULT 0,
    total_other_additions NUMERIC(18, 2) DEFAULT 0,
    total_other_deductions NUMERIC(18, 2) DEFAULT 0,
    total_net_pay NUMERIC(18, 2) DEFAULT 0,
    journal_entry_id TEXT,
    journal_entry_number VARCHAR(100),
    purchase_request_id TEXT,
    purchase_request_number VARCHAR(100),
    notes TEXT,
    created_by VARCHAR(150),
    posted_by VARCHAR(150),
    posted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. TABEL RINCIAN SLIP GAJI PER KARYAWAN
CREATE TABLE IF NOT EXISTS public.payroll_items (
    id TEXT PRIMARY KEY,
    payroll_run_id TEXT NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL,
    employee_code VARCHAR(50),
    employee_name VARCHAR(255) NOT NULL,
    department VARCHAR(100),
    position VARCHAR(100),
    ptkp_status VARCHAR(20),
    tax_method VARCHAR(20),
    base_salary NUMERIC(18, 2) DEFAULT 0,
    allowances NUMERIC(18, 2) DEFAULT 0,
    overtime_bonus NUMERIC(18, 2) DEFAULT 0,
    other_additions NUMERIC(18, 2) DEFAULT 0,
    tax_allowance NUMERIC(18, 2) DEFAULT 0,
    bpjs_kes_company NUMERIC(18, 2) DEFAULT 0,
    bpjs_kes_emp NUMERIC(18, 2) DEFAULT 0,
    bpjs_jht_company NUMERIC(18, 2) DEFAULT 0,
    bpjs_jht_emp NUMERIC(18, 2) DEFAULT 0,
    bpjs_jp_company NUMERIC(18, 2) DEFAULT 0,
    bpjs_jp_emp NUMERIC(18, 2) DEFAULT 0,
    bpjs_jkk NUMERIC(18, 2) DEFAULT 0,
    bpjs_jkm NUMERIC(18, 2) DEFAULT 0,
    gross_income NUMERIC(18, 2) DEFAULT 0,
    pph21_amount NUMERIC(18, 2) DEFAULT 0,
    pph21_category VARCHAR(30),
    loan_deduction NUMERIC(18, 2) DEFAULT 0,
    other_deductions NUMERIC(18, 2) DEFAULT 0,
    net_pay NUMERIC(18, 2) DEFAULT 0,
    notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_employees_code ON public.employees(employee_code);
CREATE INDEX IF NOT EXISTS idx_loans_emp ON public.employee_loans(employee_id);
CREATE INDEX IF NOT EXISTS idx_payroll_period ON public.payroll_runs(period_year, period_month);
CREATE INDEX IF NOT EXISTS idx_payroll_items_run ON public.payroll_items(payroll_run_id);

-- 5. RLS POLICIES
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public all access on employees" ON public.employees;
CREATE POLICY "Allow public all access on employees" ON public.employees FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on employee_loans" ON public.employee_loans;
CREATE POLICY "Allow public all access on employee_loans" ON public.employee_loans FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on payroll_runs" ON public.payroll_runs;
CREATE POLICY "Allow public all access on payroll_runs" ON public.payroll_runs FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public all access on payroll_items" ON public.payroll_items;
CREATE POLICY "Allow public all access on payroll_items" ON public.payroll_items FOR ALL USING (true) WITH CHECK (true);

-- 6. KONFIGURASI PENOMORAN
INSERT INTO public.journal_number_sequences (id, journal_type, prefix, format_pattern, seq_digits) VALUES
('seq-payroll', 'Jurnal Penggajian', 'PAYROLL', '{PREFIX}-{YYYY}{MM}-{SEQ}', 3),
('seq-loan', 'Pinjaman Karyawan', 'LOAN', '{PREFIX}-{YYYY}{MM}-{SEQ}', 3)
ON CONFLICT (journal_type) DO NOTHING;

