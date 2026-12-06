-- ==============================================================================
-- SISTEM KEUANGAN & PAJAK PERUSAHAAN (INDONESIA)
-- SKEMA SUPABASE: COA, VENDOR, PENGAJUAN PEMBELIAN, PPH 21/22/23/25/4(2)
-- ==============================================================================

-- 1. EXTENSION
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. TABEL: CHART OF ACCOUNTS (COA)
CREATE TABLE IF NOT EXISTS public.coa (
    id TEXT PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(50) NOT NULL, -- Asset, Liability, Equity, Revenue, Expense
    sub_category VARCHAR(100),
    normal_balance VARCHAR(10) NOT NULL CHECK (normal_balance IN ('Debit', 'Credit')),
    level INT DEFAULT 3,
    parent_code VARCHAR(20),
    balance NUMERIC(18, 2) DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. TABEL: MASTER SUPPLIER / VENDOR
CREATE TABLE IF NOT EXISTS public.vendors (
    id TEXT PRIMARY KEY,
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(20) NOT NULL CHECK (type IN ('Badan', 'Orang Pribadi')),
    category VARCHAR(100) NOT NULL,
    npwp VARCHAR(50),
    has_npwp BOOLEAN DEFAULT TRUE,
    address TEXT,
    city VARCHAR(100),
    pic_name VARCHAR(150),
    pic_email VARCHAR(150),
    pic_phone VARCHAR(50),
    bank_name VARCHAR(100),
    bank_account VARCHAR(100),
    bank_account_holder VARCHAR(150),
    payment_term VARCHAR(50) DEFAULT 'Net 30',
    status VARCHAR(20) DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. TABEL: PENGAJUAN PEMBELIAN (PURCHASE REQUESTS)
CREATE TABLE IF NOT EXISTS public.purchase_requests (
    id TEXT PRIMARY KEY,
    request_number VARCHAR(50) NOT NULL UNIQUE,
    request_date DATE NOT NULL,
    due_date DATE,
    requester_name VARCHAR(150) NOT NULL,
    department VARCHAR(100) NOT NULL,
    vendor_id TEXT REFERENCES public.vendors(id) ON DELETE SET NULL,
    vendor_name VARCHAR(255) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    subtotal NUMERIC(18, 2) DEFAULT 0,
    discount NUMERIC(18, 2) DEFAULT 0,
    dpp NUMERIC(18, 2) DEFAULT 0,
    ppn_rate NUMERIC(5, 2) DEFAULT 11,
    ppn_amount NUMERIC(18, 2) DEFAULT 0,
    pph_type VARCHAR(20) DEFAULT 'Non-PPh',
    pph_rate NUMERIC(5, 2) DEFAULT 0,
    pph_amount NUMERIC(18, 2) DEFAULT 0,
    total_payable NUMERIC(18, 2) DEFAULT 0,
    grand_total NUMERIC(18, 2) DEFAULT 0,
    status VARCHAR(50) DEFAULT 'Draft',
    approval_date TIMESTAMP WITH TIME ZONE,
    approved_by VARCHAR(150),
    coa_debit_account VARCHAR(20),
    coa_credit_account VARCHAR(20),
    items JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. TABEL: TRANSAKSI & PEMOTONGAN PAJAK (TAX RECORDS: PPH 21, 22, 23, 25, 4(2))
CREATE TABLE IF NOT EXISTS public.tax_records (
    id TEXT PRIMARY KEY,
    tax_type VARCHAR(20) NOT NULL, -- PPh 21, PPh 22, PPh 23, PPh 25, PPh 4(2)
    tax_period_month INT NOT NULL CHECK (tax_period_month BETWEEN 1 AND 12),
    tax_period_year INT NOT NULL,
    transaction_date DATE NOT NULL,
    reference_no VARCHAR(100),
    source_module VARCHAR(100) DEFAULT 'Pembelian',
    vendor_id TEXT REFERENCES public.vendors(id) ON DELETE SET NULL,
    taxpayer_name VARCHAR(255) NOT NULL,
    taxpayer_npwp VARCHAR(50),
    has_npwp BOOLEAN DEFAULT TRUE,
    tax_object_code VARCHAR(50),
    tax_object_description TEXT,
    gross_amount NUMERIC(18, 2) DEFAULT 0,
    dpp_amount NUMERIC(18, 2) DEFAULT 0,
    tax_rate NUMERIC(5, 2) DEFAULT 0,
    tax_amount NUMERIC(18, 2) DEFAULT 0,
    billing_id VARCHAR(50),
    ntpn VARCHAR(50),
    payment_date DATE,
    status VARCHAR(50) DEFAULT 'Draft / Belum Disetor',
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES (Full Access for Internal Web Finance)
-- ==============================================================================
ALTER TABLE public.coa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public all access on coa" ON public.coa FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all access on vendors" ON public.vendors FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all access on purchase_requests" ON public.purchase_requests FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all access on tax_records" ON public.tax_records FOR ALL USING (true) WITH CHECK (true);

-- ==============================================================================
-- SEED DATA (DATA AWAL LENGKAP)
-- ==============================================================================

-- COA Seed
INSERT INTO public.coa (id, code, name, category, sub_category, normal_balance, level, balance, is_active) VALUES
('1-1001', '1-1001', 'Kas', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1002', '1-1002', 'Bank', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1003', '1-1003', 'Piutang Usaha (Customer)', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1004', '1-1004', 'Piutang Karyawan', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1005', '1-1005', 'Uang Muka Supplier/Vendor', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1006', '1-1006', 'Perlengkapan Kantor', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1007', '1-1007', 'Biaya Dibayar Dimuka', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1008', '1-1008', 'Pajak Dibayar Dimuka - PPh 21', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1009', '1-1009', 'Pajak Dibayar Dimuka - PPh 23', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1010', '1-1010', 'Pajak Dibayar Dimuka - PPh 25', 'Asset', 'Aset Lancar', 'Debit', 3, 0, true),
('1-1501', '1-1501', 'Peralatan Kantor', 'Asset', 'Aset Tetap', 'Debit', 3, 0, true),
('1-1502', '1-1502', 'Akumulasi Penyusutan Peralatan', 'Asset', 'Aset Tetap', 'Credit', 3, 0, true),
('1-1503', '1-1503', 'Kendaraan Operasional', 'Asset', 'Aset Tetap', 'Debit', 3, 0, true),
('1-1504', '1-1504', 'Akumulasi Penyusutan Kendaraan', 'Asset', 'Aset Tetap', 'Credit', 3, 0, true),
('2-1001', '2-1001', 'Hutang Usaha (Vendor)', 'Liability', 'Liabilitas Jangka Pendek', 'Credit', 3, 0, true),
('2-1010', '2-1010', 'Hutang Pajak PPh 21', 'Liability', 'Liabilitas Jangka Pendek', 'Credit', 3, 0, true),
('2-1011', '2-1011', 'Hutang Pajak PPh 23', 'Liability', 'Liabilitas Jangka Pendek', 'Credit', 3, 0, true),
('2-1003', '2-1003', 'Uang Muka Customer (Pendapatan Diterima Dimuka)', 'Liability', 'Liabilitas Jangka Pendek', 'Credit', 3, 0, true),
('2-1004', '2-1004', 'Hutang Gaji', 'Liability', 'Liabilitas Jangka Pendek', 'Credit', 3, 0, true),
('2-1005', '2-1005', 'Biaya Masih Harus Dibayar', 'Liability', 'Liabilitas Jangka Pendek', 'Credit', 3, 0, true),
('2-1006', '2-1006', 'Hutang Lain-lain', 'Liability', 'Liabilitas Jangka Pendek', 'Credit', 3, 0, true),
('2-1501', '2-1501', 'Hutang Bank Jangka Panjang', 'Liability', 'Liabilitas Jangka Panjang', 'Credit', 3, 0, true),
('3-1001', '3-1001', 'Modal Pemilik', 'Equity', 'Modal', 'Credit', 3, 0, true),
('3-1002', '3-1002', 'Prive Pemilik', 'Equity', 'Modal', 'Debit', 3, 0, true),
('3-1003', '3-1003', 'Laba Ditahan', 'Equity', 'Modal', 'Credit', 3, 0, true),
('4-1001', '4-1001', 'Pendapatan Tiket (Ticketing)', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1002', '4-1002', 'Pendapatan Sewa Kendaraan', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1003', '4-1003', 'Pendapatan Hotel/Akomodasi (Retail)', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1004', '4-1004', 'Pendapatan Catering/F&B Service', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1005', '4-1005', 'Pendapatan Paket Tour', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1006', '4-1006', 'Pendapatan MICE', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1007', '4-1007', 'Pendapatan Jasa Pengurusan Visa', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1008', '4-1008', 'Pendapatan Asuransi perjalan', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1011', '4-1011', 'Pendapatan Lain-lain', 'Revenue', 'Pendapatan Usaha', 'Credit', 3, 0, true),
('4-1100', '4-1100', 'Diskon Penjualan', 'Revenue', 'Pengurang Pendapatan', 'Debit', 3, 0, true),
('5-1001', '5-1001', 'HPP Tiket (Ticketing)', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1002', '5-1002', 'HPP Sewa Kendaraan', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1003', '5-1003', 'HPP Hotel/Akomodasi (Retail)', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1004', '5-1004', 'HPP Catering/F&B Service', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1005', '5-1005', 'HPP Paket Tour', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1006', '5-1006', 'HPP MICE', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1007', '5-1007', 'HPP Jasa Pengurusan Visa', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1008', '5-1008', 'HPP Asuransi perjalan', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('5-1009', '5-1009', 'Beban HPP Lain - lain', 'COGS', 'Beban Pokok Penjualan (HPP)', 'Debit', 3, 0, true),
('6-1001', '6-1001', 'Beban Gaji & Tunjangan', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1002', '6-1002', 'Beban Sewa Kantor', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1003', '6-1003', 'Beban Listrik, Air & Internet', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1004', '6-1004', 'Beban Marketing, Entertain & Promosi', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1005', '6-1005', 'Beban Komisi Agen/Reseller', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1006', '6-1006', 'Beban ATK & Percetakan', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1007', '6-1007', 'Beban Penyusutan', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1008', '6-1008', 'Beban Transportasi & Perjalanan Dinas', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1009', '6-1009', 'Beban Lain-lain Operasional', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('6-1010', '6-1010', 'Beban Jasa Administrasi dan keuangan', 'Expense', 'Beban Operasional', 'Debit', 3, 0, true),
('7-1001', '7-1001', 'Pendapatan Bunga Bank', 'Other Revenue', 'Pendapatan & Beban Lain-lain', 'Credit', 3, 0, true),
('7-1002', '7-1002', 'Beban Administrasi Bank', 'Other Expense', 'Pendapatan & Beban Lain-lain', 'Debit', 3, 0, true),
('7-1003', '7-1003', 'Beban Pajak Penghasilan', 'Other Expense', 'Pendapatan & Beban Lain-lain', 'Debit', 3, 0, true)
ON CONFLICT (id) DO NOTHING;

-- Vendors Seed
INSERT INTO public.vendors (id, code, name, type, category, npwp, has_npwp, address, city, pic_name, pic_email, pic_phone, bank_name, bank_account, bank_account_holder, payment_term, status, notes) VALUES
('vnd-1', 'VND-001', 'PT Cloud Hosting Nusantara', 'Badan', 'IT & Software', '01.345.678.9-012.000', true, 'Cyber 2 Tower Lt. 18', 'Jakarta Selatan', 'Dimas Wicaksono', 'billing@cloudhosting.co.id', '0812-8877-6655', 'BCA', '542-019-2811', 'PT Cloud Hosting Nusantara', 'Net 30', 'Aktif', 'Penyedia server cloud AWS & hosting.'),
('vnd-2', 'VND-002', 'Kantor Konsultan Pajak & Hukum Hendra & Rekan', 'Badan', 'Konsultan & Jasa Profesional', '02.987.654.3-045.000', true, 'Gedung Menara Batavia Lt. 12', 'Jakarta Pusat', 'Hendra Setiawan, SE., BKP.', 'contact@hendra-tax.com', '0813-1122-3344', 'Bank Mandiri', '122-00-9988776-5', 'KKP Hendra & Rekan', 'Net 14', 'Aktif', 'Konsultan pajak, review e-Bupot & audit.'),
('vnd-3', 'VND-003', 'PT Graha Properti Indonesia', 'Badan', 'Sewa & Gedung', '03.456.789.0-078.000', true, 'Jl. Jenderal Sudirman Kav. 52-53', 'Jakarta Selatan', 'Jessica Suryanto', 'leasing@grahaproperti.co.id', '021-5259988', 'BCA', '001-987-6543', 'PT Graha Properti Indonesia', 'Net 14', 'Aktif', 'Pengelola gedung sewa ruang kantor (PPh 4 ayat 2).'),
('vnd-4', 'VND-004', 'Ir. Bambang Pamungkas, ST (Tenaga Ahli Arsitek)', 'Orang Pribadi', 'Konsultan & Jasa Profesional', '07.654.321.0-011.000', true, 'Jl. Kemang Timur No. 45', 'Jakarta Selatan', 'Ir. Bambang Pamungkas', 'bambang.architect@gmail.com', '0816-7788-9900', 'Bank BNI', '034-567-8901', 'Bambang Pamungkas', 'Cash', 'Aktif', 'Tenaga ahli perancang layout interior kantor.'),
('vnd-5', 'VND-005', 'CV Sentosa Perkasa Konstruksi', 'Badan', 'Konstruksi & Renovasi', '04.123.456.7-089.000', true, 'Jl. Daan Mogot KM 12 No. 8', 'Jakarta Barat', 'Rudi Hartono', 'sentosa.konstruksi@gmail.com', '0857-3344-5566', 'Bank BRI', '0339-01-002938-50-1', 'CV Sentosa Perkasa Konstruksi', 'Net 30', 'Aktif', 'Pelaksana konstruksi kualifikasi kecil (PPh 4(2) 1.75%).')
ON CONFLICT (id) DO NOTHING;



-- ==============================================================================
-- 6. TABEL: ROLES / PERAN PENGGUNA
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.app_roles (
    id TEXT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    permissions JSONB DEFAULT '[]'::jsonb,
    is_system BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ==============================================================================
-- 7. TABEL: MASTER USER (AUTHENTICATION & USER MANAGEMENT)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.app_users (
    id TEXT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL,
    department VARCHAR(100),
    phone VARCHAR(50),
    is_active BOOLEAN DEFAULT TRUE,
    last_login TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- RLS Policies
ALTER TABLE public.app_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public all access on app_roles" ON public.app_roles FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all access on app_users" ON public.app_users FOR ALL USING (true) WITH CHECK (true);

-- Seed Roles
INSERT INTO public.app_roles (id, name, description, permissions, is_system) VALUES
('role-admin', 'Admin', 'Super Administrator dengan hak akses penuh termasuk kelola user & role', '["manage_users", "manage_roles", "manage_coa", "manage_vendors", "create_purchase", "approve_purchase", "pay_purchase", "manage_taxes", "view_reports"]'::jsonb, true),
('role-finance', 'Finance & Accounting', 'Manajer / Staf Keuangan untuk kelola COA, Vendor, Approval & Pembayaran Lunas', '["manage_coa", "manage_vendors", "create_purchase", "approve_purchase", "pay_purchase", "manage_taxes", "view_reports"]'::jsonb, true),
('role-tax', 'Tax Officer', 'Petugas Pajak khusus pemotongan PPh 21/22/23/25/4(2), ID Billing & NTPN', '["manage_vendors", "manage_taxes", "view_reports"]'::jsonb, true),
('role-manager', 'Manager', 'Pimpinan unit untuk otorisasi dan persetujuan (approval) pengajuan pembelian', '["create_purchase", "approve_purchase", "view_reports"]'::jsonb, true),
('role-staff', 'Staff / Requester', 'Staf operasional yang mengajukan pembelian dan pengadaan kebutuhan kantor', '["create_purchase", "view_reports"]'::jsonb, true)
ON CONFLICT (id) DO NOTHING;

-- Seed Users
INSERT INTO public.app_users (id, email, password, full_name, role, department, phone, is_active) VALUES
('usr-1', 'admin@perusahaan.com', 'admin123', 'Irvan Kholik (Super Admin)', 'Admin', 'Executive & IT', '0812-9988-7766', true),
('usr-2', 'finance@perusahaan.com', 'finance123', 'Siti Rahmawati, SE., Ak.', 'Finance & Accounting', 'Finance & Accounting', '0813-1122-3344', true),
('usr-3', 'tax@perusahaan.com', 'tax123', 'Budi Santoso, BKP', 'Tax Officer', 'Taxation & Compliance', '0815-5566-7788', true),
('usr-4', 'manager@perusahaan.com', 'manager123', 'Irfan Hakim (Direktur Operasional)', 'Manager', 'Operations', '0817-4433-2211', true),
('usr-5', 'staff@perusahaan.com', 'staff123', 'Ahmad Fauzi (IT Staff)', 'Staff / Requester', 'IT & Infrastructure', '0819-0011-2233', true)
ON CONFLICT (id) DO NOTHING;
