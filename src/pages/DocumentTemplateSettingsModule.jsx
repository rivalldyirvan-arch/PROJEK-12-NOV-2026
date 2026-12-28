import React, { useState, useEffect } from 'react';
import {
  FileText,
  Building2,
  Landmark,
  Eye,
  Save,
  RotateCcw,
  Upload,
  Plus,
  Trash2,
  Check,
  Columns,
  PenTool
} from 'lucide-react';
import {
  INVOICE_TEMPLATES,
  loadInvoiceTemplateSettings,
  saveInvoiceTemplateSettings,
  resetInvoiceTemplateSettings
} from '../lib/invoiceTemplateService';
import {
  fetchInvoiceTemplateSettingsFromSupabase,
  saveInvoiceTemplateSettingsToSupabase
} from '../lib/databaseService';
import { useAuth } from '../lib/authContext';
import SalesInvoicePrintModal from '../components/SalesInvoicePrintModal';

const SAMPLE_PREVIEW_INVOICE = {
  id: 'preview-sinv',
  invoiceNumber: 'INV-202612-001',
  invoiceDate: '2026-12-08',
  dueDate: '2026-12-22',
  customerName: 'PT Nusantara Sejahtera Tbk',
  billingAddress: 'Jl. Jenderal Sudirman Kav. 52-53, Jakarta Selatan 12190',
  title: 'Paket Implementasi & Jasa Konsultasi Keuangan',
  salesOrderId: 'SO-202612-001',
  bookingId: 'BK-202612-004',
  tourCode: 'TURKY-10D-BWK',
  journalEntryNumber: 'SAL-202612-0001',
  status: 'Sebagian Dibayar',
  ppnRate: 11,
  subtotal: 25000000,
  discount: 1000000,
  dpp: 24000000,
  ppnAmount: 2640000,
  totalAmount: 26640000,
  advanceAllocated: 5000000,
  paidAmount: 10000000,
  remainingAmount: 11640000,
  items: [
    { code: 'JSA-001', description: 'Jasa Konsultasi & Implementasi Sistem ERP Keuangan', qty: 1, unit: 'Paket', unitPrice: 15000000, discount: 0, amount: 15000000 },
    { code: 'TRV-102', description: 'Paket Corporate Gathering & Akomodasi Executive (10 Pax)', qty: 10, unit: 'Pax', unitPrice: 1000000, discount: 1000000, amount: 9000000 }
  ],
  paymentHistory: [
    { id: 'p1', paymentDate: '2026-12-08', referenceNo: 'TRF-BCA-8891', cashAccountCode: '1-1002', cashAccountName: 'Bank Mandiri', amount: 10000000 }
  ]
};

export default function DocumentTemplateSettingsModule({ showToast }) {
  const { currentUser } = useAuth();
  const [settings, setSettings] = useState(() => loadInvoiceTemplateSettings());
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [newBank, setNewBank] = useState({ bankName: '', accountHolder: '', accountNumber: '', instructions: '' });

  useEffect(() => {
    fetchInvoiceTemplateSettingsFromSupabase().then((remote) => {
      if (remote) setSettings(remote);
    });
  }, []);

  const updateCompany = (field, val) => {
    setSettings(prev => ({
      ...prev,
      company: { ...prev.company, [field]: val }
    }));
  };

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      showToast?.('Ukuran logo maksimal 1 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSettings(prev => ({ ...prev, logoDataUrl: reader.result }));
      showToast?.('Logo berhasil diunggah (klik Simpan untuk menerapkan).', 'info');
    };
    reader.readAsDataURL(file);
  };

  const handleAddBank = () => {
    if (!newBank.bankName.trim() || !newBank.accountNumber.trim()) {
      showToast?.('Nama bank dan nomor rekening wajib diisi.', 'error');
      return;
    }
    const id = `bank-${Date.now()}`;
    setSettings(prev => ({
      ...prev,
      bankAccounts: [...prev.bankAccounts, { ...newBank, id }],
      defaultBankId: prev.defaultBankId || id
    }));
    setNewBank({ bankName: '', accountHolder: '', accountNumber: '', instructions: '' });
  };

  const handleRemoveBank = (id) => {
    setSettings(prev => {
      const remaining = prev.bankAccounts.filter(b => b.id !== id);
      return {
        ...prev,
        bankAccounts: remaining,
        defaultBankId: prev.defaultBankId === id ? (remaining[0]?.id || '') : prev.defaultBankId
      };
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const res = await saveInvoiceTemplateSettingsToSupabase(settings, currentUser?.fullName || 'Admin');
      setSettings(res.settings);
      if (res.syncError) {
        showToast?.(`Tersimpan di lokal, namun gagal sinkron ke Supabase (${res.syncError}). Jalankan migration_app_settings.sql di Supabase.`, 'warning');
      } else {
        showToast?.(
          res.syncedToSupabase
            ? 'Pengaturan Template Invoice & Identitas Perusahaan tersimpan dan tersinkron ke Supabase (berlaku di semua komputer)!'
            : 'Pengaturan Template Invoice & Identitas Perusahaan berhasil disimpan di lokal!',
          'success'
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('Reset pengaturan template invoice ke nilai default?')) return;
    const def = resetInvoiceTemplateSettings();
    setSettings(def);
    await saveInvoiceTemplateSettingsToSupabase(def, currentUser?.fullName || 'Admin');
    showToast?.('Template invoice dikembalikan ke default.', 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-50 text-indigo-700 rounded-xl border border-indigo-100">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">Template Dokumen — Invoice Penjualan</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Atur identitas perusahaan, logo, desain template A4, kolom tabel, rekening pembayaran, dan tanda tangan resmi
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPreviewOpen(true)}
            className="px-3.5 py-2 text-xs font-bold border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded-xl flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" /> Preview Invoice
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-xl flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Default
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" /> Simpan Pengaturan
          </button>
        </div>
      </div>

      {/* 1. Pilih Desain Template Awal */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-800">1. Pilihan Desain Template Invoice</h3>
            <p className="text-xs text-slate-500">Perubahan desain tidak mengubah jurnal atau transaksi yang sudah terposting.</p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <label className="flex items-center gap-2 font-bold text-slate-700">
              Warna Utama:
              <input
                type="color"
                value={settings.primaryColor}
                onChange={(e) => setSettings(prev => ({ ...prev, primaryColor: e.target.value }))}
                className="w-8 h-8 rounded cursor-pointer border border-slate-300"
              />
            </label>
            <select
              value={settings.paperOrientation}
              onChange={(e) => setSettings(prev => ({ ...prev, paperOrientation: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
            >
              <option value="portrait">Kertas A4 Portrait</option>
              <option value="landscape">Kertas A4 Landscape</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {INVOICE_TEMPLATES.map(tpl => {
            const selected = settings.templateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSettings(prev => ({ ...prev, templateId: tpl.id, primaryColor: tpl.defaultColor }))}
                className={`text-left p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                  selected ? 'border-emerald-600 ring-2 ring-emerald-500/20 bg-emerald-50/30' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">{tpl.name}</span>
                    {selected && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                        <Check className="w-3 h-3" /> Dipilih
                      </span>
                    )}
                  </div>
                  <div className="h-16 rounded-lg border border-slate-200 p-2 bg-white flex flex-col justify-between">
                    <div className="h-4 rounded px-2 flex items-center justify-between" style={{ backgroundColor: tpl.headerBg, color: tpl.headerText }}>
                      <span className="text-[9px] font-bold">COMPANY</span>
                      <span className="text-[8px] font-black px-1.5 rounded" style={{ backgroundColor: tpl.defaultColor, color: '#fff' }}>INVOICE</span>
                    </div>
                    <div className="h-2.5 rounded" style={{ backgroundColor: tpl.tableHeaderBg }} />
                    <div className="h-1.5 w-2/3 rounded bg-slate-200" />
                  </div>
                  <p className="text-xs text-slate-600">{tpl.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Identitas Perusahaan & Logo */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-600" /> 2. Identitas &amp; Logo Perusahaan
          </h3>

          <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            {settings.logoDataUrl ? (
              <img src={settings.logoDataUrl} alt="Logo" className="h-14 w-auto object-contain rounded-lg border bg-white p-1" />
            ) : (
              <div className="h-14 w-14 rounded-xl bg-slate-200 flex items-center justify-center text-slate-500">
                <Building2 className="w-6 h-6" />
              </div>
            )}
            <div className="flex-1 space-y-2 text-xs">
              <div className="flex flex-wrap gap-2">
                <label className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg font-bold cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" /> Unggah Logo
                  <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                </label>
                {settings.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setSettings(prev => ({ ...prev, logoDataUrl: '' }))}
                    className="px-2.5 py-1.5 border border-rose-200 text-rose-700 rounded-lg font-semibold hover:bg-rose-50"
                  >
                    Hapus Logo
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <select
                  value={settings.logoSize}
                  onChange={(e) => setSettings(prev => ({ ...prev, logoSize: e.target.value }))}
                  className="px-2.5 py-1 border rounded-lg bg-white"
                >
                  <option value="sm">Ukuran Logo: Kecil</option>
                  <option value="md">Ukuran Logo: Sedang</option>
                  <option value="lg">Ukuran Logo: Besar</option>
                </select>
                <select
                  value={settings.logoPosition}
                  onChange={(e) => setSettings(prev => ({ ...prev, logoPosition: e.target.value }))}
                  className="px-2.5 py-1 border rounded-lg bg-white"
                >
                  <option value="left">Posisi: Kiri</option>
                  <option value="center">Posisi: Tengah</option>
                  <option value="right">Posisi: Kanan</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Nama Perusahaan *</label>
              <input type="text" value={settings.company.name} onChange={(e) => updateCompany('name', e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-slate-50 font-semibold" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Tagline / Sub-Judul</label>
              <input type="text" value={settings.company.tagline} onChange={(e) => updateCompany('tagline', e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Alamat Lengkap *</label>
              <textarea rows={2} value={settings.company.address} onChange={(e) => updateCompany('address', e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nomor Telepon</label>
              <input type="text" value={settings.company.phone} onChange={(e) => updateCompany('phone', e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Email Finance</label>
              <input type="email" value={settings.company.email} onChange={(e) => updateCompany('email', e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Website</label>
              <input type="text" value={settings.company.website} onChange={(e) => updateCompany('website', e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">NPWP Perusahaan</label>
              <input type="text" value={settings.company.npwp} onChange={(e) => updateCompany('npwp', e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-slate-50 font-mono" />
            </div>
          </div>
        </div>

        {/* 3. Kolom, Catatan & Tanda Tangan + 4. Rekening Bank */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Columns className="w-4 h-4 text-blue-600" /> 3. Kolom Tabel, Catatan &amp; Tanda Tangan
            </h3>

            <div className="flex flex-wrap gap-4 text-xs">
              {[
                ['code', 'Tampilkan Kolom Kode'],
                ['unit', 'Tampilkan Kolom Satuan'],
                ['discount', 'Tampilkan Kolom Diskon']
              ].map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={settings.columns?.[k] !== false}
                    onChange={(e) => setSettings(prev => ({ ...prev, columns: { ...prev.columns, [k]: e.target.checked } }))}
                    className="rounded"
                  />
                  {label}
                </label>
              ))}
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Catatan Pembayaran</label>
                <input type="text" value={settings.paymentNotes} onChange={(e) => setSettings(prev => ({ ...prev, paymentNotes: e.target.value }))} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Syarat &amp; Ketentuan Footer</label>
                <input type="text" value={settings.footerTerms} onChange={(e) => setSettings(prev => ({ ...prev, footerTerms: e.target.value }))} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1"><PenTool className="w-3 h-3" /> Nama Pembuat / Finance</label>
                  <input type="text" value={settings.financeOfficerName} onChange={(e) => setSettings(prev => ({ ...prev, financeOfficerName: e.target.value }))} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jabatan Kolom Persetujuan</label>
                  <input type="text" value={settings.financeOfficerTitle} onChange={(e) => setSettings(prev => ({ ...prev, financeOfficerTitle: e.target.value }))} className="w-full px-3 py-2 border rounded-xl bg-slate-50" />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.showApprovalColumn !== false}
                  onChange={(e) => setSettings(prev => ({ ...prev, showApprovalColumn: e.target.checked }))}
                  className="rounded"
                />
                Tampilkan Kolom Tanda Tangan Persetujuan
              </label>
            </div>
          </div>

          {/* 4. Rekening Bank */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-600" /> 4. Rekening Bank Pembayaran ({settings.bankAccounts.length})
            </h3>
            <div className="space-y-2">
              {settings.bankAccounts.map(b => (
                <div key={b.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-start justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{b.bankName}</div>
                    <div className="font-mono text-slate-700">{b.accountNumber} • a/n {b.accountHolder}</div>
                    {b.instructions && <div className="text-[11px] text-slate-500 mt-0.5">{b.instructions}</div>}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setSettings(prev => ({ ...prev, defaultBankId: b.id }))}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                        settings.defaultBankId === b.id ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-300 text-slate-600'
                      }`}
                    >
                      {settings.defaultBankId === b.id ? 'Default' : 'Jadikan Default'}
                    </button>
                    <button type="button" onClick={() => handleRemoveBank(b.id)} className="p-1 text-slate-400 hover:text-rose-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <input type="text" placeholder="Nama Bank (misal: BCA KCU Sudirman)" value={newBank.bankName} onChange={(e) => setNewBank({ ...newBank, bankName: e.target.value })} className="px-3 py-2 border rounded-xl" />
              <input type="text" placeholder="No. Rekening" value={newBank.accountNumber} onChange={(e) => setNewBank({ ...newBank, accountNumber: e.target.value })} className="px-3 py-2 border rounded-xl font-mono" />
              <input type="text" placeholder="Nama Pemilik Rekening" value={newBank.accountHolder} onChange={(e) => setNewBank({ ...newBank, accountHolder: e.target.value })} className="px-3 py-2 border rounded-xl" />
              <div className="flex gap-2">
                <input type="text" placeholder="Instruksi transfer (opsional)" value={newBank.instructions} onChange={(e) => setNewBank({ ...newBank, instructions: e.target.value })} className="flex-1 px-3 py-2 border rounded-xl" />
                <button type="button" onClick={handleAddBank} className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> Tambah
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Live Preview Modal */}
      {isPreviewOpen && (
        <SalesInvoicePrintModal
          invoice={SAMPLE_PREVIEW_INVOICE}
          overrideSettings={settings}
          onClose={() => setIsPreviewOpen(false)}
        />
      )}
    </div>
  );
}

