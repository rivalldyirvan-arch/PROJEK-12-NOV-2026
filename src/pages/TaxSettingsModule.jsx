import React, { useState, useEffect } from 'react';
import { Settings, Save, RotateCcw, ReceiptText, ArrowDownRight, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { DEFAULT_TAX_SETTINGS, saveTaxSettings } from '../lib/databaseService';
import { useAuth } from '../lib/authContext';
import HierarchicalCoaSelect from '../components/HierarchicalCoaSelect';

export default function TaxSettingsModule({
  taxSettings = DEFAULT_TAX_SETTINGS,
  coaList = [],
  onRefresh,
  showToast
}) {
  const { currentUser } = useAuth();
  const [form, setForm] = useState({ ...DEFAULT_TAX_SETTINGS, ...taxSettings });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setForm({ ...DEFAULT_TAX_SETTINGS, ...taxSettings });
  }, [taxSettings]);

  const getCoaLabel = (code) => {
    const acc = coaList.find(c => c.code === code);
    return acc ? `${acc.code} — ${acc.name}` : code || '-';
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await saveTaxSettings(form, currentUser);
      showToast?.('Pengaturan COA PPN & PPh berhasil disimpan dan diterapkan ke Pembelian & Penjualan!', 'success');
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast?.(err?.message || 'Gagal menyimpan pengaturan pajak', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setForm({ ...DEFAULT_TAX_SETTINGS });
  };

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-800">Pengaturan Pajak (COA PPN & PPh)</h2>
            <p className="text-xs text-slate-500">
              Atur pemetaan akun COA PPN Masukan (Pembelian), Hutang PPN (Penjualan), dan akun PPh agar jurnal otomatis akurat
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        {/* 1. Pengaturan PPN */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <ReceiptText className="w-4 h-4 text-emerald-600" />
            <h3 className="text-sm font-extrabold text-slate-800">1. Pengaturan Akun COA PPN</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* PPN Masukan (Pembelian) */}
            <div className="p-4 rounded-xl bg-emerald-50/40 border border-emerald-200 space-y-2.5">
              <div className="flex items-center gap-2">
                <ArrowDownRight className="w-4 h-4 text-emerald-700" />
                <span className="text-xs font-extrabold text-slate-800 uppercase">
                  PPN Pembelian → COA PPN Masukan (Debit)
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Digunakan otomatis pada jurnal <strong>Modul Pembelian & Pengajuan</strong> saat transaksi mengandung PPN (1.1%, 11%, 12%).
              </p>
              <HierarchicalCoaSelect
                required
                dialogTitle="Pilih Akun COA PPN Masukan (Pembelian)"
                accounts={coaList}
                value={form.ppnMasukanAccountCode}
                onChange={(val) => setForm({ ...form, ppnMasukanAccountCode: val })}
                placeholder="Pilih Akun COA PPN Masukan..."
              />
            </div>

            {/* PPN Keluaran / Hutang PPN (Penjualan) */}
            <div className="p-4 rounded-xl bg-blue-50/40 border border-blue-200 space-y-2.5">
              <div className="flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-blue-700" />
                <span className="text-xs font-extrabold text-slate-800 uppercase">
                  PPN Penjualan → COA Hutang PPN (Kredit)
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Digunakan otomatis pada jurnal <strong>Modul Penjualan & Piutang</strong> saat faktur penjualan mengenakan PPN (1.1%, 11%, 12%).
              </p>
              <HierarchicalCoaSelect
                required
                dialogTitle="Pilih Akun COA Hutang PPN (Penjualan)"
                accounts={coaList}
                value={form.ppnKeluaranAccountCode}
                onChange={(val) => setForm({ ...form, ppnKeluaranAccountCode: val })}
                placeholder="Pilih Akun COA Hutang PPN..."
              />
            </div>
          </div>
        </div>

        {/* 2. Pengaturan PPh */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <ReceiptText className="w-4 h-4 text-purple-600" />
            <h3 className="text-sm font-extrabold text-slate-800">2. Pengaturan Akun COA Pemotongan PPh</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {[
              { key: 'pph21AccountCode', label: 'COA Hutang PPh 21 (Tenaga Ahli / Karyawan)' },
              { key: 'pph22AccountCode', label: 'COA Hutang PPh 22 (Pengadaan Barang)' },
              { key: 'pph23AccountCode', label: 'COA Hutang PPh 23 (Jasa & Sewa)' },
              { key: 'pph25AccountCode', label: 'COA Hutang PPh 25 (Angsuran)' },
              { key: 'pph42AccountCode', label: 'COA Hutang PPh Final Pasal 4 Ayat (2)' }
            ].map(item => (
              <div key={item.key} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <label className="block font-bold text-slate-700 uppercase text-[11px]">{item.label}</label>
                <HierarchicalCoaSelect
                  dialogTitle={`Pilih ${item.label}`}
                  accounts={coaList}
                  value={form[item.key]}
                  onChange={(val) => setForm({ ...form, [item.key]: val })}
                  placeholder="Pilih Akun COA..."
                />
              </div>
            ))}
          </div>
        </div>

        {/* Live Mapping Summary */}
        <div className="bg-slate-900 text-slate-200 rounded-2xl p-5 space-y-2 text-xs">
          <div className="flex items-center gap-2 text-emerald-400 font-bold uppercase tracking-wider text-[11px]">
            <CheckCircle2 className="w-4 h-4" />
            <span>Ringkasan Koneksi Jurnal Pajak Aktif</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <div>
              <span className="text-slate-400">Pembelian (Debit PPN Masukan):</span>
              <div className="font-mono font-bold text-emerald-300">{getCoaLabel(form.ppnMasukanAccountCode)}</div>
            </div>
            <div>
              <span className="text-slate-400">Penjualan (Kredit Hutang PPN):</span>
              <div className="font-mono font-bold text-blue-300">{getCoaLabel(form.ppnKeluaranAccountCode)}</div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {isSaving ? 'Menyimpan...' : 'Simpan Pengaturan Pajak'}
          </button>
        </div>
      </form>
    </div>
  );
}
