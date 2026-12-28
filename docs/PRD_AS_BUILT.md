# PRD As-Built & Rencana Perubahan — Finance & Tax Core (Travel ERP)

> **Status Dokumen:** As-Built + Rencana Perubahan (menunggu persetujuan sebelum implementasi kode).  
> **Tanggal Pembaruan:** 21 Desember 2026  
> **Prinsip Penyusunan:** Bagian As-Built hanya mencerminkan fakta yang terverifikasi di kode sumber, migrasi SQL, dan berkas pengujian. Hal yang belum ditetapkan atau belum memiliki arahan konsultan ditandai eksplisit sebagai **`perlu konfirmasi bisnis`** atau **`perlu konfirmasi pajak`**.

---

## 1. Tujuan dan Ruang Lingkup

### 1.1 Tujuan Sistem
Aplikasi **Finance & Tax Core (Travel ERP)** adalah sistem ERP keuangan, perpajakan, penggajian, dan operasional Tour & Travel berbasis web (`React 19 + Vite 8 + Tailwind CSS 3 + Supabase Cloud + Vercel Serverless`). Sistem menerapkan prinsip **Single Source of Truth**:
- Setiap transaksi operasional yang disetujui/diposting membentuk **Jurnal Umum** otomatis yang seimbang (`Total Debit = Total Kredit`).
- Saldo **COA**, **Buku Besar (General Ledger)**, **Neraca Saldo (Trial Balance)**, **Laba Rugi**, **Neraca**, dan **Laporan Arus Kas** dihitung langsung dari Jurnal Umum.
- Pembatalan transaksi yang telah diposting dilakukan melalui **Reversal / Void** (bukan *hard delete*) disertai jejak audit (*audit trail*).

### 1.2 Ruang Lingkup Modul Aktif (As-Built)
1. **Master Data & Konfigurasi:** COA (Akun), Daftar Supplier/Vendor/Customer, Daftar Produk & Jasa, Pengaturan Pajak & COA, Pengaturan BPJS & COA Payroll, Template Dokumen (Invoice Penjualan & Kop), Tampilan & Personalisasi (Design Studio, 10 tema), Master User & Role.
2. **Travel ERP:** Master Tour, Itinerary, Budget Costing Multi-Currency (`Per Pax`, `Per Room`, `Sharing`, `Fixed Cost`), Booking Peserta, Commercial Pricing & Approval Diskon, Proforma Invoice, Tour Completed & Pengakuan Pendapatan, Tour Closing, dan 8 Laporan Profitabilitas Tour.
3. **Penjualan & Piutang:** Faktur Penjualan multi-produk (termasuk *Gross-Up Service Fee*), Billing Summary (`BS-YYYYMM-NNN`), Penerimaan Bayaran (2 langkah), Laporan Penjualan & Margin Retail/FIT.
4. **Pengajuan & Pembelian (Purchase Request):** PR dengan alur persetujuan dan pemisahan tugas (*Segregation of Duties*), alokasi HPP ke Tour Code / Invoice Retail-FIT (1-to-1 / 1-to-N), Pengiriman Bayaran Vendor (2 langkah).
5. **Karyawan, BPJS, PPh 21 & Payroll:** Master Karyawan, Pinjaman Karyawan, perhitungan BPJS Kesehatan/TK & PPh 21 (TER PP 58/2023 & Rekonsiliasi Pasal 17 PMK 168/2023), Posting Payroll 3 jurnal terpisah (`-GAJI`, `-BPJS`, `-PPH21`), serta `PR-PAYROLL` kolektif.
6. **Kas/Bank, Biaya Operasional & Aset Tetap:** Transaksi Kas & Bank, Biaya Operasional, Master Aset Tetap, Jadwal & Posting Penyusutan, Mutasi, dan Disposal Aset Tetap.
7. **Akuntansi & Pelaporan:** Jurnal Umum & Periode, Reversal 2-arah, Jurnal Penyesuaian & Closing, Kunci Periode, Buku Besar, Neraca Saldo, Laba Rugi, Neraca, Arus Kas, serta Validasi Sistem (10 Tes).
8. **Perpajakan & Arsip:** Rekap Pajak PPh & PPN (PPh 21/22/23/25/4(2) & PPN Masukan/Keluaran), Kalkulator Pajak DJP, Manajemen Dokumen & Arsip (bucket privat `erp-documents`).
9. **AI Agent ERP:** Asisten AI berbasis Vercel Serverless `/api/ai-agent` dengan model `gemini-2.5-flash` (termasuk OCR gambar nota/dokumen).

### 1.3 Di Luar Ruang Lingkup Saat Ini
- Integrasi langsung API DJP / e-Faktur / CoreTax — **`perlu konfirmasi bisnis`**.
- Rekonsiliasi mutasi rekening bank otomatis (*bank feed* / Open Banking) — **`perlu konfirmasi bisnis`**.
- Modul absensi/kehadiran otomatis & cuti karyawan — **`perlu konfirmasi bisnis`**.
- Pengiriman email/WhatsApp otomatis invoice & slip gaji — **`perlu konfirmasi bisnis`**.

---

## 2. Role dan Matriks Permission Saat Ini (As-Built)

Sumber: `src/lib/initialUsers.js`, `supabase/migration_security_auth_rbac.sql`, `supabase/migration_security_rls.sql`.

| Kode Permission | Admin | Finance & Accounting | Tax Officer | Manager | Staff / Requester |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `manage_users` | ✅ | — | — | — | — |
| `manage_roles` | ✅ | — | — | — | — |
| `manage_coa` | ✅ | ✅ | — | — | — |
| `manage_vendors` | ✅ | ✅ | ✅ | — | — |
| `create_purchase` | ✅ | ✅ | — | ✅ | ✅ |
| `approve_purchase` | ✅ | ✅ | — | ✅ | — |
| `pay_purchase` | ✅ | ✅ | — | — | — |
| `manage_sales` | ✅ | ✅ | — | — | — |
| `manage_payroll` | ✅ | ✅ | — | — | — |
| `manage_taxes` | ✅ | ✅ | ✅ | — | — |
| `manage_documents` | ✅ | ✅ | — | — | — |
| `view_finance` *(domain)* | ✅ | ✅ | ✅ | ✅ | — |
| `view_payroll` *(domain)* | ✅ | ✅ | — | — | — |
| `view_audit` *(domain)* | ✅ | — | — | — | — |
| `view_pii` *(domain)* | ✅ | ✅ | — | — | — |
| `view_reports` *(ringkasan)* | ✅ | ✅ | ✅ | ✅ | ✅ |

> Role disimpan di tabel `public.user_roles` dan diperiksa di server via `current_user_role()`, `is_admin()`, dan `has_permission(TEXT)`. Pemisahan tugas PR ditegakkan trigger `enforce_purchase_separation_of_duties` (termasuk Admin).

---

## 3. Alur Proses per Modul & Status (As-Built)

| Modul | Status | Aktor / Mekanisme Server |
| :--- | :--- | :--- |
| **Travel ERP & Booking** | `Draft` → `Active` → `Completed` → `Closed`; Booking `Confirmed` → `Approved/SO` → `Completed` → `Closed` | `Booking Confirmed` & `Proforma Invoice` non-jurnal. Pengakuan pendapatan saat `Tour Completed` (saat ini **bruto/Principal**). |
| **Penjualan & Piutang** | `Draft`, `Menunggu Persetujuan`, `Belum Dibayar`, `Dibayar Sebagian`, `Lunas`, `Jatuh Tempo`, `Dibatalkan` | `manage_sales`; perubahan status via `trg_guard_status_via_rpc` + `change_sales_invoice_status`. |
| **Pembelian & PR** | `Draft` → `Menunggu Persetujuan` → `Disetujui - Belum Dibayar` → `Dibayar Sebagian` → `Lunas`, atau `Ditolak` | Approval via `approve_purchase_request` (SoD aktif). `Ditolak` tidak dihapus permanen; jurnal direversal. |
| **Pembayaran 2 Langkah** | `Posted` / `Voided` | Tulis langsung ditutup RLS; wajib `create_payment_atomic` & `void_payment_atomic`. |
| **HR, BPJS & Payroll** | Karyawan aktif/non-aktif; Payroll `Posted` / `Voided` | Posting via `post_payroll_run_atomic` (3 jurnal `-GAJI`, `-BPJS`, `-PPH21` + `PR-PAYROLL`). |
| **Jurnal Umum & Periode** | Jurnal `Posted`/`Reversed`; Periode `Open`/`Closed`/`Locked` | Tulis langsung ditutup RLS; posting via `post_journal_entry_atomic`; tutup periode via `close_accounting_period_atomic`. |
| **Pajak & Dokumen** | `tax_records`; bucket privat `erp-documents` | `manage_taxes` & `manage_documents`. |

---

## 4. Model Data dan Relasi (As-Built)

Total di `supabase/*.sql`: **41 tabel** di skema `public`, **17 fungsi/RPC**, dan **0 SQL view**:
- **RBAC & Audit (4):** `app_roles`, `app_users`, `user_roles`, `audit_logs`
- **Master & Pengaturan (7):** `coa`, `coa_default_mappings`, `app_settings`, `vendors`, `customers`, `products`, `documents`
- **Travel ERP (4):** `tours`, `tour_itineraries`, `tour_budgets`, `tour_bookings`
- **Penjualan (2):** `sales_invoices`, `billing_summaries`
- **Pembelian (2):** `purchase_requests`, `vendor_deposit_ledger`
- **Pembayaran (3):** `payments`, `payment_transactions`, `payment_allocations`
- **Kas/Bank & Biaya (2):** `cash_bank_transactions`, `operational_expenses`
- **Akuntansi (4):** `journal_entries`, `journal_lines`, `journal_number_sequences`, `accounting_periods`
- **Pajak (1):** `tax_records`
- **HR & Payroll (5):** `employees`, `employee_loans`, `payroll_settings`, `payroll_runs`, `payroll_items`
- **Aset Tetap (7):** `fixed_assets`, `asset_categories`, `asset_depreciation_schedules`, `asset_depreciation_postings`, `asset_movements`, `asset_disposals`, `asset_audit_logs`

---

## 5. Klarifikasi As-Built dengan Bukti File & Baris (A.1 – A.7)

### A.1 Penegakan `view_pii` di Server & Daftar Tabel PII
- **Keterbatasan:** PostgreSQL RLS bekerja pada level **baris (row-level)**, bukan level kolom. Jadi `view_pii` **tidak menyembunyikan kolom tertentu** (seperti `nik`, `npwp`, `bank_account`) bila role tersebut tetap punya izin `SELECT` pada tabel melalui OR-condition policy lain.
- **Tabel yang memuat kolom sensitif / PII:**
  - `public.vendors`: `npwp` (`schema.sql:32`), `bank_account` (`schema.sql:40`), `bank_account_holder` (`schema.sql:41`). **Siapa yang bisa `SELECT`:** `manage_vendors` OR `create_purchase` OR `view_finance` (`supabase/migration_security_rls.sql:252-253`). *(Catatan risiko: `Staff` punya `create_purchase`, sehingga secara teknis dapat membaca seluruh kolom `vendors` termasuk rekening & NPWP.)*
  - `public.customers`: `npwp` (`migration_transactions_documents.sql:49`, `migration_all_pending.sql:555`). **Siapa yang bisa `SELECT`:** `manage_sales` OR `manage_vendors` OR `view_pii` (`supabase/migration_security_rls.sql:259-260`).
  - `public.employees`: `nik` (`migration_payroll_hr.sql:10`), `npwp` (`migration_payroll_hr.sql:11`), `bank_account` (`migration_payroll_hr.sql:18`), `bank_account_holder` (`migration_payroll_hr.sql:19`). **Siapa yang bisa `SELECT`:** dibatasi pada policy `rls_employees_select` (`supabase/migration_security_rls.sql:81`).
  - `public.sales_invoices`: `partner_npwp` (`migration_transactions_documents.sql:14`, `migration_all_pending.sql:521`).
  - `public.tax_records`: `taxpayer_npwp` (`schema.sql:92`).
  - `public.tour_bookings` (data klien): **Siapa yang bisa `SELECT`:** `manage_sales` OR `view_finance` OR `view_pii` (`supabase/migration_security_rls.sql:307-308`).
  - `public.documents`: **Siapa yang bisa `SELECT`:** `manage_documents` OR `view_finance` OR `view_audit` (`supabase/migration_security_rls.sql:333-334`). *(Catatan: dokumen KTP/paspor ikut terbaca metadatanya oleh `view_finance`/`view_audit` selama tidak dipisah tabel/view atau kategori.)*
- **Implikasi rencana:** Perlu pemisahan kolom PII ke tabel khusus atau SQL View tersaring dengan `security_invoker = true` (atau RPC masked) agar `view_pii` benar-benar efektif di server.

### A.2 Edit Dokumen Terposting, Perubahan Nomor, & Penomoran Atomik
- **Apakah edit invoice/PR/jurnal terposting memakai reversal + repost atau update in-place?**
  - **Void Sales Invoice:** memanggil `reverseJournalEntry` lalu `saveSalesInvoice(voidedInv, { postNow: false })` (`src/lib/databaseService.js:3992, 4007`).
  - **Edit Sales Invoice / Jurnal:** `saveSalesInvoice` mendukung penulisan ulang/update baris (`src/lib/databaseService.js:3611, 3916`); `reverseJournalEntry` digunakan untuk pembatalan/reversal (`src/lib/databaseService.js:2064, 2279, 5053, 5994`). *Jurnal terposting dilindungi di DB oleh trigger `trg_guard_journal_and_period` pada periode `Closed/Locked`.*
- **Constraint `UNIQUE` di database:** Ya, ada pada hampir semua nomor dokumen utama:
  - `coa.code` (`schema.sql:12`), `vendors.code` (`schema.sql:28`), `purchase_requests.request_number` (`schema.sql:52`), `products.code` (`migration_add_products.sql:7`), `customers.code` (`migration_transactions_documents.sql:47`), `sales_invoices.invoice_number` (`migration_transactions_documents.sql:61`), `operational_expenses.expense_number` (`migration_transactions_documents.sql:91`), `cash_bank_transactions.tx_number` (`migration_transactions_documents.sql:115`), `journal_entries.entry_number` (`migration_accounting_core.sql:106`, `migration_add_fixed_assets.sql:9`), `fixed_assets.asset_number` (`migration_add_fixed_assets.sql:45`), `accounting_periods.period_code` (`migration_accounting_core.sql:21`).
- **Apakah penomoran atomik di database?**
  - Tabel `journal_number_sequences` sudah ada (`migration_accounting_core.sql:50-61`), **tetapi** di dalam RPC `post_journal_entry_atomic` dan `create_payment_atomic` (`supabase/migration_security_rpc.sql:94-101, 278`), `entry_number` masih **dikirim dari client** (`p_entry->>'entry_number'`) alih-alih di-generate atomik via `UPDATE ... RETURNING` di dalam RPC. *(Jurnal pembalik di `void_payment_atomic` dibentuk di server sebagai `'REV-' || v_orig_je.entry_number`, baris `530`.)*
  - Nomor pinjaman (`LOAN-YYYYMM-NNN`), payroll (`PAYROLL-YYYYMM-NNN`), dan billing summary (`BS-YYYYMM-NNN`) saat ini dihitung di client berdasarkan daftar lokal/hasil query + dijaga constraint `UNIQUE` saat simpan (`src/lib/databaseService.js:5465, 5693`, `src/lib/billingSummaryService.js:35-40`).

### A.3 Hak Posting Jurnal Manual, Void Pembayaran, Tutup & Buka Periode
Berdasarkan `supabase/migration_security_rpc.sql`:
- **Posting Jurnal (`post_journal_entry_atomic`, baris 27–52):** `manage_coa` OR `pay_purchase` OR `manage_sales`. **Belum ada permission terpisah `post_manual_journal`.**
- **Void Pembayaran (`void_payment_atomic`, baris 482–506):** `pay_purchase` OR `manage_sales`. **Belum ada permission terpisah `void_payment`.**
- **Tutup Periode (`close_accounting_period_atomic`, baris 729–747):** `manage_coa`. **Belum ada permission terpisah `close_period`.**
- **Buka Kembali Periode (`reopen_period`):** **tidak ditemukan RPC `reopen` di `supabase/migration_security_rpc.sql`**.

### A.4 Data yang Tampil di Dashboard untuk Role Staff
- `src/App.jsx:295-304` meneruskan seluruh prop ke `<Dashboard>`: `coaList`, `vendorList`, `purchaseRequests`, `taxRecords`, `journalEntries`.
- `src/pages/Dashboard.jsx:64-102` menghitung `buildIncomeStatement`, `buildBalanceSheet`, `buildTrialBalance`, `postedJournalCount`, `draftJournalCount`, `pendingApprovalCount`, `pendingRequests`, `approvedRequests`, dan `unpaidRequests` langsung dari state tersebut.
- **Perlindungan aktual saat ini:** untuk role `Staff` (yang tidak memiliki `view_finance`), RLS memblokir `SELECT` ke `journal_entries`, `journal_lines`, `tax_records`, dll., sehingga di produksi/staging dengan RLS aktif tabel-tabel keuangan akan kembali kosong bagi `Staff`. Namun **di komponen UI `Dashboard.jsx` sendiri belum ada pemisahan tampilan khusus role `Staff`**, sehingga widget Laba Rugi/Neraca/Neraca Saldo tetap di-render dengan nilai Rp 0.

### A.5 Data yang Dikirim ke Gemini & Sifat Read-Only AI Agent
- **Data yang dikirim (`src/lib/erpAiAgentService.js:102-215`, `buildErpLiveSnapshot`):**
  - Ringkasan agregat COA, Neraca Saldo, Laba Rugi, jumlah jurnal tidak seimbang.
  - Ringkasan `salesInvoices` belum lunas termasuk **`invoiceNumber`, `customerName`, `dueDate`, `total`, `paid`, `remaining`, `isOverdue`** (baris 149–158).
  - Ringkasan PR pending/belum dibayar, booking tour (`confirmedBookings`, `totalTourBookingValue`, `pendingDiscountBookings`), jumlah karyawan aktif, payroll terakhir, total sisa pinjaman karyawan, saldo PPN Masukan/Keluaran.
  - **Tidak mengirim** `nik`, `npwp`, `bank_account`, atau file dokumen mentah pada `buildErpLiveSnapshot`. *(Pada fitur OCR, gambar nota dikirim ke `/api/ai-agent` dengan batas 4 MB, allowlist JPEG/PNG/WebP.)*
- **Apakah agen hanya membaca?** **Ya, read-only.** `api/ai-agent.js` tidak memiliki akses tulis ke database Supabase.
- **Catatan risiko keamanan di client:** `src/components/ErpAiAgentDrawer.jsx:29-33, 284, 301, 369-370` masih menyimpan opsi `customApiKey` di `localStorage` (`erp_ai_agent_gemini_key_v1`) dan *fallback* pemanggilan langsung ke `generativelanguage.googleapis.com` untuk dev localhost. Sebaiknya dihapus/dinonaktifkan pada build produksi.

### A.6 Waktu Pengakuan HPP vs Pendapatan & Biaya Dibayar di Muka
- **Pengakuan Pendapatan Tour (`src/lib/travelWorkflowService.js:1014-1075`):** diakui **bruto** (`contractValue`) saat `Tour Completed` (Dr `2-1003`, Cr `4-1005`).
- **Pengakuan HPP Tour (`src/lib/travelWorkflowService.js:1170-1213`):** `actualHpp` dihitung dari **transaksi PR/pembelian aktual yang valid** (`pr.dpp || pr.subtotal`), bukan dari estimasi budget, dan diakui pada saat PR disetujui (**sebelum** atau bersamaan dengan tour berlangsung, tidak ditangguhkan sampai `Tour Completed`).
- **Biaya Dibayar di Muka (Prepaid Cost Tour):** Belum ditemukan mekanisme otomatis penangguhan biaya supplier tour ke akun *Biaya Dibayar di Muka* lalu dibebankan bersamaan saat `Tour Completed` (*matching principle*). Yang ada saat ini hanya akun `PPh Dibayar Dimuka` pada pemotongan pajak penjualan (`src/lib/databaseService.js:3663-3681, 3777`).

### A.7 Backup: 24 vs 41 Tabel & Dampak RLS
- **Jumlah tabel:** Skema SQL memiliki **41 tabel**, sedangkan `scripts/backup-supabase.mjs:23-30` saat ini hanya mendaftarkan **24 tabel** (kurang **17 tabel**: `app_settings`, `asset_audit_logs`, `asset_categories`, `asset_depreciation_postings`, `asset_depreciation_schedules`, `asset_disposals`, `asset_movements`, `audit_logs`, `cash_bank_transactions`, `journal_lines`, `journal_number_sequences`, `operational_expenses`, `payment_transactions`, `payroll_settings`, `user_roles`, `vendor_deposit_ledger`, `documents`).
- **Dampak setelah RLS aktif:** `scripts/backup-supabase.mjs:16-17, 32` masih menggunakan `VITE_SUPABASE_ANON_KEY`. Setelah RLS ketat aktif di produksi, `anon` **ditolak pada semua tabel**, sehingga backup akan menghasilkan file JSON kosong (`0 baris`). Skrip wajib diubah memakai `SUPABASE_SERVICE_ROLE_KEY` (khusus CLI server/CI, bukan `VITE_`) dan mengenkripsi output.

---

## 6. Rencana Perubahan yang Diusulkan (B.1 – B.9 — Belum Diterapkan)

> **Aturan umum untuk setiap poin B.1–B.9:** Setiap tabel/RPC baru wajib dilengkapi **RLS per role**, **tanpa tulis langsung dari client**, **RPC atomik (`SECURITY DEFINER SET search_path = public`)**, **aktor dari `auth.uid()`**, **audit log via `log_audit_event`**, **kunci periode (`assert_period_open`)**, dan **tes live**.

### B.1 Model Pendapatan `Agen` / `Principal` & Pengakuan Neto
- Tambah kolom `revenue_model` (`Agen`/`Principal`) & `supplier_payable_account_code` di `public.products`; snapshot `revenue_model`, `supplier_portion_amount`, `agency_fee_amount` di `sales_invoices` & `tour_bookings`.
- Model `Agen`: porsi hak supplier dicatat sebagai **Titipan/Hutang Supplier**; hanya **fee/komisi** yang diakui sebagai Pendapatan saat `Tour Completed`.
- Model `Principal`: nilai kontrak penuh sebagai Pendapatan dan biaya supplier diakui dengan opsi *matching* melalui *Biaya Dibayar di Muka Tour* sampai `Tour Completed`.
- Perlakuan PPN bruto vs fee: **`perlu konfirmasi pajak`**.

### B.2 Role Baru, Permission Granular, Dual Control Rekening Vendor & Approval Payroll
- Tambah **3 role baru**: `Sales / Reservasi`, `Operasional / Tour Leader`, `Auditor` (read-only + `view_audit` + `view_finance` tanpa izin tulis).
- Tambah **6 permission baru**: `post_manual_journal`, `void_payment`, `close_period`, `reopen_period`, `approve_refund`, `export_data`.
- **Persetujuan Perubahan Rekening Vendor:** tabel `vendor_bank_change_requests` + RPC atomik; perubahan `bank_account` / `bank_account_holder` tidak langsung aktif sebelum disetujui approver berbeda (**SoD**).
- **Persetujuan Sebelum Posting Payroll:** status `Menunggu Persetujuan Payroll` sebelum `post_payroll_run_atomic` dapat dijalankan oleh role/orang berbeda (**SoD**).
- **Penomoran Atomik Server:** pindahkan generasi `entry_number`, `invoice_number`, `request_number`, dll. ke RPC server menggunakan `UPDATE ... RETURNING` pada `journal_number_sequences` / tabel sekuens dokumen.
- **Masking PII Server:** buat SQL View/RPC tersaring (`security_invoker = true`) untuk kolom sensitif (`nik`, `npwp`, `bank_account`) sehingga `view_pii` benar-benar ditegakkan di server.

### B.3 Tabel Kurs, Penguncian Kurs & Selisih Kurs Terealisasi
- Tabel `exchange_rates`: `currency_code`, `rate_date`, `rate_source`, `rate_type`, `rate_to_idr`, `tax_rate_to_idr` (kurs pajak terpisah), `input_by_user_id`, audit log via RPC.
- Kunci `exchange_rate_snapshot` & `tax_exchange_rate_snapshot` di `sales_invoices` / `purchase_requests` saat terbit.
- RPC pembayaran menghitung & menjurnal otomatis **Selisih Kurs Terealisasi** (`fx_gain_realized` / `fx_loss_realized`).

### B.4 Jadwal Termin Fleksibel per Booking, DP Minimum & Pengingat
- Tabel `booking_payment_schedules` (nominal & tanggal bebas per booking) dan `payment_term_settings` (default jatuh tempo **7 hari** dari invoice terbit, `min_dp_percent` / `min_dp_amount` terkonfigurasi, `settlement_cutoff_days_before_departure`, jadwal pengingat).
- DP di bawah minimum wajib melalui RPC `approve_below_min_dp` oleh **Manager**.
- Penanda otomatis `Overdue` / **`Perlu Tindak Lanjut`** dan pencatatan waktu pengingat.

### B.5 Modul Pembatalan, Credit Note & Refund (SoD 3 Orang)
- Tabel: `cancellation_policy_versions`, `cancellation_policy_rules` (berversi per rentang hari mulai `H-30`), `cancellation_approval_thresholds`, `booking_cancellations` (`Diajukan`, `Disetujui`, `Refund Dibayar`, `Selesai`, `Ditolak`), `credit_notes` (`CN-YYYYMM-NNN`), `supplier_cancellation_settlements`.
- Aturan biaya: `policy_fee_amount >= supplier_nonrefundable_amount` kecuali ada *override* yang disetujui dengan alasan wajib.
- **SoD 3 orang berbeda di server:** **Sales** mengajukan → **Manager** menyetujui (di atas ambang nominal wajib **Admin**) → **Finance** membayar refund.
- Jurnal otomatis atomik: balik Uang Muka tanpa *double counting*, Pendapatan Biaya Pembatalan, Hutang Refund, Kas/Bank, serta sisi supplier (Refund Supplier & Biaya Non-Refundable).
- Void memakai jurnal pembalik; tunduk pada kunci periode.
- Cetak A4: **Surat Konfirmasi Pembatalan** & **Credit Note** (non-Nota Retur Faktur Pajak — **`perlu konfirmasi pajak`**).

### B.6 Kepatuhan UU PDP & Retensi Dokumen
- Form booking: pemberitahuan privasi + kotak persetujuan eksplisit (`consent_given`, `consent_version`, `consent_at`).
- Tabel: `retention_policies` (per jenis dokumen; default dokumen identitas **6 bulan** setelah tour selesai, dapat dikonfigurasi), `retention_deletion_logs`, `data_subject_requests` (akses, koreksi, hapus), `document_access_logs` (*append-only* setiap lihat/unduh dokumen identitas).
- Job penghapusan terjadwal untuk file Storage privat yang melewati masa retensi (kecuali *legal hold* / DSR aktif).
- Penyusunan `docs/SOP_INSIDEN_DATA_PRIBADI.md` untuk penanganan & pelaporan insiden **3×24 jam**.

### B.7 Laporan Keuangan & Operasional Baru
1. **Aging Piutang & Hutang** (0–30, 31–60, 61–90, >90 hari).
2. **Rekonsiliasi Bank** (impor mutasi CSV, pencocokan ke `cash_bank_transactions`, daftar item menggantung).
3. **Outstanding per Booking** (total kontrak, DP/termin terbayar, sisa tagihan, status jatuh tempo).
4. **Saldo Uang Muka Pelanggan & Titipan Supplier** (rekonsiliasi sub-ledger ke akun `2-1003` dan hutang titipan).
5. **Laba Rugi per Segmen** (Tour Group, Retail/FIT, Visa, Tiket, Agen vs Principal).
6. **Laporan Arus Kas (Direct/Indirect yang benar)** — mengklasifikasikan Operasional, Investasi, dan Pendanaan dengan validasi terhadap perubahan saldo Kas/Bank Neraca.

### B.8 Konfigurasi Pajak, PTKP, TER & Batas BPJS Bertanggal Berlaku
- Tabel: `tax_rule_versions` (`effective_from`, `effective_to`, `revenue_model`, `rate_percent`, `dpp_multiplier`, `is_creditable`, `coa_account_code`, `legal_reference`) dan `payroll_regulatory_versions` (PTKP, tabel TER A/B/C, cap BPJS Kesehatan & JP, tarif JKK/JKM/JHT).
- Hilangkan seluruh angka tarif statis di kode secara bertahap. Seluruh perlakuan pajak ditandai **`perlu konfirmasi pajak`**.

### B.9 Backup Lengkap (41 Tabel), Terenkripsi & Uji Restore
- Perbarui `scripts/backup-supabase.mjs` agar mencakup **41 tabel** (termasuk `journal_lines`, `audit_logs`, `user_roles`, `documents`, `payroll_settings`, dll.) + metadata Storage `erp-documents`.
- Gunakan `SUPABASE_SERVICE_ROLE_KEY` (server/CI only), enkripsi output AES-256-GCM sebelum disimpan ke penyimpanan *off-site*.
- Tambahkan skrip & prosedur **uji restore** berkala ke database terisolasi (`restore-verify`).

---

## 7. Operasional, Go-Live, UAT, Pelatihan & Ketahanan (Bagian C)

### 7.1 Migrasi Data & Strategi Go-Live
- **Urutan rilis:** (1) Backup penuh 41 tabel + verifikasi checksum, (2) Jalankan migrasi SQL di *environment* non-produksi & jalankan seluruh tes live, (3) Deploy frontend baru **sebelum** RLS ketat diaktifkan, (4) Aktifkan RLS & RPC, (5) Verifikasi minimal 1 akun Admin aktif via `scripts/check-active-admin.mjs`, (6) Migrasi data lama tervalidasi (saldo Neraca Saldo sebelum = sesudah).
- **Jendela cutover & rollback:** Dilakukan di luar jam kerja; skrip rollback SQL tersedia per migrasi. Setelah login Supabase Auth stabil, hapus kolom password lama (`app_users.password`), rotasi kunci, dan aktifkan MFA untuk Admin & Finance.

### 7.2 User Acceptance Testing (UAT)
- Skenario UAT wajib melibatkan minimal 5–8 peran (Sales, Operasional, Manager, Finance, Tax, HR, Auditor, Admin) menggunakan data uji sintetis:
  - Transaksi siklus penuh Tour (`Agen` vs `Principal`), termin & DP di bawah minimum, pembatalan & refund 3-orang, credit note & saldo uang muka = 0.
  - Perubahan rekening vendor (dual control) & approval sebelum posting payroll.
  - Uji penolakan akses lintas role, periode terkunci, dan *export* data tanpa `export_data`.
  - Uji cetak dokumen (Invoice A4, Surat Pembatalan, Credit Note, Slip Gaji).
- Kriteria lulus: **0 temuan Kritis/Tinggi**, seluruh jurnal seimbang (`Debit = Kredit`), dan tanda tangan persetujuan UAT dari pemilik bisnis & akuntansi.

### 7.3 SOP & Pelatihan Tim
- Memperbarui `docs/ROADMAP_FLOWCHART_SOP_ERP.md` mencakup SOP Pembatalan & Refund, SOP Termin & Penagihan, SOP Kurs & Pajak, SOP Dual Control Rekening Vendor & Payroll, serta SOP Insiden Data Pribadi 3×24 jam.
- Sesi pelatihan berbasis peran + *cheat sheet* 1 halaman untuk setiap role operasional (**jadwal pelatihan: `perlu konfirmasi bisnis`**).

### 7.4 Environment & Manajemen Rilis
- Tiga *environment* terpisah: **Development** (lokal, opsional `VITE_DEMO_MODE=true`), **Staging** (validasi migrasi SQL, tes live keamanan, dan UAT; **tanpa** kredensial produksi), dan **Production** (deploy via Vercel dari branch terlindungi dengan `CSP`, `HSTS`, dan whitelist `ALLOWED_ORIGINS`).
- Perubahan skema database wajib memakai file migrasi berversi + rollback yang diuji di Staging sebelum Production.

### 7.5 Target RPO / RTO & Uji Pemulihan
- **RPO (Recovery Point Objective)** dan **RTO (Recovery Time Objective)** belum ditetapkan secara resmi — **`perlu konfirmasi bisnis`** *(usulan awal untuk diskusi: backup harian otomatis + PITR Supabase bila paket mendukung; uji restore minimal 1× per kuartal)*.

### 7.6 Monitoring, Logging & Alerting
- Logging aplikasi & error serverless (`/api/ai-agent`), pemantauan kuota/biaya API Gemini (budget alert), pemantauan kegagalan job retensi UU PDP & backup harian, serta tinjauan berkala `audit_logs` oleh Auditor/Admin.
- Pilihan platform monitoring terpusat (mis. Sentry / Logflare / webhook notifikasi) dan SLA respons insiden — **`perlu konfirmasi bisnis`**.

---

## 8. Daftar Keputusan yang Masih Perlu Konfirmasi

1. **`perlu konfirmasi bisnis`:** Ambang nominal default approval berjenjang pembatalan/refund (kapan wajib persetujuan Admin selain Manager).
2. **`perlu konfirmasi bisnis`:** Nilai awal `min_dp_percent` dan `settlement_cutoff_days_before_departure`.
3. **`perlu konfirmasi bisnis`:** Apakah rilis pertama Pembatalan & Refund wajib mendukung **pembatalan sebagian (per pax)** atau cukup pembatalan penuh.
4. **`perlu konfirmasi bisnis`:** Target resmi RPO/RTO, frekuensi backup otomatis/uji restore, jadwal pelatihan, dan platform monitoring.
5. **`perlu konfirmasi bisnis`:** Perlakuan *matching* HPP Principal (apakah biaya supplier tour ditangguhkan sebagai *Biaya Dibayar di Muka* sampai `Tour Completed`).
6. **`perlu konfirmasi pajak`:** Arahan tertulis konsultan pajak mengenai PPN atas model **Agen vs Principal**, PPN atas *cancellation fee*, Credit Note vs Nota Retur Faktur Pajak, dan aturan pembulatan ribuan SPT.
