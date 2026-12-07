-- ==============================================================================
-- MIGRATION: BERSIHKAN COA LAMA & GANTI DENGAN COA BARU (57 AKUN)
-- Aman terhadap Foreign Key constraint pada coa_default_mappings & journal_lines.
-- Jalankan seluruh skrip ini di SQL Editor Supabase.
-- ==============================================================================

BEGIN;

-- 1. Masukkan seluruh 57 akun COA baru terlebih dahulu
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
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  sub_category = EXCLUDED.sub_category,
  normal_balance = EXCLUDED.normal_balance,
  is_active = true;

-- 2. Alihkan referensi di coa_default_mappings ke kode COA baru
UPDATE public.coa_default_mappings SET account_code = '4-1001' WHERE mapping_key = 'default_sales';
UPDATE public.coa_default_mappings SET account_code = '4-1100' WHERE mapping_key = 'default_sales_discount';
UPDATE public.coa_default_mappings SET account_code = '1-1003' WHERE mapping_key = 'default_ar';
UPDATE public.coa_default_mappings SET account_code = '6-1006' WHERE mapping_key = 'default_purchase_expense';
UPDATE public.coa_default_mappings SET account_code = '2-1001' WHERE mapping_key = 'default_ap';
UPDATE public.coa_default_mappings SET account_code = '1-1001' WHERE mapping_key = 'default_cash';
UPDATE public.coa_default_mappings SET account_code = '1-1002' WHERE mapping_key = 'default_bank';
UPDATE public.coa_default_mappings SET account_code = '1-1007' WHERE mapping_key = 'default_ppn_masukan';
UPDATE public.coa_default_mappings SET account_code = '2-1006' WHERE mapping_key = 'default_ppn_keluaran';
UPDATE public.coa_default_mappings SET account_code = '2-1011' WHERE mapping_key = 'default_pph23_payable';
UPDATE public.coa_default_mappings SET account_code = '1-1006' WHERE mapping_key = 'default_inventory';
UPDATE public.coa_default_mappings SET account_code = '1-1501' WHERE mapping_key = 'default_fixed_asset';
UPDATE public.coa_default_mappings SET account_code = '3-1003' WHERE mapping_key IN ('default_retained_earnings', 'default_income_summary');

-- 3. Alihkan referensi di journal_lines (jika ada data jurnal lama) ke kode COA baru
UPDATE public.journal_lines SET account_code = '1-1001' WHERE account_code IN ('1101', '1104');
UPDATE public.journal_lines SET account_code = '1-1002' WHERE account_code IN ('1102', '1103');
UPDATE public.journal_lines SET account_code = '1-1003' WHERE account_code = '1120';
UPDATE public.journal_lines SET account_code = '1-1006' WHERE account_code = '1130';
UPDATE public.journal_lines SET account_code = '1-1005' WHERE account_code = '1140';
UPDATE public.journal_lines SET account_code = '1-1009' WHERE account_code = '1151';
UPDATE public.journal_lines SET account_code = '1-1010' WHERE account_code = '1152';
UPDATE public.journal_lines SET account_code = '1-1007' WHERE account_code IN ('1150', '1153', '1601');
UPDATE public.journal_lines SET account_code = '1-1501' WHERE account_code IN ('1201', '1205');
UPDATE public.journal_lines SET account_code = '1-1503' WHERE account_code = '1202';
UPDATE public.journal_lines SET account_code = '2-1001' WHERE account_code = '2101';
UPDATE public.journal_lines SET account_code = '2-1004' WHERE account_code = '2102';
UPDATE public.journal_lines SET account_code = '2-1010' WHERE account_code = '2111';
UPDATE public.journal_lines SET account_code = '2-1011' WHERE account_code = '2113';
UPDATE public.journal_lines SET account_code = '2-1006' WHERE account_code IN ('2112', '2114', '2115', '2116');
UPDATE public.journal_lines SET account_code = '3-1001' WHERE account_code = '3101';
UPDATE public.journal_lines SET account_code = '3-1003' WHERE account_code IN ('3201', '3901');
UPDATE public.journal_lines SET account_code = '4-1011' WHERE account_code IN ('4101', '4102', '4-41100');
UPDATE public.journal_lines SET account_code = '4-1100' WHERE account_code = '4-40201';
UPDATE public.journal_lines SET account_code = '5-1009' WHERE account_code IN ('5101', '5102');
UPDATE public.journal_lines SET account_code = '6-1001' WHERE account_code = '6101';
UPDATE public.journal_lines SET account_code = '6-1002' WHERE account_code = '6102';
UPDATE public.journal_lines SET account_code = '6-1010' WHERE account_code = '6103';
UPDATE public.journal_lines SET account_code = '6-1008' WHERE account_code = '6104';
UPDATE public.journal_lines SET account_code = '6-1006' WHERE account_code = '6105';
UPDATE public.journal_lines SET account_code = '6-1003' WHERE account_code = '6106';
UPDATE public.journal_lines SET account_code = '6-1009' WHERE account_code = '6107';

-- 4. Perbarui relasi COA pada Master Produk bawaan
UPDATE public.products SET purchase_account_code = '6-1006' WHERE purchase_account_code = '6105';
UPDATE public.products SET purchase_account_code = '1-1501' WHERE purchase_account_code = '1205';
UPDATE public.products SET purchase_account_code = '6-1010' WHERE purchase_account_code = '6103';
UPDATE public.products SET purchase_account_code = '6-1002' WHERE purchase_account_code = '6102';
UPDATE public.products SET purchase_account_code = '6-1009' WHERE purchase_account_code = '6107';
UPDATE public.products SET sales_account_code = '4-1011' WHERE sales_account_code IN ('4101', '4-41100');
UPDATE public.products SET discount_account_code = '4-1100' WHERE discount_account_code = '4-40201';

-- 5. Hapus seluruh akun COA lama yang tidak ada di daftar 57 akun baru
DELETE FROM public.coa
WHERE code NOT IN (
  '1-1001','1-1002','1-1003','1-1004','1-1005','1-1006','1-1007','1-1008','1-1009','1-1010',
  '1-1501','1-1502','1-1503','1-1504',
  '2-1001','2-1010','2-1011','2-1003','2-1004','2-1005','2-1006','2-1501',
  '3-1001','3-1002','3-1003',
  '4-1001','4-1002','4-1003','4-1004','4-1005','4-1006','4-1007','4-1008','4-1011','4-1100',
  '5-1001','5-1002','5-1003','5-1004','5-1005','5-1006','5-1007','5-1008','5-1009',
  '6-1001','6-1002','6-1003','6-1004','6-1005','6-1006','6-1007','6-1008','6-1009','6-1010',
  '7-1001','7-1002','7-1003'
);

COMMIT;
