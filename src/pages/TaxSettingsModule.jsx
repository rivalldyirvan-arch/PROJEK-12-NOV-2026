import React, { useState, useMemo } from 'react';
import {
  Settings,
  Save,
  RotateCcw,
  ReceiptText,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  AlertTriangle,
  Plus,
  History,
  ShieldCheck
} from 'lucide-react';
import { DEFAULT_TAX_SETTINGS, saveTaxSettings } from '../lib/databaseService';
import { normalizeTaxConfig, validateTaxConfiguration } from '../lib/taxConfigService';
import { useAuth } from '../lib/authContext';
import HierarchicalCoaSelect from '../components/HierarchicalCoaSelect';

const SUBMENUS = [
  { id: 'ppn', label: '1. Pengaturan PPN' },
  { id: 'pph', label: '2. Pengaturan PPh' },
  { id: 'purchase-mapping', label: '3. Mapping Pajak Pembelian' },
  { id: 'sales-mapping', label: '4. Mapping Pajak Penjualan' }
];

export default function TaxSettingsModule({
  taxSettings = DEFAULT_TAX_SETTINGS,
  coaList = [],
  onRefresh,
  showToast
}) {
  const { currentUser } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState('ppn');
  const [draft, setDraft] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  const form = useMemo(
    () => normalizeTaxConfig(draft || taxSettings, coaList),
    [draft, taxSettings, coaList]
  );

  const validation = useMemo(
    () => validateTaxConfiguration(form, coaList),
    [form, coaList]
  );

  const activeCoaList = useMemo(
    () => coaList.filter(c => c.isActive !== false),
    [coaList]
  );

  const updateForm = (updater) => {
    setDraft(prev => {
      const base = normalizeTaxConfig(prev || taxSettings, coaList);
      return typeof updater === 'function' ? updater(base) : { ...base, ...updater };
    });
  };

  const getCoaLabel = (code) => {
    if (!code) return 'Belum dikonfigurasi';
    const acc = coaList.find(c => c.code === code);
    return acc ? `${acc.code} — ${acc.name}` : `${code} (tidak ditemukan)`;
  };

  const handlePpnRowChange = (idx, field, val) => {
    updateForm(base => {
      const next = [...base.ppnConfigs];
      next[idx] = { ...next[idx], [field]: val };
      return { ...base, ppnConfigs: next };
    });
  };

  const handleAddPpnRow = () => {
    updateForm(base => ({
      ...base,
      ppnConfigs: [
        ...base.ppnConfigs,
        {
          id: `ppn-custom-${Date.now()}`,
          code: `PPN-${base.ppnConfigs.length + 1}`,
          name: 'Tarif PPN Baru',
          type: 'PPN Masukan',
          rate: 11,
          calculationMethod: 'Exclusive (Tarif × DPP)',
          taxBase: 'Harga Jual / Penggantian (DPP)',
          coaCode: base.purchaseMapping.ppnMasukanAccountCode || '',
          isCreditable: true,
          effectiveFrom: new Date().toISOString().slice(0, 10),
          effectiveTo: '',
          isActive: true
        }
      ]
    }));
  };

  const handlePphRowChange = (idx, field, val) => {
    updateForm(base => {
      const next = [...base.pphConfigs];
      next[idx] = { ...next[idx], [field]: val };
      return { ...base, pphConfigs: next };
    });
  };

  const handlePurchaseMappingChange = (key, val) => {
    updateForm(base => ({
      ...base,
      purchaseMapping: { ...base.purchaseMapping, [key]: val },
      ...(key === 'ppnMasukanAccountCode' ? { ppnMasukanAccountCode: val } : {}),
      ...(key === 'pph21PayableCode' ? { pph21AccountCode: val } : {}),
      ...(key === 'pph22PayableCode' ? { pph22AccountCode: val } : {}),
      ...(key === 'pph23PayableCode' ? { pph23AccountCode: val } : {}),
      ...(key === 'pph26PayableCode' ? { pph26AccountCode: val } : {}),
      ...(key === 'pph42PayableCode' ? { pph42AccountCode: val } : {})
    }));
  };

  const handleSalesMappingChange = (key, val) => {
    updateForm(base => ({
      ...base,
      salesMapping: { ...base.salesMapping, [key]: val },
      ...(key === 'ppnKeluaranAccountCode' ? { ppnKeluaranAccountCode: val } : {})
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!validation.isValid) {
      showToast?.('Validasi konfigurasi gagal: ' + validation.errors[0], 'error');
      return;
    }
    setIsSaving(true);
    try {
      await saveTaxSettings(form, currentUser, coaList);
      setDraft(null);
      showToast?.('Pengaturan Pajak & COA berhasil disimpan dan diterapkan ke Pembelian & Penjualan!', 'success');
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast?.(err?.message || 'Gagal menyimpan pengaturan pajak', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(normalizeTaxConfig({}, coaList));
  };

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-800">Pengaturan Pajak & COA</h2>
            <p className="text-xs text-slate-500">
              Konfigurasi terpusat PPN, PPh, serta mapping COA otomatis untuk Pembelian & Penjualan (tidak mengubah jurnal historis)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
          <button
            type="button"
            disabled={isSaving || !validation.isValid}
            onClick={handleSave}
            className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {isSaving ? 'Menyimpan...' : 'Simpan Konfigurasi'}
          </button>
        </div>
      </div>

      {/* Validation Alerts */}
      {validation.errors.length > 0 && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 space-y-1">
          <div className="font-extrabold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            Validasi Konfigurasi Pajak & COA Perlu Diperbaiki:
          </div>
          <ul className="list-disc pl-5 space-y-0.5">
            {validation.errors.map((err, i) => <li key={i}>{err}</li>)}
          </ul>
        </div>
      )}
      {validation.warnings.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            Catatan Akuntansi:
          </div>
          <ul className="list-disc pl-5 space-y-0.5">
            {validation.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      {/* 4 Submenu Navigation */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        {SUBMENUS.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeSubTab === tab.id
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        {/* SUBMENU 1: PENGATURAN PPN */}
        {activeSubTab === 'ppn' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  <ReceiptText className="w-4 h-4 text-emerald-600" />
                  Submenu 1 — Pengaturan PPN (Masukan & Keluaran)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Mendukung multi-tarif (1,1%, 11%, 12%), kredit pajak, periode berlaku, dan pemetaan ke Master COA aktif. Konfigurasi lama cukup dinonaktifkan agar transaksi historis tetap aman.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddPpnRow}
                className="px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Tarif PPN
              </button>
            </div>

            <div className="space-y-3">
              {form.ppnConfigs.map((cfg, idx) => (
                <div key={cfg.id || idx} className={`p-3.5 rounded-xl border text-xs space-y-3 ${cfg.isActive ? 'bg-slate-50/70 border-slate-200' : 'bg-slate-100/70 border-slate-200 opacity-70'}`}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Kode Pajak</label>
                      <input
                        type="text"
                        value={cfg.code}
                        onChange={(e) => handlePpnRowChange(idx, 'code', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono font-bold"
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Nama Pajak</label>
                      <input
                        type="text"
                        value={cfg.name}
                        onChange={(e) => handlePpnRowChange(idx, 'name', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Jenis PPN</label>
                      <select
                        value={cfg.type}
                        onChange={(e) => handlePpnRowChange(idx, 'type', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      >
                        <option value="PPN Masukan">PPN Masukan</option>
                        <option value="PPN Keluaran">PPN Keluaran</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tarif (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={cfg.rate}
                        onChange={(e) => handlePpnRowChange(idx, 'rate', Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
                    <div className="lg:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Akun COA (Master COA)</label>
                      <HierarchicalCoaSelect
                        dialogTitle={`Pilih COA untuk ${cfg.name}`}
                        accounts={activeCoaList}
                        value={cfg.coaCode || ''}
                        onChange={(val) => handlePpnRowChange(idx, 'coaCode', val)}
                        placeholder="Pilih Akun COA PPN..."
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Status Kredit Pajak</label>
                      <select
                        value={cfg.isCreditable ? 'creditable' : 'non_creditable'}
                        onChange={(e) => handlePpnRowChange(idx, 'isCreditable', e.target.value === 'creditable')}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      >
                        <option value="creditable">Dapat Dikreditkan</option>
                        <option value="non_creditable">Tidak Dapat Dikreditkan</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Mulai Berlaku</label>
                      <input
                        type="date"
                        value={cfg.effectiveFrom || ''}
                        onChange={(e) => handlePpnRowChange(idx, 'effectiveFrom', e.target.value)}
                        className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-300">
                      <span className="text-[11px] font-bold text-slate-700">Status:</span>
                      <button
                        type="button"
                        onClick={() => handlePpnRowChange(idx, 'isActive', !cfg.isActive)}
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                          cfg.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {cfg.isActive ? 'Aktif' : 'Nonaktif'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUBMENU 2: PENGATURAN PPh */}
        {activeSubTab === 'pph' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                <ReceiptText className="w-4 h-4 text-purple-600" />
                Submenu 2 — Pengaturan PPh (Pasal 21, 22, 23, 26 & Final 4(2))
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Memisahkan akun <strong>Hutang PPh</strong> (dipotong perusahaan dari vendor) dengan <strong>PPh Dibayar Dimuka / Kredit Pajak</strong> (dipotong pelanggan dari penghasilan perusahaan).
              </p>
            </div>

            <div className="space-y-3">
              {form.pphConfigs.map((cfg, idx) => (
                <div key={cfg.id || idx} className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-xs space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Jenis & Kode</label>
                      <div className="px-2.5 py-1.5 bg-purple-50 border border-purple-200 rounded-lg font-mono font-bold text-purple-800">
                        {cfg.pphType} ({cfg.code})
                      </div>
                    </div>
                    <div className="lg:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Nama & Dasar Pengenaan Pajak</label>
                      <input
                        type="text"
                        value={cfg.name}
                        onChange={(e) => handlePphRowChange(idx, 'name', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tarif Acuan (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={cfg.rate}
                        onChange={(e) => handlePphRowChange(idx, 'rate', Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Sifat Pajak</label>
                      <select
                        value={cfg.taxNature}
                        onChange={(e) => handlePphRowChange(idx, 'taxNature', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      >
                        <option value="Tidak Final (Kredit Pajak)">Tidak Final (Kredit Pajak)</option>
                        <option value="Final">Final</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-2.5 rounded-lg bg-rose-50/50 border border-rose-200 space-y-1">
                      <label className="block text-[10px] font-bold text-rose-800 uppercase">
                        Akun COA Hutang PPh (Dipotong dari Vendor — Liabilitas)
                      </label>
                      <HierarchicalCoaSelect
                        dialogTitle={`Pilih COA Hutang ${cfg.pphType}`}
                        accounts={activeCoaList}
                        value={cfg.payableCoaCode || ''}
                        onChange={(val) => handlePphRowChange(idx, 'payableCoaCode', val)}
                        placeholder="Pilih COA Hutang PPh..."
                      />
                    </div>
                    <div className="p-2.5 rounded-lg bg-blue-50/50 border border-blue-200 space-y-1">
                      <label className="block text-[10px] font-bold text-blue-800 uppercase">
                        Akun COA PPh Dibayar Dimuka (Dipotong Pelanggan — Aset)
                      </label>
                      <HierarchicalCoaSelect
                        dialogTitle={`Pilih COA ${cfg.pphType} Dibayar Dimuka`}
                        accounts={activeCoaList}
                        value={cfg.prepaidCoaCode || ''}
                        onChange={(val) => handlePphRowChange(idx, 'prepaidCoaCode', val)}
                        placeholder="Pilih COA PPh Dibayar Dimuka (opsional)..."
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUBMENU 3: MAPPING PAJAK PEMBELIAN */}
        {activeSubTab === 'purchase-mapping' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                <ArrowDownRight className="w-4 h-4 text-emerald-600" />
                Submenu 3 — Mapping Pajak Pembelian (Pengajuan, Hutang Usaha & Pembayaran Vendor)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                COA Beban/HPP produk otomatis mengikuti <strong>Master Produk & Jasa</strong>. Atur COA PPN Masukan, Hutang Usaha, dan Hutang PPh di bawah ini.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {[
                { key: 'ppnMasukanAccountCode', label: 'COA PPN Masukan (Dapat Dikreditkan — Debit Aset)', highlight: 'emerald' },
                { key: 'ppnNonCreditableAccountCode', label: 'COA PPN Masukan Tidak Dapat Dikreditkan (Beban / HPP)', highlight: 'amber' },
                { key: 'apAccountCode', label: 'COA Hutang Usaha Vendor (Kredit Liabilitas)', highlight: 'rose' },
                { key: 'pph21PayableCode', label: 'COA Hutang PPh Pasal 21' },
                { key: 'pph22PayableCode', label: 'COA Hutang PPh Pasal 22' },
                { key: 'pph23PayableCode', label: 'COA Hutang PPh Pasal 23' },
                { key: 'pph26PayableCode', label: 'COA Hutang PPh Pasal 26' },
                { key: 'pph42PayableCode', label: 'COA Hutang PPh Final Pasal 4 Ayat (2)' }
              ].map(item => (
                <div
                  key={item.key}
                  className={`p-3.5 rounded-xl border space-y-1.5 ${
                    item.highlight === 'emerald'
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : item.highlight === 'rose'
                      ? 'bg-rose-50/40 border-rose-200'
                      : item.highlight === 'amber'
                      ? 'bg-amber-50/40 border-amber-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <label className="block font-bold text-slate-700 uppercase text-[10px]">{item.label}</label>
                  <HierarchicalCoaSelect
                    dialogTitle={`Pilih ${item.label}`}
                    accounts={activeCoaList}
                    value={form.purchaseMapping[item.key] || ''}
                    onChange={(val) => handlePurchaseMappingChange(item.key, val)}
                    placeholder="Pilih Akun dari Master COA..."
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUBMENU 4: MAPPING PAJAK PENJUALAN */}
        {activeSubTab === 'sales-mapping' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-blue-600" />
                Submenu 4 — Mapping Pajak Penjualan (Sales Invoice, Piutang & Kredit Pajak PPh)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                COA Pendapatan otomatis mengikuti <strong>Master Produk & Jasa</strong>. Akun PPh Dibayar Dimuka hanya digunakan saat pelanggan memotong PPh dari penghasilan perusahaan.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {[
                { key: 'ppnKeluaranAccountCode', label: 'COA PPN Keluaran / Hutang PPN (Kredit Liabilitas)', highlight: 'blue' },
                { key: 'arAccountCode', label: 'COA Piutang Usaha (Debit Aset)', highlight: 'emerald' },
                { key: 'pph21PrepaidCode', label: 'COA PPh 21 Dibayar Dimuka (Jika Relevan)' },
                { key: 'pph22PrepaidCode', label: 'COA PPh 22 Dibayar Dimuka' },
                { key: 'pph23PrepaidCode', label: 'COA PPh 23 Dibayar Dimuka' },
                { key: 'pph26PrepaidCode', label: 'COA PPh 26 Dibayar Dimuka' },
                { key: 'pph42PrepaidCode', label: 'COA PPh Final Dibayar Dimuka' }
              ].map(item => (
                <div
                  key={item.key}
                  className={`p-3.5 rounded-xl border space-y-1.5 ${
                    item.highlight === 'blue'
                      ? 'bg-blue-50/50 border-blue-200'
                      : item.highlight === 'emerald'
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <label className="block font-bold text-slate-700 uppercase text-[10px]">{item.label}</label>
                  <HierarchicalCoaSelect
                    dialogTitle={`Pilih ${item.label}`}
                    accounts={activeCoaList}
                    value={form.salesMapping[item.key] || ''}
                    onChange={(val) => handleSalesMappingChange(item.key, val)}
                    placeholder="Pilih Akun dari Master COA..."
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ringkasan Koneksi Jurnal Pajak Aktif */}
        <div className="bg-slate-900 text-slate-200 rounded-2xl p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-400 font-bold uppercase tracking-wider text-[11px]">
              <ShieldCheck className="w-4 h-4" />
              <span>Ringkasan Koneksi Jurnal Pajak & COA Aktif</span>
            </div>
            {validation.isValid && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> Valid
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div>
              <span className="text-slate-400 text-[10px] uppercase">Debit PPN Masukan (Beli)</span>
              <div className="font-mono font-bold text-emerald-300">{getCoaLabel(form.purchaseMapping.ppnMasukanAccountCode)}</div>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] uppercase">Kredit Hutang Usaha</span>
              <div className="font-mono font-bold text-rose-300">{getCoaLabel(form.purchaseMapping.apAccountCode)}</div>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] uppercase">Kredit PPN Keluaran (Jual)</span>
              <div className="font-mono font-bold text-blue-300">{getCoaLabel(form.salesMapping.ppnKeluaranAccountCode)}</div>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] uppercase">Debit Piutang Usaha</span>
              <div className="font-mono font-bold text-teal-300">{getCoaLabel(form.salesMapping.arAccountCode)}</div>
            </div>
          </div>
        </div>

        {/* Histori Perubahan Konfigurasi */}
        {form.changeHistory.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-2 text-xs">
            <div className="font-bold text-slate-700 flex items-center gap-1.5">
              <History className="w-4 h-4 text-slate-500" />
              Histori Perubahan Konfigurasi Pajak ({form.changeHistory.length})
            </div>
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {form.changeHistory.map(h => (
                <div key={h.id} className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100 text-[11px]">
                  <span className="text-slate-700">{h.summary}</span>
                  <span className="text-slate-400 whitespace-nowrap">{h.actor} • {h.timestamp?.slice(0, 16).replace('T', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
