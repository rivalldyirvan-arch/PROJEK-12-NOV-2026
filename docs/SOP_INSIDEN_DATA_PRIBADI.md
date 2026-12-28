# SOP Penanganan & Pemberitahuan Insiden Data Pribadi (3×24 Jam — UU PDP)

> **Acuan:** Undang-Undang No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP) — kewajiban pemberitahuan tertulis paling lambat **3×24 jam** sejak insiden kegagalan pelindungan data pribadi diketahui.

---

## 1. Definisi Insiden
Kejadian yang mengakibatkan data pribadi (KTP, Paspor, NIK, NPWP, alamat, nomor telepon, atau data rekening bank) **diakses, diungkap, diubah, hilang, atau dirusak tanpa izin**.

## 2. Alur Respons (Maksimal 3×24 Jam)

| Waktu | Tahap | Tindakan Wajib | PIC |
| :--- | :--- | :--- | :--- |
| **0 – 2 jam** | **Deteksi & Eskalasi** | Catat waktu penemuan, laporkan ke Admin & Pimpinan, simpan tangkapan layar / log tanpa mengubah bukti asli. | Staf penemu → Admin |
| **2 – 6 jam** | **Penahanan (*Containment*)** | Cabut akses/token akun terdampak, rotasi kunci API/kredensial bila diduga bocor, bekukan akses bucket `erp-documents` sementara bila perlu. | Admin / IT |
| **6 – 24 jam** | **Asesmen Dampak** | Periksa `audit_logs` dan `document_access_logs` untuk memastikan jenis data terdampak, jumlah subjek data, dan akar penyebab. | Admin & Auditor |
| **24 – 72 jam** | **Pemberitahuan Tertulis** | Kirim pemberitahuan tertulis kepada **subjek data** dan **lembaga/otoritas berwenang** memuat: (a) data yang terungkap, (b) waktu & penyebab kejadian, (c) upaya penanganan & pemulihan. | Pimpinan / Admin |
| **Pasca-insiden** | **Pemulihan & Evaluasi** | Perbaiki celah teknis/SOP, perbarui pelatihan tim, dan arsipkan laporan insiden (termasuk status permintaan hak subjek data terkait). | Seluruh tim terkait |

## 3. Larangan
- Dilarang menghapus atau mengubah isi `audit_logs` maupun `document_access_logs`.
- Dilarang menunda pemberitahuan ke pimpinan atau subjek data melewati batas **3×24 jam**.

## 4. Kontak Darurat Internal
- **Admin Sistem / Penanggung Jawab PDP:** *perlu konfirmasi bisnis (isi nama, email & nomor darurat)*
- **Konsultan Hukum / DPO (jika ada):** *perlu konfirmasi bisnis*

