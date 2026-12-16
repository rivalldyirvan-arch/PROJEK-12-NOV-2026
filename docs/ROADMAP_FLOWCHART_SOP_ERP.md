# Panduan Lengkap, Roadmap, Flowchart & SOP Operasional
## Sistem Finance & Tax Core — Travel ERP

> Dokumen ini disusun sebagai **materi presentasi tim & SOP operasional resmi** berdasarkan modul yang telah aktif dan terintegrasi pada aplikasi **Finance & Tax Core (Travel ERP)** (`React + Vite + Supabase Cloud`).

---

## 1. Ringkasan Eksekutif & Arsitektur Sistem

Seluruh modul operasional di sistem ini menggunakan prinsip **Single Source of Truth**:
- Setiap transaksi yang disetujui (**Approved / Posted**) otomatis membentuk **Jurnal Umum** yang seimbang (`Total Debit = Total Kredit`).
- Seluruh **Saldo COA**, **Buku Besar (GL)**, **Neraca Saldo**, **Laporan Laba Rugi**, **Neraca**, dan **Laporan Arus Kas** dihitung langsung dari Jurnal Umum yang sama — tidak ada pencatatan saldo ganda.
- Tidak ada penghapusan data permanen pada transaksi akuntansi yang sudah diposting: setiap pembatalan memakai mekanisme **Reversal / Void** lengkap dengan **Audit Trail** (pengguna, waktu, dan alasan).

### Flowchart Arsitektur Integrasi End-to-End

```mermaid
flowchart TD
    subgraph MASTER["1. MASTER DATA & PENGATURAN TERPUSAT"]
        M1["Master COA (57+ Akun)"]
        M2["Master Produk & Jasa (Mapping COA Beli & Jual)"]
        M3["Master Supplier / Vendor / Customer"]
        M4["Pengaturan Pajak PPN & PPh (COA Pajak)"]
        M5["Pengaturan BPJS, PPh 21 & COA Payroll (Supabase)"]
    end

    subgraph OPS["2. MODUL OPERASIONAL HARIAN"]
        O1["Travel ERP: Master Tour, Budget & Booking"]
        O2["Penjualan & Piutang + Billing Summary"]
        O3["Pembelian & Pengajuan (Purchase Request)"]
        O4["Karyawan, Pinjaman, BPJS & Penggajian"]
        O5["Biaya Operasional, Kas/Bank & Aset Tetap"]
    end

    subgraph PAY["3. SOP 2 LANGKAH PEMBAYARAN"]
        P1["Penerimaan Bayaran (Sales / DP / Pelunasan)"]
        P2["Pengiriman Bayaran (Vendor / PR / Payroll)"]
    end

    subgraph ACC["4. MESIN AKUNTANSI OTOMATIS"]
        J1["Jurnal Umum & Periode (Posted / Reversed)"]
        J2["Buku Besar (General Ledger)"]
        J3["Neraca Saldo (Trial Balance)"]
    end

    subgraph REP["5. LAPORAN MANAJERIAL & KEUANGAN"]
        R1["Laba Rugi, Neraca & Arus Kas"]
        R2["8 Laporan Profitabilitas Tour (Budget vs Actual)"]
        R3["Laporan Penjualan & Margin Retail/FIT"]
        R4["Rekap Pajak PPN, PPh 21/22/23/26/4(2) & BPJS"]
    end

    MASTER --> OPS
    O1 --> O2
    O1 --> O3
    O4 --> O3
    O2 --> P1
    O3 --> P2
    OPS --> J1
    PAY --> J1
    J1 --> J2
    J2 --> J3
    J3 --> R1
    O1 --> R2
    O2 --> R3
    O3 --> R3
    OPS --> R4
```

---

## 2. Roadmap Implementasi & Adopsi Tim (Go-Live)

```mermaid
flowchart LR
    F1["Fase 1: Setup Master Data & Pajak"] --> F2["Fase 2: Operasional Tour & Budget"]
    F2 --> F3["Fase 3: Penjualan, Pembelian & Kas/Bank"]
    F3 --> F4["Fase 4: HR, BPJS & Payroll"]
    F4 --> F5["Fase 5: Closing Bulanan & Audit"]
```

| Fase | Fokus Utama | Modul Terkait | PIC Utama | Target Output |
| :--- | :--- | :--- | :--- | :--- |
| **Fase 1** | Setup Fondasi & Mapping COA | COA, Produk & Jasa, Vendor/Customer, Pengaturan Pajak, Pengaturan BPJS & COA, Master User & Role | Super Admin & Accounting | COA aktif, semua produk punya COA Beli/Jual, akun PPN/PPh & BPJS tersimpan di Supabase |
| **Fase 2** | Operasional Paket Tour | Master Tour & Budget (Itinerary, Costing Multi-Currency, Booking Peserta, Proforma Invoice) | Admin Tour & Manager | Tour Code aktif, harga jual berbasis margin, approval diskon berjalan |
| **Fase 3** | Transaksi Komersial & Kas/Bank | Penjualan & Piutang, Billing Summary, Pengajuan Pembelian (PR), Pembayaran 2 Langkah | Admin Sales, Admin Purchasing, Finance | Faktur terbit, PR disetujui, pembayaran teralokasi ke akun Kas/Bank yang tepat |
| **Fase 4** | Penggajian & Kepatuhan Pajak | Karyawan, Pinjaman, Proses Gaji (3 Jurnal), Rekap Pajak & BPJS | HR / Finance & Tax | Slip gaji, 3 jurnal terpisah, PR-PAYROLL otomatis, rekap PPh 21 TER/Ps 17 & BPJS |
| **Fase 5** | Tutup Buku & Evaluasi | Jurnal Penyesuaian, Closing Periode, Laporan Keuangan, Profitabilitas Tour & Margin FIT | Accounting & Direksi | Neraca Saldo seimbang, periode terkunci, laporan profit aktual per Tour & Retail/FIT |

---

## 3. SOP Operasional Detail & Flowchart Per Modul

### SOP 1 — Persiapan Master Data & Pengaturan Awal
**Tujuan:** Memastikan seluruh transaksi otomatis terhubung ke akun COA yang benar tanpa input manual berulang.

1. **Master COA (`COA (Akun)`)**: Pastikan akun Kas/Bank (kategori `Asset`, kode `1-1001`, `1-1002`, atau sub-rekening bank) berstatus aktif.
2. **Daftar Produk & Jasa**: Setiap produk/jasa (Tiket, Hotel, Visa, Transport, Paket Tour) wajib mencentang *"Saya beli produk ini"* (COA Pembelian/HPP) dan/atau *"Saya jual produk ini"* (COA Pendapatan).
3. **Pengaturan Pajak (`Pengaturan Pajak & COA`)**: Atur tarif & COA untuk **PPN Masukan**, **PPN Keluaran**, **Hutang PPh 21/22/23/26/4(2)** (pembelian), dan **PPh Dibayar Dimuka** (penjualan).
4. **Pengaturan BPJS & COA Payroll**: Atur batas upah BPJS Kesehatan & JP, tarif JKK, kebijakan BPJS ditanggung karyawan/perusahaan, metode default PPh 21, dan 8 mapping COA Payroll lalu klik **Simpan Pengaturan** (tersinkronisasi ke Supabase).

---

### SOP 2 — Travel ERP: Tour, Budget Costing, Booking hingga Tour Closing

```mermaid
flowchart TD
    T1["1. Buat Master Tour (Tour Code & Itinerary)"] --> T2["2. Susun Budget Tour (Costing Multi-Currency)"]
    T2 --> T3["3. Input Booking Peserta (Status: Confirmed)"]
    T3 --> T4["4. Commercial Pricing (Harga Final & Termin)"]
    T4 --> D1{"Ada Pengajuan Diskon?"}
    D1 -- "Ya" --> T5["Admin Ajukan Diskon -> Manager Approve / Reject"]
    T5 --> D2{"Disetujui Manager?"}
    D2 -- "Ditolak" --> T4
    D2 -- "Disetujui" --> T6["5. Terbitkan & Cetak Proforma Invoice (Non-Jurnal)"]
    D1 -- "Tidak" --> T6
    T6 --> T7["6. Client Approval -> Convert to Sales Order"]
    T7 --> D3{"Termin Mensyaratkan DP?"}
    D3 -- "Mekanisme A: Tanpa DP" --> T8["7A. Terbitkan Sales Invoice (Dr Piutang / Cr Pendapatan Dimuka)"]
    D3 -- "Mekanisme B: Wajib DP" --> T9["7B. Terima DP Pra-Invoice (Dr Bank / Cr Uang Muka Pelanggan)"]
    T9 --> T8B["Terbitkan Sales Invoice + Alokasi Uang Muka"]
    T8 --> T10["8. Penerimaan Pembayaran / Pelunasan (Dr Bank / Cr Piutang)"]
    T8B --> T10
    T10 --> T11["9. Pelaksanaan Tour -> Verifikasi Tour Completed"]
    T11 --> T12["10. Pengakuan Pendapatan (Dr Pendapatan Dimuka / Cr Pendapatan Tour)"]
    T12 --> T13["11. Tour Closing & 8 Laporan Profitabilitas (Budget vs Actual)"]
```

**Ketentuan Penting SOP 2:**
- **Budget Costing**: Mendukung metode `Per Pax`, `Per Room` (`Qty Kamar × Malam × Harga/Malam`), `Sharing`, dan `Fixed Cost`, serta input **Mata Uang Asing + Kurs** yang otomatis mengonversi ke `Harga Satuan (IDR)`.
- **Quick Add Produk**: Jika komponen biaya belum ada di katalog, klik `+ Tambah Produk / Jasa Baru` langsung dari dropdown tanpa kehilangan data budget yang sedang diisi.
- **Prinsip Akuntansi**: `Booking Confirmed` dan `Proforma Invoice` **tidak membentuk jurnal**. Pendapatan baru diakui saat tour dinyatakan **Completed & Terverifikasi**; HPP aktual berasal dari realisasi pembelian/pengajuan vendor, bukan estimasi budget.

---

### SOP 3 — Penjualan Retail/FIT, Gross-Up Service Fee & Billing Summary

```mermaid
flowchart LR
    S1["Buat Faktur Penjualan Multi-Produk"] --> S2{"Harga Include Service Fee?"}
    S2 -- "Ya (Gross-Up)" --> S3["Input Harga All-In + Fee % -> Sistem Back-Calculate DPP & Fee"]
    S2 -- "Tidak" --> S4["Input Qty x Amount + Fee %"]
    S3 --> S5["Simpan Faktur -> Jurnal Otomatis Multi-COA (Dr Piutang / Cr Pendapatan + PPN Keluaran)"]
    S4 --> S5
    S5 --> S6["Opsional: Gabungkan Beberapa Invoice ke Billing Summary"]
    S6 --> S7["SOP Langkah 2: Buat Penerimaan Bayaran (Dr Kas/Bank / Cr Piutang)"]
    S7 --> S8["Status Invoice & Billing Summary Otomatis: Dibayar Sebagian / Lunas"]
```

**Ketentuan Penting SOP 3:**
- **Akun Pendapatan Otomatis**: COA Kredit diambil otomatis dari Master Produk & Jasa per baris item.
- **Gross-Up Service Fee**: Contoh input harga jual `Rp 3.500.000` dengan `Fee 2%` (ceklis *Harga sudah termasuk Service Fee*) → sistem otomatis menghitung `Amount = Rp 3.431.373`, `Service Fee = Rp 68.627`, `Total = Rp 3.500.000`.
- **Billing Summary**: Mengelompokkan beberapa invoice aktif pelanggan ke 1 tagihan rekap **tanpa menggandakan jurnal**. Pelunasan invoice otomatis memperbarui status Billing Summary.

---

### SOP 4 — Pembelian & Pengajuan (Purchase Request) & Margin Retail/FIT

```mermaid
flowchart TD
    P1["1. Buat Pengajuan Baru (No. PR Otomatis & Unik)"] --> P2["Pilih Vendor, Produk Katalog, PPN/PPh, Opsional: Tour Code / Link Invoice FIT"]
    P2 --> P3["Status: Draft / Menunggu Persetujuan (Belum Ada Jurnal)"]
    P3 --> P4{"Approval Manager / Finance"}
    P4 -- "Disetujui" --> P5["Status: Disetujui - Belum Dibayar"]
    P5 --> P6["Jurnal Akrual Otomatis (Dr Beban/HPP + PPN Masukan / Cr Hutang Usaha + Hutang PPh)"]
    P6 --> P7["SOP Langkah 2: Buat Pengiriman Bayaran (Pilih Kas/Bank)"]
    P7 --> P8["Jurnal Bayar Otomatis (Dr Hutang Usaha / Cr Kas/Bank) -> Status: Lunas"]
    P4 -- "Ditolak / Hapus Pengajuan" --> P9["Status: Ditolak (Data Tidak Hilang!)"]
    P9 --> P10["Jika Sebelumnya Disetujui -> Auto-Reversal Jurnal & Laporan Kembali Bersih"]
    P10 --> P11["Ingin Ajukan Ulang? Klik Duplikasi -> Nomor PR Baru (Menunggu Persetujuan)"]
```

**Ketentuan Penting SOP 4:**
- **Anti-Hilang Data (Audit Trail)**: Menghapus/membatalkan pengajuan tidak menghilangkan baris data, melainkan mengubah status menjadi **Ditolak** dan membalik jurnal secara otomatis. Pengajuan yang sudah ditolak terkunci dan hanya dapat dilanjutkan lewat tombol **Duplikasi**.
- **Alokasi HPP Retail/FIT (1-to-1 maupun 1-to-N)**: Satu invoice pembelian dapat memuat banyak baris HPP yang dihubungkan ke beberapa Invoice Penjualan Retail/FIT berbeda, sehingga **Laporan Penjualan & Margin Retail/FIT** otomatis menampilkan `Omzet - Total HPP = Margin (Rp & %)`.

---

### SOP 5 — Karyawan, Pinjaman, BPJS, PPh 21 & Penggajian (3 Jurnal Terpisah)

```mermaid
flowchart TD
    H1["1. Input Master Karyawan (Tgl Masuk, Status Kerja, Tgl Berakhir/Resign -> Lama Kerja Otomatis)"] --> H2["Opsional: Input Pinjaman Karyawan (Jurnal Dr Piutang Karyawan / Cr Kas-Bank)"]
    H2 --> H3["2. Buka Proses Gaji & Slip Gaji -> Pilih Bulan & Tahun Periode"]
    H3 --> H4["Filter Otomatis: Hanya Karyawan Aktif pada Periode Tersebut"]
    H4 --> H5["Cek/Uncheck Karyawan (Semua Tercentang Otomatis; Uncheck Jika Tidak Digaji)"]
    H5 --> H6["Input Lembur/Bonus/Potongan -> Hitung BPJS & PPh 21 TER / Rekonsiliasi Des Ps 17"]
    H6 --> H7["3. Klik Posting Gaji -> Jurnal & Pengajuan"]
    H7 --> J1["Jurnal 1 (-GAJI): Dr Beban Gaji / Cr Hutang Gaji + Piutang Karyawan"]
    H7 --> J2["Jurnal 2 (-BPJS, jika > 0): Dr Beban BPJS + Hutang Gaji / Cr Hutang BPJS Kes & TK"]
    H7 --> J3["Jurnal 3 (-PPH21, jika > 0): Dr Beban PPh 21 + Hutang Gaji / Cr Hutang PPh 21"]
    H7 --> PR["Otomatis Buat PR-PAYROLL (Status: Disetujui - Belum Dibayar = Take Home Pay)"]
    PR --> PAY["4. Finance Bayar PR-PAYROLL via Kas/Bank -> Status Lunas"]
```

**Ketentuan Penting SOP 5:**
- **Filter Masa Kerja**: Karyawan yang masuk di bulan November tidak muncul pada periode Oktober; karyawan yang resign/berakhir di Oktober otomatis tidak muncul di November.
- **Jurnal Kondisional**: Jurnal `-BPJS` dan `-PPH21` **hanya dibuat jika ada nominalnya (> Rp 0)**.
- **Void Payroll**: Membatalkan payroll otomatis me-reversal seluruh jurnal terkait (1–3 jurnal), membatalkan `PR-PAYROLL`, dan mengembalikan sisa cicilan pinjaman karyawan.

---

### SOP 6 — Jurnal Umum, Reversal 2-Arah & Tutup Buku (Closing)

```mermaid
flowchart LR
    A1["Jurnal Otomatis Modul & Jurnal Manual"] --> A2["Jurnal Umum & Periode"]
    A2 --> A3{"Perlu Koreksi?"}
    A3 -- "Jurnal Manual Posted" --> A4["Edit Langsung (Tercatat Before/After di Audit Trail)"]
    A3 -- "Jurnal Otomatis / Sudah Diposting" --> A5["Gunakan Reversal (Sinkron 2-Arah ke PR/Modul Sumber; Anti Double Reversal)"]
    A4 --> A6["Cek Buku Besar & Neraca Saldo (Wajib Seimbang)"]
    A5 --> A6
    A6 --> A7["Jurnal Penyesuaian & Closing -> Kunci Periode (Locked/Closed)"]
    A7 --> A8["Terbitkan Laporan Keuangan Final"]
```

---

## 4. Matriks Hak Akses & Pembagian Tugas Tim (RBAC)

| Role | Tanggung Jawab Utama | Modul Fokus | Batasan Penting |
| :--- | :--- | :--- | :--- |
| **Admin (Tour / Sales / Purchasing)** | Input Master Tour & Budget, Booking Peserta, pengajuan diskon, cetak Proforma, buat Faktur Penjualan & Pengajuan Pembelian (PR) | Tour & Budget, Penjualan, Pembelian | Tidak bisa menyetujui diskon final; tidak bisa mengedit jurnal otomatis |
| **Manager** | Review margin tour, menyetujui/menolak pengajuan diskon, menyetujui PR pembelian, verifikasi penyelesaian tour (*Tour Completed*) | Tour & Budget, Pembelian, Laporan Profitabilitas | Setiap approval/penolakan tercatat pada audit trail |
| **Finance** | Verifikasi & eksekusi **SOP 2 Langkah Pembayaran** (Penerimaan Bayaran Pelanggan & Pengiriman Bayaran Vendor/Payroll), Billing Summary, Kas & Bank | Penjualan, Pembelian, Kas & Bank, Karyawan & Payroll | Status `Lunas` hanya berubah melalui transaksi pembayaran valid |
| **Accounting & Tax** | Cek Jurnal Umum, Buku Besar, Neraca Saldo, Rekap PPN & PPh, Pengaturan Pajak & COA, Jurnal Penyesuaian, Closing & Kunci Periode | Jurnal Umum, GL, Neraca Saldo, Laporan Keuangan, Pajak | Periode yang sudah `Locked/Closed` tidak dapat diubah transaksinya |
| **Super Admin** | Manajemen User & Role, Pengaturan Global, Validasi 10 Tes Sistem, & pengawasan backup database | Master User, Pengaturan, Validasi Sistem | Bertanggung jawab atas kelengkapan konfigurasi awal & backup |

---

## 5. Matriks Referensi Cepat Jurnal Otomatis

| Transaksi | Debit | Kredit |
| :--- | :--- | :--- |
| **Sales Invoice (Tour — Sebelum Selesai)** | Piutang Usaha | Pendapatan Diterima di Muka (Kewajiban Kontrak) + PPN Keluaran |
| **Pengakuan Pendapatan (Tour Completed)** | Pendapatan Diterima di Muka | Pendapatan Jasa Tour |
| **Sales Invoice (Retail / FIT)** | Piutang Usaha (+ PPh Dibayar Dimuka jika dipotong) | Pendapatan Produk/Jasa (per COA Produk) + PPN Keluaran |
| **DP Pelanggan Sebelum Invoice** | Kas / Bank | Uang Muka Pelanggan |
| **Penerimaan Bayaran Invoice** | Kas / Bank | Piutang Usaha |
| **Persetujuan Pembelian (PR Approved)** | Beban / HPP (per COA Produk) + PPN Masukan | Hutang Usaha + Hutang PPh (jika ada pemotongan) |
| **Pengiriman Bayaran Vendor (PR)** | Hutang Usaha | Kas / Bank |
| **Pencairan Pinjaman Karyawan** | Piutang Karyawan | Kas / Bank |
| **Posting Payroll — Jurnal 1 (`-GAJI`)** | Beban Gaji & Tunjangan | Hutang Gaji + Piutang Karyawan (cicilan) |
| **Posting Payroll — Jurnal 2 (`-BPJS`)** | Beban BPJS Perusahaan + Hutang Gaji (bagian karyawan) | Hutang BPJS Kesehatan + Hutang BPJS TK |
| **Posting Payroll — Jurnal 3 (`-PPH21`)** | Beban/Tunjangan PPh 21 (Gross-Up/Nett) + Hutang Gaji (Gross) | Hutang Pajak PPh 21 |
| **Pembayaran Gaji (`PR-PAYROLL`)** | Hutang Gaji | Kas / Bank |

---

## 6. Rutinitas Operasional & Checklist Go-Live

- **Harian**: Pastikan semua faktur penjualan, PR pembelian, dan bukti transfer masuk tercatat via **SOP 2 Langkah Pembayaran** (hindari transaksi menggantung).
- **Mingguan**: Cek menu **Neraca Saldo** (pastikan indikator **Seimbang**) dan **Piutang/Hutang Jatuh Tempo**.
- **Bulanan (Sebelum Tutup Buku)**:
  1. Selesaikan proses **Posting Gaji** & pembayaran `PR-PAYROLL`.
  2. Verifikasi seluruh tour yang sudah selesai (**Tour Completed → Pengakuan Pendapatan → Tour Closing**).
  3. Jalankan menu **Validasi Sistem (10 Tes)** untuk memastikan integritas data 100%.
  4. Lakukan **Closing & Kunci Periode** di menu **Penyesuaian & Closing**.
  5. Pastikan backup database **Supabase** telah aktif dan tersimpan sebelum periode dikunci.
