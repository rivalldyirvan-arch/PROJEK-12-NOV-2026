export const DEFAULT_PERMISSIONS = [
  { id: 'manage_users', name: 'Kelola Pengguna', description: 'Membuat, mengubah, menonaktifkan, dan menghapus user' },
  { id: 'manage_roles', name: 'Kelola Role & Akses', description: 'Membuat dan mengatur izin peran (permissions)' },
  { id: 'manage_coa', name: 'Kelola Bagan Akun (COA)', description: 'Tambah, edit, dan hapus akun COA' },
  { id: 'manage_vendors', name: 'Kelola Rekanan / Vendor', description: 'Tambah, edit, dan hapus master vendor' },
  { id: 'create_purchase', name: 'Buat Pengajuan Pembelian', description: 'Membuat draft dan mengajukan pengadaan' },
  { id: 'approve_purchase', name: 'Approval Pembelian', description: 'Menyetujui atau menolak pengajuan pembelian' },
  { id: 'pay_purchase', name: 'Proses Bayar Lunas', description: 'Mencairkan pembayaran dan menandai lunas' },
  { id: 'manage_sales', name: 'Kelola Penjualan & Piutang', description: 'Membuat, mengedit, dan membatalkan faktur penjualan' },
  { id: 'manage_payroll', name: 'Kelola Karyawan & Payroll', description: 'Membuat/posting payroll, BPJS, PPh 21 & pinjaman' },
  { id: 'manage_taxes', name: 'Kelola Pajak PPh', description: 'Rekap SPT, input ID Billing, dan NTPN setoran' },
  { id: 'manage_documents', name: 'Kelola Dokumen & Arsip', description: 'Upload, lihat, dan kelola dokumen perusahaan' },
  { id: 'post_manual_journal', name: 'Posting Jurnal Manual', description: 'Memposting jurnal umum/penyesuaian manual' },
  { id: 'void_payment', name: 'Batalkan (Void) Pembayaran', description: 'Membatalkan pembayaran dengan jurnal pembalik' },
  { id: 'close_period', name: 'Tutup Periode Akuntansi', description: 'Menutup & mengunci periode akuntansi bulanan' },
  { id: 'reopen_period', name: 'Buka Kembali Periode', description: 'Membuka kembali periode terkunci dengan alasan wajib' },
  { id: 'approve_refund', name: 'Approval Refund & Pembatalan', description: 'Menyetujui pengajuan pembatalan & refund booking tour' },
  { id: 'export_data', name: 'Ekspor Data (CSV/Excel)', description: 'Mengunduh data transaksi, master, & laporan' },
  { id: 'view_finance', name: 'Lihat Keuangan & Akuntansi', description: 'Akses jurnal, buku besar, neraca, laba rugi, arus kas' },
  { id: 'view_payroll', name: 'Lihat Data Payroll', description: 'Melihat data gaji, BPJS, dan pinjaman karyawan' },
  { id: 'view_audit', name: 'Lihat Audit Log', description: 'Melihat jejak audit sistem & aset (read-only)' },
  { id: 'view_pii', name: 'Lihat Data Pribadi (PII)', description: 'Melihat NIK, NPWP, alamat, dan rekening sensitif' },
  { id: 'view_reports', name: 'Lihat Dashboard Ringkasan', description: 'Akses dashboard eksekutif ringkasan' }
];

export const INITIAL_ROLES = [
  {
    id: 'role-admin',
    name: 'Admin',
    description: 'Super Administrator dengan hak akses penuh (tetap tunduk pada pemisahan tugas)',
    permissions: [
      'manage_users', 'manage_roles', 'manage_coa', 'manage_vendors',
      'create_purchase', 'approve_purchase', 'pay_purchase',
      'manage_sales', 'manage_payroll', 'manage_taxes', 'manage_documents',
      'post_manual_journal', 'void_payment', 'close_period', 'reopen_period',
      'approve_refund', 'export_data',
      'view_finance', 'view_payroll', 'view_audit', 'view_pii', 'view_reports'
    ],
    isSystem: true
  },
  {
    id: 'role-finance',
    name: 'Finance & Accounting',
    description: 'Manajer / Staf Keuangan untuk COA, Jurnal, Sales, Payroll, Vendor & Pembayaran',
    permissions: [
      'manage_coa', 'manage_vendors', 'create_purchase', 'approve_purchase',
      'pay_purchase', 'manage_sales', 'manage_payroll', 'manage_taxes', 'manage_documents',
      'post_manual_journal', 'void_payment', 'close_period', 'export_data',
      'view_finance', 'view_payroll', 'view_pii', 'view_reports'
    ],
    isSystem: true
  },
  {
    id: 'role-tax',
    name: 'Tax Officer',
    description: 'Petugas Pajak khusus pemotongan PPh/PPN, ID Billing & NTPN',
    permissions: ['manage_vendors', 'manage_taxes', 'export_data', 'view_finance', 'view_reports'],
    isSystem: true
  },
  {
    id: 'role-manager',
    name: 'Manager',
    description: 'Pimpinan unit untuk otorisasi dan persetujuan (approval) pengajuan pembelian & refund',
    permissions: ['create_purchase', 'approve_purchase', 'approve_refund', 'export_data', 'view_finance', 'view_reports'],
    isSystem: true
  },
  {
    id: 'role-sales',
    name: 'Sales / Reservasi',
    description: 'Tim penjualan & reservasi paket tour, booking peserta, dan pengajuan pembatalan/refund',
    permissions: ['manage_sales', 'manage_documents', 'create_purchase', 'view_reports'],
    isSystem: true
  },
  {
    id: 'role-ops',
    name: 'Operasional / Tour Leader',
    description: 'Tim operasional lapangan untuk pelaksanaan tour dan pengajuan biaya operasional',
    permissions: ['create_purchase', 'manage_documents', 'view_reports'],
    isSystem: true
  },
  {
    id: 'role-auditor',
    name: 'Auditor',
    description: 'Akses baca penuh (read-only) untuk pemeriksaan keuangan, pajak, dan audit log',
    permissions: ['view_finance', 'view_audit', 'view_reports', 'export_data'],
    isSystem: true
  },
  {
    id: 'role-staff',
    name: 'Staff / Requester',
    description: 'Staf operasional yang mengajukan pembelian miliknya sendiri',
    permissions: ['create_purchase', 'view_reports'],
    isSystem: true
  }
];

// Tidak ada password plaintext di kode sumber.
// Autentikasi sepenuhnya dikelola Supabase Auth (auth.users).
export const INITIAL_USERS = [];
