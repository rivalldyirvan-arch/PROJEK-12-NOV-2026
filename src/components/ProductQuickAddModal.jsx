import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Package, Layers, Tag, ArrowDownRight, ArrowUpRight, X } from 'lucide-react';
import { saveProduct } from '../lib/databaseService';
import HierarchicalCoaSelect from './HierarchicalCoaSelect';
import { COMMON_UNITS, PRODUCT_CATEGORIES } from '../pages/ProductModule';

export default function ProductQuickAddModal({
  isOpen,
  onClose,
  onSaved,
  productList = [],
  coaList = [],
  defaultUnit = 'Pcs',
  defaultProductType = 'Barang',
  defaultCoaCode = '6-1006',
  defaultIsSold = false,
  showToast
}) {
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    code: '',
    name: '',
    description: '',
    unit: defaultUnit,
    category: 'Lain-lain / Operasional',
    productType: defaultProductType,
    isPurchased: true,
    purchasePrice: 0,
    purchaseAccountCode: defaultCoaCode,
    purchaseTaxType: 11,
    defaultPphType: 'Non-PPh',
    isSold: defaultIsSold,
    sellingPrice: 0,
    salesAccountCode: '4-1001',
    salesTaxType: 11,
    isActive: true
  });

  useEffect(() => {
    if (!isOpen) return;
    const prdNums = productList.map(p => {
      const m = String(p.code || '').match(/^PRD-(\d+)$/i);
      return m ? parseInt(m[1], 10) : 0;
    });
    const nextNum = String(Math.max(productList.length, ...prdNums, 0) + 1).padStart(3, '0');
    setFormData({
      code: `PRD-${nextNum}`,
      name: '',
      description: '',
      unit: defaultUnit,
      category: 'Lain-lain / Operasional',
      productType: defaultProductType,
      isPurchased: true,
      purchasePrice: 0,
      purchaseAccountCode: defaultCoaCode,
      purchaseTaxType: 11,
      defaultPphType: 'Non-PPh',
      isSold: defaultIsSold,
      sellingPrice: 0,
      salesAccountCode: '4-1001',
      salesTaxType: 11,
      isActive: true
    });
  }, [isOpen, productList, defaultUnit, defaultProductType, defaultCoaCode, defaultIsSold]);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      showToast?.('Nama Produk / Jasa wajib diisi!', 'error');
      return;
    }
    if (!formData.code.trim()) {
      showToast?.('Kode Produk wajib diisi!', 'error');
      return;
    }
    if (!formData.purchaseAccountCode) {
      showToast?.('Akun COA Debit wajib dipilih!', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const saved = await saveProduct({
        ...formData,
        id: `prod-${Date.now()}`,
        code: formData.code.trim(),
        name: formData.name.trim(),
        unit: formData.unit.trim() || 'Pcs',
        isPurchased: true,
        purchasePrice: Number(formData.purchasePrice) || 0,
        purchaseTaxType: Number(formData.purchaseTaxType) || 0,
        sellingPrice: Number(formData.sellingPrice) || 0,
        salesTaxType: Number(formData.salesTaxType) || 0,
        isActive: formData.isActive !== false
      });
      await onSaved?.(saved);
      onClose?.();
    } catch (err) {
      showToast?.(err?.message || 'Gagal menyimpan produk baru', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9950] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 overflow-hidden">
      <div className="bg-white rounded-2xl w-[96vw] sm:w-[90vw] max-w-[1200px] h-[92vh] max-h-[92vh] overflow-hidden shadow-2xl border border-slate-200 flex flex-col animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 md:p-5 border-b border-slate-200 flex items-center justify-between flex-shrink-0 bg-white">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-800">Daftarkan Produk & Jasa Baru</h3>
              <p className="text-xs text-slate-500">
                Tersimpan ke Master Produk & Jasa dan langsung dipilih tanpa menghapus data yang sedang diinput
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body + Fixed Footer */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="p-5 md:p-6 space-y-5 flex-1 overflow-y-auto min-h-0 text-xs">
            {/* 1. Informasi Produk */}
            <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3.5">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                <Tag className="w-4 h-4 text-emerald-600" />
                <span className="font-bold text-slate-800 uppercase tracking-wider">1. Informasi Produk & Jasa</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Kode Produk *</label>
                  <input
                    type="text"
                    required
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono font-bold"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 uppercase mb-1">Nama Produk / Jasa *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Tiket Pesawat Garuda / Sewa Bus / Hotel"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Jenis *</label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { val: 'Barang', label: 'Produk', icon: Package },
                      { val: 'Jasa', label: 'Jasa', icon: Layers }
                    ].map(opt => {
                      const Icon = opt.icon;
                      const active = formData.productType === opt.val;
                      return (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => setFormData({ ...formData, productType: opt.val })}
                          className={`py-2 px-2 rounded-lg border font-bold flex items-center justify-center gap-1 cursor-pointer ${
                            active ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 uppercase mb-1">Kategori Produk</label>
                  <input
                    type="text"
                    list="quick-prod-categories"
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                  />
                  <datalist id="quick-prod-categories">
                    {PRODUCT_CATEGORIES.map(c => <option key={c} value={c} />)}
                  </datalist>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Satuan *</label>
                  <input
                    type="text"
                    list="quick-prod-units"
                    required
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-semibold"
                  />
                  <datalist id="quick-prod-units">
                    {COMMON_UNITS.map(u => <option key={u} value={u} />)}
                  </datalist>
                </div>
              </div>
            </div>

            {/* 2. Akuntansi (COA Debit, COA Kredit Opsional, PPN, PPh Opsional) */}
            <div className="bg-emerald-50/40 p-4 rounded-xl border border-emerald-200 space-y-3.5">
              <div className="flex items-center gap-2 border-b border-emerald-200 pb-2">
                <ArrowDownRight className="w-4 h-4 text-emerald-700" />
                <span className="font-bold text-slate-800 uppercase tracking-wider">2. Akuntansi & Pajak</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Akun COA Debit *</label>
                  <HierarchicalCoaSelect
                    required
                    dialogTitle="Pilih Akun COA Debit"
                    accounts={coaList}
                    value={formData.purchaseAccountCode}
                    onChange={(val, meta) =>
                      setFormData({
                        ...formData,
                        purchaseAccountCode: val,
                        purchaseCoaId: meta?.coa_id || val
                      })
                    }
                    placeholder="Pilih Akun COA Debit..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Default Harga Beli (Opsional)</label>
                  <input
                    type="number"
                    min="0"
                    value={formData.purchasePrice}
                    onChange={(e) => setFormData({ ...formData, purchasePrice: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Pajak PPN</label>
                    <select
                      value={formData.purchaseTaxType}
                      onChange={(e) => setFormData({ ...formData, purchaseTaxType: Number(e.target.value) })}
                      className="w-full px-2 py-2 bg-white border border-slate-300 rounded-lg font-bold"
                    >
                      <option value={0}>0% (Non-PPN)</option>
                      <option value={1.1}>PPN 1.1%</option>
                      <option value={11}>PPN 11%</option>
                      <option value={12}>PPN 12%</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1">Pajak PPh (Ops)</label>
                    <select
                      value={formData.defaultPphType}
                      onChange={(e) => setFormData({ ...formData, defaultPphType: e.target.value })}
                      className="w-full px-2 py-2 bg-white border border-slate-300 rounded-lg font-bold"
                    >
                      <option value="Non-PPh">Non-PPh</option>
                      <option value="PPh 21">PPh 21</option>
                      <option value="PPh 22">PPh 22</option>
                      <option value="PPh 23">PPh 23</option>
                      <option value="PPh 4(2)">PPh 4(2)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Optional Sales / COA Kredit */}
              <div className="pt-2 border-t border-emerald-200/70">
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={formData.isSold}
                    onChange={(e) => setFormData({ ...formData, isSold: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600"
                  />
                  <ArrowUpRight className="w-3.5 h-3.5 text-blue-600" />
                  <span>Aktifkan Akun COA Kredit Penjualan (jika produk/jasa ini juga dijual)</span>
                </label>

                {formData.isSold && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
                    <div>
                      <label className="block font-bold text-slate-700 uppercase mb-1">Akun COA Kredit (Penjualan)</label>
                      <HierarchicalCoaSelect
                        dialogTitle="Pilih Akun COA Kredit Penjualan"
                        accounts={coaList}
                        value={formData.salesAccountCode}
                        onChange={(val) => setFormData({ ...formData, salesAccountCode: val })}
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 uppercase mb-1">Harga Jual (Opsional)</label>
                      <input
                        type="number"
                        min="0"
                        value={formData.sellingPrice}
                        onChange={(e) => setFormData({ ...formData, sellingPrice: Number(e.target.value) || 0 })}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Informasi Tambahan */}
            <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3">
              <label className="block font-bold text-slate-700 uppercase">3. Informasi Tambahan & Deskripsi</label>
              <textarea
                rows={2}
                placeholder="Deskripsi atau catatan produk/jasa (opsional)..."
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="w-4 h-4 rounded text-emerald-600"
                />
                <span>Status Aktif (produk/jasa langsung tersedia di seluruh modul)</span>
              </label>
            </div>
          </div>

          {/* Fixed Footer */}
          <div className="px-5 md:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex-shrink-0 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl cursor-pointer"
            >
              {isSaving ? 'Menyimpan...' : 'Simpan Produk'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
