import React, { useState, useMemo, useEffect } from 'react';
import {
  FileSpreadsheet,
  Plus,
  Printer,
  Banknote,
  Search,
  X,
  CheckCircle2,
  Ban
} from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import {
  generateBillingSummaryNumber,
  enrichBillingSummary,
  buildActiveBillingSummaryByInvoiceMap,
  saveBillingSummary,
  cancelBillingSummary
} from '../lib/billingSummaryService';
import SearchableSelect from './SearchableSelect';
import BillingSummaryPrintModal from './BillingSummaryPrintModal';

export default function BillingSummaryTab({
  billingSummaries = [],
  salesInvoices = [],
  customers = [],
  initialSelectedInvoiceIds = [],
  onClearInitialSelection,
  onPayInvoices,
  onRefreshSummaries,
  currentUser,
  showToast
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('Semua');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSummary, setEditingSummary] = useState(null);
  const [viewingSummary, setViewingSummary] = useState(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    summaryNumber: '',
    summaryDate: today,
    dueDate: today,
    customerId: '',
    customerName: '',
    billingAddress: '',
    title: '',
    notes: '',
    invoiceIds: []
  });

  // Buka form otomatis jika pengguna memilih beberapa faktur dari tab Faktur Penjualan
  useEffect(() => {
    if (Array.isArray(initialSelectedInvoiceIds) && initialSelectedInvoiceIds.length > 0) {
      const pickedInvoices = salesInvoices.filter(inv => initialSelectedInvoiceIds.includes(inv.id));
      const firstInv = pickedInvoices[0];
      const matchedCust = customers.find(c => c.id === firstInv?.customerId || c.name === firstInv?.customerName);
      setEditingSummary(null);
      setForm({
        summaryNumber: generateBillingSummaryNumber(today, billingSummaries),
        summaryDate: today,
        dueDate: today,
        customerId: matchedCust?.id || firstInv?.customerId || '',
        customerName: matchedCust?.name || firstInv?.customerName || '',
        billingAddress: matchedCust?.address || firstInv?.billingAddress || '',
        title: `Rekapitulasi Tagihan ${matchedCust?.name || firstInv?.customerName || ''}`.trim(),
        notes: 'Mohon cantumkan nomor Billing Summary pada berita transfer pembayaran.',
        invoiceIds: initialSelectedInvoiceIds
      });
      setIsModalOpen(true);
      onClearInitialSelection?.();
    }
  }, [initialSelectedInvoiceIds, salesInvoices, customers, billingSummaries, today, onClearInitialSelection]);

  const enrichedList = useMemo(
    () => billingSummaries.map(bs => enrichBillingSummary(bs, salesInvoices)),
    [billingSummaries, salesInvoices]
  );

  const activeByInvoiceMap = useMemo(
    () => buildActiveBillingSummaryByInvoiceMap(billingSummaries.filter(b => b.id !== editingSummary?.id)),
    [billingSummaries, editingSummary]
  );

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedList.filter(bs => {
      if (statusFilter !== 'Semua' && bs.computedStatus !== statusFilter) return false;
      if (!q) return true;
      const invNos = bs.linkedInvoices.map(i => i.invoiceNumber).join(' ');
      return `${bs.summaryNumber} ${bs.customerName} ${bs.title} ${invNos}`.toLowerCase().includes(q);
    });
  }, [enrichedList, searchTerm, statusFilter]);

  const kpi = useMemo(() => {
    const active = enrichedList.filter(b => b.computedStatus !== 'Dibatalkan');
    return {
      count: active.length,
      totalAmount: active.reduce((s, b) => s + b.totalAmount, 0),
      totalPaid: active.reduce((s, b) => s + b.totalPaid, 0),
      totalRemaining: active.reduce((s, b) => s + b.totalRemaining, 0)
    };
  }, [enrichedList]);

  // Kandidat invoice yang dapat dipilih di modal
  const candidateInvoices = useMemo(() => {
    const excluded = new Set(['Draft', 'Void', 'Void/Cancelled', 'Dibatalkan', 'Cancelled']);
    return salesInvoices.filter(inv => {
      if (excluded.has(inv.status)) return false;
      // Sembunyikan invoice yang sudah masuk BS aktif lain (kecuali sudah tercentang di BS yang sedang diedit)
      if (activeByInvoiceMap.has(inv.id) && !form.invoiceIds.includes(inv.id)) return false;
      if (form.customerName && inv.customerName !== form.customerName && !form.invoiceIds.includes(inv.id)) {
        return false;
      }
      return true;
    });
  }, [salesInvoices, activeByInvoiceMap, form.customerName, form.invoiceIds]);

  const selectedTotals = useMemo(() => {
    const picked = salesInvoices.filter(i => form.invoiceIds.includes(i.id));
    return {
      count: picked.length,
      totalAmount: picked.reduce((s, i) => s + Number(i.totalAmount || 0), 0),
      totalRemaining: picked.reduce(
        (s, i) => s + Math.max(0, Number(i.remainingAmount ?? (Number(i.totalAmount || 0) - Number(i.paidAmount || 0)))),
        0
      )
    };
  }, [salesInvoices, form.invoiceIds]);

  const handleOpenCreate = () => {
    setEditingSummary(null);
    setForm({
      summaryNumber: generateBillingSummaryNumber(today, billingSummaries),
      summaryDate: today,
      dueDate: today,
      customerId: '',
      customerName: '',
      billingAddress: '',
      title: '',
      notes: 'Mohon cantumkan nomor Billing Summary pada berita transfer pembayaran.',
      invoiceIds: []
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (bs) => {
    setEditingSummary(bs);
    setForm({
      id: bs.id,
      summaryNumber: bs.summaryNumber,
      summaryDate: bs.summaryDate || today,
      dueDate: bs.dueDate || bs.summaryDate || today,
      customerId: bs.customerId || '',
      customerName: bs.customerName || '',
      billingAddress: bs.billingAddress || '',
      title: bs.title || '',
      notes: bs.notes || '',
      invoiceIds: Array.isArray(bs.invoiceIds) ? bs.invoiceIds : []
    });
    setIsModalOpen(true);
  };

  const toggleInvoiceSelection = (inv) => {
    setForm(prev => {
      const exists = prev.invoiceIds.includes(inv.id);
      const nextIds = exists ? prev.invoiceIds.filter(id => id !== inv.id) : [...prev.invoiceIds, inv.id];
      const nextCustomerName = prev.customerName || inv.customerName || '';
      const matchedCust = customers.find(c => c.name === nextCustomerName);
      return {
        ...prev,
        invoiceIds: nextIds,
        customerId: prev.customerId || matchedCust?.id || inv.customerId || '',
        customerName: nextCustomerName,
        billingAddress: prev.billingAddress || matchedCust?.address || inv.billingAddress || '',
        title: prev.title || (nextCustomerName ? `Rekapitulasi Tagihan ${nextCustomerName}` : '')
      };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (form.invoiceIds.length === 0) {
      showToast?.('Pilih minimal 1 faktur penjualan untuk dimasukkan ke Billing Summary.', 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveBillingSummary(form, { salesInvoices, currentUser });
      showToast?.(`Billing Summary ${saved.summaryNumber} (${saved.invoiceIds.length} faktur) berhasil disimpan!`, 'success');
      setIsModalOpen(false);
      await onRefreshSummaries?.();
    } catch (err) {
      showToast?.(err?.message || 'Gagal menyimpan Billing Summary', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (bs) => {
    const reason = window.prompt(`Batalkan Billing Summary ${bs.summaryNumber}? (Faktur penjualan di dalamnya tetap utuh & dapat ditagih terpisah). Alasan:`);
    if (!reason || !reason.trim()) return;
    try {
      await cancelBillingSummary(bs, reason.trim(), currentUser);
      showToast?.(`Billing Summary ${bs.summaryNumber} dibatalkan.`, 'success');
      if (viewingSummary?.id === bs.id) setViewingSummary(null);
      await onRefreshSummaries?.();
    } catch (err) {
      showToast?.(err?.message || 'Gagal membatalkan Billing Summary', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Billing Summary Aktif</div>
          <div className="text-xl font-extrabold font-mono text-indigo-800 mt-1">{kpi.count} Dokumen</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Total Nilai Faktur Tergabung</div>
          <div className="text-xl font-extrabold font-mono text-slate-900 mt-1">{formatRupiah(kpi.totalAmount)}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Total Pembayaran Diterima</div>
          <div className="text-xl font-extrabold font-mono text-emerald-700 mt-1">{formatRupiah(kpi.totalPaid)}</div>
        </div>
        <div className="bg-amber-50/70 p-4 rounded-xl border border-amber-200">
          <div className="text-[11px] font-bold text-amber-800 uppercase">Sisa Tagihan Billing Summary</div>
          <div className="text-xl font-extrabold font-mono text-amber-800 mt-1">{formatRupiah(kpi.totalRemaining)}</div>
        </div>
      </div>

      {/* Filter & Action Toolbar */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nomor BS, nama pelanggan, judul tagihan, atau nomor invoice..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          />
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-semibold"
          >
            <option value="Semua">Semua Status</option>
            <option value="Belum Dibayar">Belum Dibayar</option>
            <option value="Dibayar Sebagian">Dibayar Sebagian</option>
            <option value="Lunas">Lunas</option>
            <option value="Jatuh Tempo">Jatuh Tempo</option>
            <option value="Dibatalkan">Dibatalkan</option>
          </select>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Buat Billing Summary
          </button>
        </div>
      </div>

      {/* Table of Billing Summaries */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[11px]">
                <th className="py-3 px-4">No. Billing Summary</th>
                <th className="py-3 px-4">Tanggal &amp; Tempo</th>
                <th className="py-3 px-4">Pelanggan &amp; Perihal</th>
                <th className="py-3 px-4">Faktur Tergabung</th>
                <th className="py-3 px-4 text-right">Total Tagihan</th>
                <th className="py-3 px-4 text-right">Sisa Piutang</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredList.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <FileSpreadsheet className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    Belum ada Billing Summary. Anda dapat membuatnya dari tombol <strong>Buat Billing Summary</strong> atau dengan mencentang beberapa faktur di tab <strong>Faktur Penjualan</strong>.
                  </td>
                </tr>
              ) : (
                filteredList.map(bs => {
                  const statusBadge =
                    bs.computedStatus === 'Lunas' ? 'bg-teal-100 text-teal-800'
                    : bs.computedStatus === 'Dibatalkan' ? 'bg-slate-200 text-slate-600'
                    : bs.computedStatus === 'Jatuh Tempo' ? 'bg-rose-100 text-rose-800'
                    : bs.computedStatus === 'Dibayar Sebagian' ? 'bg-amber-100 text-amber-800'
                    : 'bg-orange-100 text-orange-800';
                  return (
                    <tr key={bs.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setViewingSummary(bs)}
                          className="font-mono font-bold text-indigo-700 hover:text-indigo-900 hover:underline cursor-pointer"
                        >
                          {bs.summaryNumber}
                        </button>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div>{formatDateIndo(bs.summaryDate)}</div>
                        <div className="text-[10px] text-slate-400">Tempo: {formatDateIndo(bs.dueDate || bs.summaryDate)}</div>
                      </td>
                      <td className="py-3 px-4 max-w-[230px]">
                        <div className="font-semibold text-slate-800 truncate">{bs.customerName}</div>
                        <div className="text-[11px] text-slate-500 truncate">{bs.title}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-[220px]">
                          {bs.linkedInvoices.slice(0, 3).map(inv => (
                            <span key={inv.id} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono text-[10px] font-semibold">
                              {inv.invoiceNumber}
                            </span>
                          ))}
                          {bs.linkedInvoices.length > 3 && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                              +{bs.linkedInvoices.length - 3} lainnya
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatRupiah(bs.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-amber-700 whitespace-nowrap">
                        {formatRupiah(bs.totalRemaining)}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge}`}>
                          {bs.computedStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingSummary(bs)}
                            title="Preview & Cetak PDF Billing Summary"
                            className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" /> Cetak
                          </button>
                          {bs.computedStatus !== 'Lunas' && bs.computedStatus !== 'Dibatalkan' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onPayInvoices?.(bs.linkedInvoices, `Pelunasan Billing Summary ${bs.summaryNumber}`)}
                                className="px-2.5 py-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center gap-1 cursor-pointer"
                              >
                                <Banknote className="w-3 h-3" /> Terima Bayar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(bs)}
                                className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                              >
                                Edit
                              </button>
                            </>
                          )}
                          {bs.computedStatus === 'Lunas' && (
                            <CheckCircle2 className="w-4 h-4 text-teal-600" />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Buat / Edit Billing Summary */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
            <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingSummary ? `Edit Billing Summary (${editingSummary.summaryNumber})` : 'Buat Billing Summary (Pengelompokan Faktur Penagihan)'}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>

            <div className="p-6 space-y-4 text-xs overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Billing Summary *</label>
                  <input
                    type="text"
                    required
                    value={form.summaryNumber}
                    onChange={(e) => setForm({ ...form, summaryNumber: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tanggal Penagihan *</label>
                  <input
                    type="date"
                    required
                    value={form.summaryDate}
                    onChange={(e) => setForm({ ...form, summaryDate: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jatuh Tempo</label>
                  <input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Filter / Pilih Pelanggan *</label>
                  {customers.length > 0 ? (
                    <SearchableSelect
                      clearable
                      options={customers.map(c => ({ value: c.id, label: c.name, code: c.code }))}
                      value={form.customerId}
                      onChange={(val) => {
                        const c = customers.find(x => x.id === val);
                        setForm(prev => ({
                          ...prev,
                          customerId: val || '',
                          customerName: c?.name || '',
                          billingAddress: c?.address || prev.billingAddress,
                          title: c?.name ? `Rekapitulasi Tagihan ${c.name}` : prev.title,
                          invoiceIds: val ? prev.invoiceIds.filter(id => {
                            const inv = salesInvoices.find(i => i.id === id);
                            return inv?.customerName === c?.name;
                          }) : prev.invoiceIds
                        }));
                      }}
                      placeholder="Pilih pelanggan untuk memfilter faktur..."
                    />
                  ) : (
                    <input
                      type="text"
                      required
                      placeholder="Nama Pelanggan"
                      value={form.customerName}
                      onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  )}
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Perihal / Judul Penagihan *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Rekap Tagihan Tiket & Visa Periode Desember 2026"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Alamat Penagihan</label>
                  <input
                    type="text"
                    value={form.billingAddress}
                    onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
                    placeholder="Alamat pelanggan..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Catatan Penagihan</label>
                  <input
                    type="text"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Checklist Faktur Penjualan */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-4 py-2.5 flex items-center justify-between border-b border-slate-200">
                  <span className="font-bold text-slate-800">
                    Pilih Faktur Penjualan untuk Digabungkan ({selectedTotals.count} dipilih)
                  </span>
                  {candidateInvoices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected = candidateInvoices.every(i => form.invoiceIds.includes(i.id));
                        setForm(prev => ({
                          ...prev,
                          invoiceIds: allSelected ? [] : candidateInvoices.map(i => i.id),
                          customerName: prev.customerName || candidateInvoices[0]?.customerName || '',
                          title: prev.title || `Rekapitulasi Tagihan ${prev.customerName || candidateInvoices[0]?.customerName || ''}`.trim()
                        }));
                      }}
                      className="text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                    >
                      {candidateInvoices.every(i => form.invoiceIds.includes(i.id)) ? 'Hapus Semua Pilihan' : 'Pilih Semua Faktur Tampil'}
                    </button>
                  )}
                </div>
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-3 w-10 text-center">Pilih</th>
                        <th className="py-2 px-3">No. Invoice</th>
                        <th className="py-2 px-3">Tanggal</th>
                        <th className="py-2 px-3">Pelanggan</th>
                        <th className="py-2 px-3">Keterangan</th>
                        <th className="py-2 px-3 text-right">Total</th>
                        <th className="py-2 px-3 text-right">Sisa Piutang</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {candidateInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            Tidak ada faktur aktif yang tersedia (faktur Draft/Void atau yang sudah masuk Billing Summary lain disembunyikan).
                          </td>
                        </tr>
                      ) : (
                        candidateInvoices.map(inv => {
                          const checked = form.invoiceIds.includes(inv.id);
                          return (
                            <tr
                              key={inv.id}
                              onClick={() => toggleInvoiceSelection(inv)}
                              className={`cursor-pointer ${checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'}`}
                            >
                              <td className="py-2 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleInvoiceSelection(inv)}
                                  className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-3 font-mono font-bold text-slate-900">{inv.invoiceNumber}</td>
                              <td className="py-2 px-3 whitespace-nowrap text-slate-600">{formatDateIndo(inv.invoiceDate)}</td>
                              <td className="py-2 px-3 font-semibold">{inv.customerName}</td>
                              <td className="py-2 px-3 text-slate-600 truncate max-w-[180px]">{inv.title}</td>
                              <td className="py-2 px-3 text-right font-mono">{formatRupiah(inv.totalAmount)}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-amber-700">{formatRupiah(inv.remainingAmount)}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Total Summary Footer */}
              <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-indigo-900">
                  <strong>{selectedTotals.count} Faktur</strong> dipilih • Tidak menambah jurnal ganda (mengacu ke jurnal masing-masing faktur)
                </div>
                <div className="font-mono font-extrabold text-sm text-indigo-900">
                  Total Sisa Ditagihkan: {formatRupiah(selectedTotals.totalRemaining)}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || form.invoiceIds.length === 0}
                className="px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Billing Summary'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Preview & Cetak A4 Billing Summary */}
      <BillingSummaryPrintModal
        isOpen={Boolean(viewingSummary)}
        onClose={() => setViewingSummary(null)}
        summary={viewingSummary ? enrichBillingSummary(viewingSummary, salesInvoices) : null}
        customer={customers.find(c => c.id === viewingSummary?.customerId || c.name === viewingSummary?.customerName)}
        onPayAll={(bs) => {
          setViewingSummary(null);
          onPayInvoices?.(bs.linkedInvoices, `Pelunasan Billing Summary ${bs.summaryNumber}`);
        }}
        onCancelSummary={(bs) => handleCancel(bs)}
      />
    </div>
  );
}
