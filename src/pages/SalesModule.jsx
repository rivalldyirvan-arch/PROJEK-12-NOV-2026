import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  Plus,
  Users,
  CheckCircle2,
  X,
  Banknote,
  FileText,
  Eye,
  Edit2,
  Trash2,
  Ban,
  Printer,
  AlertTriangle,
  Search
} from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import {
  saveCustomer,
  saveSalesInvoice,
  receiveSalesPayment,
  deleteSalesInvoice,
  voidSalesInvoice
} from '../lib/databaseService';
import { useAuth } from '../lib/authContext';
import SearchableSelect from '../components/SearchableSelect';

export default function SalesModule({
  salesInvoices = [],
  customers = [],
  coaList = [],
  coaMappings = [],
  tourList = [],
  taxSettings = null,
  onRefresh,
  onNavigateTab,
  showToast
}) {
  const { currentUser } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState('invoices'); // 'invoices' | 'customers'
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [viewModalInvoice, setViewModalInvoice] = useState(null);
  const [voidModalInvoice, setVoidModalInvoice] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [payModalInvoice, setPayModalInvoice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('Semua');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [invForm, setInvForm] = useState({
    invoiceNumber: `INV-${today.slice(0, 7).replace('-', '')}-${String(salesInvoices.length + 1).padStart(3, '0')}`,
    invoiceDate: today,
    dueDate: today,
    customerId: '',
    customerName: '',
    title: '',
    subtotal: 0,
    discount: 0,
    ppnRate: 11,
    salesAccountCode: '4-1001',
    tourCode: ''
  });

  const [custForm, setCustForm] = useState({
    code: `CUST-${String(customers.length + 1).padStart(3, '0')}`,
    name: '',
    npwp: '',
    email: '',
    phone: '',
    address: '',
    paymentTerm: 'Net 30'
  });

  const [payForm, setPayForm] = useState({
    paymentDate: today,
    amount: 0,
    cashAccountCode: '1-1002',
    referenceNo: ''
  });

  const summary = useMemo(() => {
    const active = salesInvoices.filter(s => s.status !== 'Draft' && s.status !== 'Void/Cancelled');
    const totalSales = active.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
    const totalRemainingAR = active.reduce((s, i) => s + Number(i.remainingAmount || 0), 0);
    const totalCollected = active.reduce((s, i) => s + Number(i.paidAmount || 0), 0);
    return { totalSales, totalRemainingAR, totalCollected };
  }, [salesInvoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return salesInvoices.filter(inv => {
      if (statusFilter !== 'Semua' && inv.status !== statusFilter) return false;
      if (dateFrom && inv.invoiceDate && inv.invoiceDate < dateFrom) return false;
      if (dateTo && inv.invoiceDate && inv.invoiceDate > dateTo) return false;
      if (!q) return true;
      const haystack = [
        inv.invoiceNumber,
        inv.invoiceDate,
        inv.invoiceDate ? formatDateIndo(inv.invoiceDate) : '',
        inv.dueDate,
        inv.customerName,
        inv.title,
        inv.tourCode,
        inv.journalEntryNumber,
        inv.status,
        String(inv.totalAmount || ''),
        String(inv.remainingAmount || '')
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [salesInvoices, searchQuery, statusFilter, dateFrom, dateTo]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(c =>
      [c.code, c.name, c.npwp, c.phone, c.email, c.address, c.paymentTerm]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [customers, searchQuery]);

  const invDpp = Math.max(0, (Number(invForm.subtotal) || 0) - (Number(invForm.discount) || 0));
  const invPpn = Math.round(invDpp * ((Number(invForm.ppnRate) || 0) / 100));
  const invTotal = invDpp + invPpn;

  const cashBankAccounts = useMemo(
    () => coaList.filter(c => c.subCategory === 'Kas & Bank' || c.code === '1-1001' || c.code === '1-1002' || c.code.startsWith('110')),
    [coaList]
  );

  const revenueAccounts = useMemo(
    () => coaList.filter(c => c.category === 'Revenue' || c.category === 'Other Revenue'),
    [coaList]
  );

  const handleOpenCreateInvoice = () => {
    setEditingInvoice(null);
    setInvForm({
      invoiceNumber: `INV-${today.slice(0, 7).replace('-', '')}-${String(salesInvoices.length + 1).padStart(3, '0')}`,
      invoiceDate: today,
      dueDate: today,
      customerId: '',
      customerName: '',
      title: '',
      subtotal: 0,
      discount: 0,
      ppnRate: 11,
      salesAccountCode: '4-1001',
      tourCode: ''
    });
    setIsInvoiceModalOpen(true);
  };

  const handleOpenEditInvoice = (inv) => {
    setEditingInvoice(inv);
    setInvForm({
      invoiceNumber: inv.invoiceNumber || '',
      invoiceDate: inv.invoiceDate || today,
      dueDate: inv.dueDate || inv.invoiceDate || today,
      customerId: inv.customerId || '',
      customerName: inv.customerName || '',
      title: inv.title || '',
      subtotal: Number(inv.subtotal || 0),
      discount: Number(inv.discount || 0),
      ppnRate: Number(inv.ppnRate ?? 11),
      salesAccountCode: inv.salesAccountCode || '4-1001',
      tourCode: inv.tourCode || ''
    });
    setIsInvoiceModalOpen(true);
  };

  const handleSaveInvoice = async (postNow) => {
    if (!invForm.customerName.trim() || !invForm.title.trim() || Number(invForm.subtotal) <= 0) {
      alert('Pelanggan, judul/keperluan penjualan, dan nominal subtotal wajib diisi.');
      return;
    }
    setIsSubmitting(true);
    try {
      const isPostedEdit = editingInvoice && editingInvoice.status !== 'Draft';
      const payload = editingInvoice
        ? {
            ...editingInvoice,
            ...invForm,
            // Jika sudah terposting, pertahankan nominal & status agar tidak merusak jurnal yang sudah diposting
            subtotal: isPostedEdit ? editingInvoice.subtotal : Number(invForm.subtotal),
            discount: isPostedEdit ? editingInvoice.discount : Number(invForm.discount),
            ppnRate: isPostedEdit ? editingInvoice.ppnRate : Number(invForm.ppnRate),
            dpp: isPostedEdit ? editingInvoice.dpp : invDpp,
            ppnAmount: isPostedEdit ? editingInvoice.ppnAmount : invPpn,
            totalAmount: isPostedEdit ? editingInvoice.totalAmount : invTotal,
            salesAccountCode: isPostedEdit ? editingInvoice.salesAccountCode : invForm.salesAccountCode
          }
        : { ...invForm, dpp: invDpp, ppnAmount: invPpn, totalAmount: invTotal };

      await saveSalesInvoice(payload, {
        postNow: isPostedEdit ? false : postNow,
        currentUser,
        coaList,
        mappings: coaMappings
      });
      showToast?.(
        isPostedEdit
          ? `Faktur ${invForm.invoiceNumber} berhasil diperbarui.`
          : postNow
            ? `Faktur ${invForm.invoiceNumber} diposting & Jurnal Penjualan otomatis terbentuk!`
            : `Draft faktur ${invForm.invoiceNumber} disimpan.`,
        'success'
      );
      setIsInvoiceModalOpen(false);
      setEditingInvoice(null);
      await onRefresh();
    } catch (err) {
      showToast?.(err.message || 'Gagal menyimpan faktur', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteDraftInvoice = async (inv) => {
    if (inv.status !== 'Draft') return;
    if (!window.confirm(`Hapus draft faktur ${inv.invoiceNumber}?`)) return;
    setIsSubmitting(true);
    try {
      await deleteSalesInvoice(inv.id, currentUser);
      showToast?.(`Draft faktur ${inv.invoiceNumber} berhasil dihapus.`, 'success');
      if (viewModalInvoice?.id === inv.id) setViewModalInvoice(null);
      await onRefresh();
    } catch (err) {
      showToast?.(err.message || 'Gagal menghapus draft faktur', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmVoidInvoice = async (e) => {
    e.preventDefault();
    if (!voidModalInvoice || !voidReason.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await voidSalesInvoice(voidModalInvoice, voidReason.trim(), currentUser);
      showToast?.(`Faktur ${voidModalInvoice.invoiceNumber} berhasil di-Void & Jurnal Pembalik otomatis dibuat.`, 'success');
      if (viewModalInvoice?.id === voidModalInvoice.id) setViewModalInvoice(null);
      setVoidModalInvoice(null);
      setVoidReason('');
      await onRefresh();
    } catch (err) {
      showToast?.(err.message || 'Gagal melakukan Void faktur', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    if (!custForm.name.trim()) return;
    await saveCustomer(custForm);
    showToast?.(`Pelanggan "${custForm.name}" berhasil ditambahkan.`, 'success');
    setIsCustomerModalOpen(false);
    await onRefresh();
  };

  const handleConfirmReceivePayment = async (e) => {
    e.preventDefault();
    if (!payModalInvoice || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const cashAcc = coaList.find(c => c.code === payForm.cashAccountCode);
      await receiveSalesPayment({
        invoice: payModalInvoice,
        paymentDate: payForm.paymentDate,
        amount: payForm.amount,
        cashAccountCode: payForm.cashAccountCode,
        cashAccountName: cashAcc?.name || 'Bank Operasional',
        referenceNo: payForm.referenceNo,
        currentUser,
        coaList
      });
      showToast?.(`Penerimaan piutang ${payModalInvoice.invoiceNumber} berhasil & Jurnal Kas Masuk terbentuk!`, 'success');
      setPayModalInvoice(null);
      await onRefresh();
    } catch (err) {
      showToast?.(err.message || 'Gagal mencatat pelunasan piutang', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">Penjualan &amp; Piutang Usaha (Accounts Receivable)</h2>
            <p className="text-xs text-slate-500">
              Pencatatan faktur penjualan, PPN Keluaran, dan penerimaan pelunasan piutang dengan jurnal otomatis ke Buku Besar
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex bg-slate-100 p-1 rounded-xl">
            <button onClick={() => setActiveSubTab('invoices')} className={`px-3 py-1.5 text-xs font-bold rounded-lg ${activeSubTab === 'invoices' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'}`}>
              <FileText className="w-3.5 h-3.5 inline mr-1" /> Faktur Penjualan
            </button>
            <button onClick={() => setActiveSubTab('customers')} className={`px-3 py-1.5 text-xs font-bold rounded-lg ${activeSubTab === 'customers' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'}`}>
              <Users className="w-3.5 h-3.5 inline mr-1" /> Pelanggan ({customers.length})
            </button>
          </div>

          {activeSubTab === 'invoices' ? (
            <button
              onClick={handleOpenCreateInvoice}
              className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Buat Faktur Penjualan
            </button>
          ) : (
            <button
              onClick={() => setIsCustomerModalOpen(true)}
              className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Tambah Pelanggan
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Total Penjualan Terposting</span>
          <div className="text-xl font-extrabold text-slate-900 mt-1 font-mono">{formatRupiah(summary.totalSales)}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Piutang Belum Tertagih (AR)</span>
          <div className="text-xl font-extrabold text-amber-700 mt-1 font-mono">{formatRupiah(summary.totalRemainingAR)}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Total Kas Diterima</span>
          <div className="text-xl font-extrabold text-emerald-700 mt-1 font-mono">{formatRupiah(summary.totalCollected)}</div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeSubTab === 'invoices'
                ? 'Cari nomor invoice, tanggal, nama pelanggan, keterangan, Tour Code, jurnal, atau nominal...'
                : 'Cari kode, nama pelanggan, NPWP, telepon, atau termin...'
            }
            className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              title="Hapus pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {activeSubTab === 'invoices' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700"
            >
              <option value="Semua">Semua Status</option>
              <option value="Draft">Draft</option>
              <option value="Posted">Posted</option>
              <option value="Issued">Issued</option>
              <option value="Sebagian Dibayar">Sebagian Dibayar</option>
              <option value="Lunas">Lunas</option>
              <option value="Void/Cancelled">Void/Cancelled</option>
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="Tanggal dari"
              className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
            />
            <span className="text-slate-400">-</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="Tanggal sampai"
              className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
            />
            {(searchQuery || statusFilter !== 'Semua' || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('Semua');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="px-3 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold"
              >
                Reset
              </button>
            )}
            <span className="text-[11px] text-slate-500 font-medium pl-1">
              {filteredInvoices.length}/{salesInvoices.length} faktur
            </span>
          </div>
        )}
      </div>

      {activeSubTab === 'invoices' ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[11px]">
                  <th className="py-3 px-4">No. Faktur</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Pelanggan</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4 text-right">DPP</th>
                  <th className="py-3 px-4 text-right">PPN</th>
                  <th className="py-3 px-4 text-right">Total Tagihan</th>
                  <th className="py-3 px-4 text-right">Sisa Piutang</th>
                  <th className="py-3 px-4 text-center">Status &amp; Jurnal</th>
                  <th className="py-3 px-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.length === 0 ? (
                  <tr><td colSpan={10} className="py-12 text-center text-slate-400">{salesInvoices.length === 0 ? 'Belum ada faktur penjualan.' : 'Tidak ada faktur yang cocok dengan pencarian/filter.'}</td></tr>
                ) : (
                  filteredInvoices.map(inv => (
                    <tr key={inv.id} className={`hover:bg-slate-50 ${inv.status === 'Void/Cancelled' ? 'opacity-65 bg-rose-50/20' : ''}`}>
                      <td className="py-3 px-4 font-mono font-bold">
                        <button
                          type="button"
                          onClick={() => setViewModalInvoice(inv)}
                          title="Klik untuk melihat detail invoice"
                          className="text-indigo-700 hover:text-indigo-900 hover:underline font-mono font-bold cursor-pointer text-left"
                        >
                          {inv.invoiceNumber}
                        </button>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{formatDateIndo(inv.invoiceDate)}</td>
                      <td className="py-3 px-4 font-semibold text-slate-800">{inv.customerName}</td>
                      <td className="py-3 px-4 text-slate-600 max-w-[220px]">
                        <div className="truncate">{inv.title}</div>
                        {inv.tourCode && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab?.('tours')}
                            title="Buka Master Tour & Booking terkait"
                            className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-mono font-bold hover:bg-indigo-100 cursor-pointer"
                          >
                            Tour: {inv.tourCode}{inv.deferRevenue ? ' • Deferred Rev' : ''}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">{formatRupiah(inv.dpp)}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-600">{formatRupiah(inv.ppnAmount)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">{formatRupiah(inv.totalAmount)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-amber-700">{formatRupiah(inv.remainingAmount)}</td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          inv.status === 'Lunas' ? 'bg-teal-100 text-teal-800'
                          : inv.status === 'Void/Cancelled' ? 'bg-rose-100 text-rose-800'
                          : inv.status === 'Posted' || inv.status === 'Issued' || inv.status === 'Sebagian Dibayar' ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-700'
                        }`}>
                          {inv.status}
                        </span>
                        {inv.journalEntryNumber && <div className="text-[10px] font-mono text-indigo-700 mt-0.5">{inv.journalEntryNumber}</div>}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {inv.status === 'Draft' && (
                            <button
                              onClick={() => saveSalesInvoice(inv, { postNow: true, currentUser, coaList, mappings: coaMappings }).then(() => onRefresh())}
                              className="px-2.5 py-1 text-[10px] font-bold bg-indigo-600 text-white rounded-md hover:bg-indigo-700"
                            >
                              Posting Jurnal
                            </button>
                          )}
                          {(inv.status === 'Posted' || inv.status === 'Issued' || inv.status === 'Sebagian Dibayar') && (
                            <button
                              onClick={() => {
                                setPayModalInvoice(inv);
                                setPayForm({ paymentDate: today, amount: inv.remainingAmount, cashAccountCode: cashBankAccounts[0]?.code || '1-1002', referenceNo: `RCV-${inv.invoiceNumber}` });
                              }}
                              className="px-2.5 py-1 text-[10px] font-bold bg-emerald-600 text-white rounded-md hover:bg-emerald-700 flex items-center gap-1"
                            >
                              <Banknote className="w-3 h-3" /> Terima Bayar
                            </button>
                          )}
                          {inv.status === 'Lunas' && (
                            <span title="Lunas"><CheckCircle2 className="w-4 h-4 text-teal-600" /></span>
                          )}
                          <button
                            type="button"
                            onClick={() => setViewModalInvoice(inv)}
                            title="Lihat Detail Invoice"
                            className="p-1.5 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-md transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {inv.status !== 'Void/Cancelled' && (
                            <button
                              type="button"
                              onClick={() => handleOpenEditInvoice(inv)}
                              title={inv.status === 'Draft' ? 'Edit Draft Invoice' : 'Edit Keterangan / Jatuh Tempo'}
                              className="p-1.5 text-slate-600 hover:text-amber-700 hover:bg-amber-50 rounded-md transition"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {inv.status === 'Draft' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteDraftInvoice(inv)}
                              title="Hapus Draft Invoice"
                              className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-md transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {inv.status !== 'Draft' && inv.status !== 'Void/Cancelled' && (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidModalInvoice(inv);
                                setVoidReason('');
                              }}
                              title="Void / Batalkan Invoice (Auto Reversal Jurnal)"
                              className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-md transition"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[11px]">
                <th className="py-3 px-4">Kode</th>
                <th className="py-3 px-4">Nama Pelanggan</th>
                <th className="py-3 px-4">NPWP</th>
                <th className="py-3 px-4">Kontak</th>
                <th className="py-3 px-4">Termin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCustomers.length === 0 ? (
                <tr><td colSpan={5} className="py-10 text-center text-slate-400">{customers.length === 0 ? 'Belum ada data pelanggan.' : 'Tidak ada pelanggan yang cocok dengan pencarian.'}</td></tr>
              ) : (
                filteredCustomers.map(c => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono font-bold">{c.code}</td>
                    <td className="py-3 px-4 font-semibold">{c.name}</td>
                    <td className="py-3 px-4 font-mono">{c.npwp || '-'}</td>
                    <td className="py-3 px-4">{c.phone || c.email || '-'}</td>
                    <td className="py-3 px-4">{c.paymentTerm}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Buat / Edit Faktur Penjualan */}
      {isInvoiceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
            <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingInvoice ? `Edit Faktur Penjualan (${editingInvoice.invoiceNumber})` : 'Buat Faktur Penjualan Baru'}
              </h3>
              <button onClick={() => { setIsInvoiceModalOpen(false); setEditingInvoice(null); }}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs overflow-y-auto">
              {editingInvoice && editingInvoice.status !== 'Draft' && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>Faktur sudah berstatus <strong>{editingInvoice.status}</strong>. Perubahan hanya berlaku untuk metadata (jatuh tempo, pelanggan, keterangan, Tour Code). Untuk mengubah nominal, lakukan <strong>Void</strong> faktur ini lalu buat faktur baru.</span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Faktur *</label>
                  <input type="text" disabled={Boolean(editingInvoice && editingInvoice.status !== 'Draft')} value={invForm.invoiceNumber} onChange={(e) => setInvForm({ ...invForm, invoiceNumber: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold disabled:opacity-60" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tanggal Faktur *</label>
                  <input type="date" disabled={Boolean(editingInvoice && editingInvoice.status !== 'Draft')} value={invForm.invoiceDate} onChange={(e) => setInvForm({ ...invForm, invoiceDate: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-60" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jatuh Tempo</label>
                  <input type="date" value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pelanggan *</label>
                {customers.length > 0 ? (
                  <SearchableSelect
                    options={customers.map(c => ({ value: c.id, label: `${c.code} - ${c.name}` }))}
                    value={invForm.customerId}
                    onChange={(val) => {
                      const c = customers.find(x => x.id === val);
                      setInvForm({ ...invForm, customerId: val, customerName: c?.name || '' });
                    }}
                    placeholder="Pilih pelanggan..."
                  />
                ) : (
                  <input type="text" placeholder="Nama Pelanggan / Perusahaan" value={invForm.customerName} onChange={(e) => setInvForm({ ...invForm, customerName: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg" />
                )}
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tour Code (Project / Job Costing ID)</label>
                <SearchableSelect
                  clearable
                  options={tourList.map(t => ({
                    value: t.tourCode,
                    label: `${t.tourCode} - ${t.name}`
                  }))}
                  value={invForm.tourCode || ''}
                  onChange={(val) => setInvForm({ ...invForm, tourCode: val })}
                  placeholder="-- Pilih Tour Code (Opsional) --"
                  size="sm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Keterangan / Jasa / Barang Dijual *</label>
                <input type="text" value={invForm.title} onChange={(e) => setInvForm({ ...invForm, title: e.target.value })} placeholder="Contoh: Jasa Implementasi Sistem ERP Q4" className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Akun Pendapatan (Kredit)</label>
                <SearchableSelect
                  options={revenueAccounts.map(c => ({ value: c.code, label: `${c.code} - ${c.name}` }))}
                  value={invForm.salesAccountCode}
                  onChange={(val) => setInvForm({ ...invForm, salesAccountCode: val })}
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Subtotal (Rp) *</label>
                  <input type="number" disabled={Boolean(editingInvoice && editingInvoice.status !== 'Draft')} value={invForm.subtotal} onChange={(e) => setInvForm({ ...invForm, subtotal: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono disabled:opacity-60" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Diskon (Rp)</label>
                  <input type="number" disabled={Boolean(editingInvoice && editingInvoice.status !== 'Draft')} value={invForm.discount} onChange={(e) => setInvForm({ ...invForm, discount: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono disabled:opacity-60" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">PPN (%)</label>
                  <select disabled={Boolean(editingInvoice && editingInvoice.status !== 'Draft')} value={invForm.ppnRate} onChange={(e) => setInvForm({ ...invForm, ppnRate: Number(e.target.value) })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-semibold disabled:opacity-60">
                    <option value={11}>11% (Standar)</option>
                    <option value={1.1}>1.1% (Tarif Tertentu)</option>
                    <option value={12}>12%</option>
                    <option value={0}>0% (Non-PPN)</option>
                  </select>
                </div>
              </div>
              {invForm.ppnRate > 0 && (() => {
                const ppnCode = taxSettings?.ppnKeluaranAccountCode || coaMappings.find(m => m.mappingKey === 'default_ppn_keluaran')?.accountCode || '2-1006';
                const ppnAcc = coaList.find(c => c.code === ppnCode);
                return (
                  <div className="px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-[11px] text-blue-800 flex justify-between items-center">
                    <span>COA Hutang PPN (Kredit — dari Pengaturan Pajak):</span>
                    <span className="font-mono font-bold">{ppnCode}{ppnAcc ? ` — ${ppnAcc.name}` : ''}</span>
                  </div>
                );
              })()}
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex justify-between font-bold text-emerald-900">
                <span>Total Tagihan (Piutang Usaha):</span>
                <span className="font-mono text-sm">{formatRupiah(invTotal)}</span>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => { setIsInvoiceModalOpen(false); setEditingInvoice(null); }} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-semibold">Batal</button>
                {editingInvoice && editingInvoice.status !== 'Draft' ? (
                  <button type="button" disabled={isSubmitting} onClick={() => handleSaveInvoice(false)} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold">Simpan Perubahan</button>
                ) : (
                  <>
                    <button type="button" disabled={isSubmitting} onClick={() => handleSaveInvoice(false)} className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-lg font-bold">Simpan Draft</button>
                    <button type="button" disabled={isSubmitting} onClick={() => handleSaveInvoice(true)} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold">Posting &amp; Buat Jurnal</button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah Pelanggan */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <form onSubmit={handleSaveCustomer} className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Tambah Master Pelanggan</h3>
              <button type="button" onClick={() => setIsCustomerModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div><label className="block font-bold mb-1">Kode *</label><input required type="text" value={custForm.code} onChange={(e) => setCustForm({ ...custForm, code: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              <div><label className="block font-bold mb-1">Nama Pelanggan *</label><input required type="text" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div><label className="block font-bold mb-1">NPWP</label><input type="text" value={custForm.npwp} onChange={(e) => setCustForm({ ...custForm, npwp: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              <div><label className="block font-bold mb-1">Telepon / Email</label><input type="text" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setIsCustomerModalOpen(false)} className="px-4 py-2 text-slate-600 rounded-lg">Batal</button>
                <button type="submit" className="px-4 py-2 bg-emerald-600 text-white font-bold rounded-lg">Simpan</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal Penerimaan Piutang */}
      {payModalInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <form onSubmit={handleConfirmReceivePayment} className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="bg-emerald-700 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Terima Pelunasan Piutang ({payModalInvoice.invoiceNumber})</h3>
              <button type="button" onClick={() => setPayModalInvoice(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div><label className="block font-bold mb-1">Tanggal Terima *</label><input required type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div><label className="block font-bold mb-1">Masuk ke Akun Kas / Bank *</label>
                <select value={payForm.cashAccountCode} onChange={(e) => setPayForm({ ...payForm, cashAccountCode: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                  {cashBankAccounts.map(c => <option key={c.code} value={c.code}>{c.code} - {c.name}</option>)}
                </select>
              </div>
              <div><label className="block font-bold mb-1">Nominal Diterima (Rp) *</label><input required type="number" max={payModalInvoice.remainingAmount} value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono font-bold" /></div>
              <div><label className="block font-bold mb-1">No. Referensi</label><input type="text" value={payForm.referenceNo} onChange={(e) => setPayForm({ ...payForm, referenceNo: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPayModalInvoice(null)} className="px-4 py-2 text-slate-600 rounded-lg">Batal</button>
                <button type="submit" disabled={isSubmitting} className="px-4 py-2 bg-emerald-600 text-white font-bold rounded-lg">Posting Penerimaan Kas</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal View Detail Invoice */}
      {viewModalInvoice && (() => {
        const cust = customers.find(c => c.id === viewModalInvoice.customerId || c.name === viewModalInvoice.customerName);
        const payments = Array.isArray(viewModalInvoice.paymentHistory) ? viewModalInvoice.paymentHistory : [];
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
              <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">Sales Invoice</div>
                  <h3 className="text-base font-bold font-mono">{viewModalInvoice.invoiceNumber}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    viewModalInvoice.status === 'Lunas' ? 'bg-teal-500/20 text-teal-200'
                    : viewModalInvoice.status === 'Void/Cancelled' ? 'bg-rose-500/20 text-rose-200'
                    : 'bg-emerald-500/20 text-emerald-200'
                  }`}>
                    {viewModalInvoice.status}
                  </span>
                  <button type="button" onClick={() => setViewModalInvoice(null)} className="p-1 hover:bg-slate-800 rounded-lg"><X className="w-4 h-4" /></button>
                </div>
              </div>

              <div className="p-6 space-y-5 text-xs overflow-y-auto">
                {/* Info Header */}
                <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div>
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Ditagihkan Kepada</div>
                    <div className="text-sm font-bold text-slate-900 mt-0.5">{viewModalInvoice.customerName}</div>
                    {cust?.npwp && <div className="text-[11px] text-slate-500 font-mono mt-0.5">NPWP: {cust.npwp}</div>}
                    {(cust?.phone || cust?.email) && <div className="text-[11px] text-slate-500">{cust.phone || cust.email}</div>}
                  </div>
                  <div className="text-right space-y-1">
                    <div><span className="text-slate-500">Tanggal Faktur:</span> <strong className="text-slate-800">{formatDateIndo(viewModalInvoice.invoiceDate)}</strong></div>
                    {viewModalInvoice.dueDate && <div><span className="text-slate-500">Jatuh Tempo:</span> <strong className="text-slate-800">{formatDateIndo(viewModalInvoice.dueDate)}</strong></div>}
                    {viewModalInvoice.tourCode && <div><span className="text-slate-500">Tour Code:</span> <strong className="font-mono text-indigo-700">{viewModalInvoice.tourCode}</strong></div>}
                    {viewModalInvoice.journalEntryNumber && <div><span className="text-slate-500">No. Jurnal:</span> <strong className="font-mono text-indigo-700">{viewModalInvoice.journalEntryNumber}</strong></div>}
                  </div>
                </div>

                {/* Void info */}
                {viewModalInvoice.status === 'Void/Cancelled' && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800">
                    <strong>Faktur Dibatalkan (Void)</strong>
                    {viewModalInvoice.voidReason && <div className="mt-0.5">Alasan: {viewModalInvoice.voidReason}</div>}
                  </div>
                )}

                {/* Detail Tagihan */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase">
                      <tr>
                        <th className="py-2.5 px-4">Keterangan / Deskripsi</th>
                        <th className="py-2.5 px-4 text-right">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="py-3 px-4 font-semibold text-slate-800">{viewModalInvoice.title}</td>
                        <td className="py-3 px-4 text-right font-mono">{formatRupiah(viewModalInvoice.subtotal)}</td>
                      </tr>
                      {Number(viewModalInvoice.discount || 0) > 0 && (
                        <tr>
                          <td className="py-2 px-4 text-slate-500">Diskon</td>
                          <td className="py-2 px-4 text-right font-mono text-rose-600">- {formatRupiah(viewModalInvoice.discount)}</td>
                        </tr>
                      )}
                      <tr className="bg-slate-50/70">
                        <td className="py-2 px-4 font-semibold text-slate-700">Dasar Pengenaan Pajak (DPP)</td>
                        <td className="py-2 px-4 text-right font-mono font-semibold">{formatRupiah(viewModalInvoice.dpp)}</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">PPN ({viewModalInvoice.ppnRate || 0}%)</td>
                        <td className="py-2 px-4 text-right font-mono">{formatRupiah(viewModalInvoice.ppnAmount)}</td>
                      </tr>
                      <tr className="bg-emerald-50 font-bold text-emerald-950">
                        <td className="py-3 px-4">Total Tagihan</td>
                        <td className="py-3 px-4 text-right font-mono text-sm">{formatRupiah(viewModalInvoice.totalAmount)}</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Sudah Dibayar</td>
                        <td className="py-2 px-4 text-right font-mono text-emerald-700 font-semibold">{formatRupiah(viewModalInvoice.paidAmount)}</td>
                      </tr>
                      <tr className="bg-amber-50/70 font-bold">
                        <td className="py-2.5 px-4 text-amber-900">Sisa Piutang</td>
                        <td className="py-2.5 px-4 text-right font-mono text-amber-800">{formatRupiah(viewModalInvoice.remainingAmount)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Riwayat Pembayaran */}
                <div>
                  <h4 className="font-bold text-slate-700 mb-2">Riwayat Penerimaan Pembayaran ({payments.length})</h4>
                  {payments.length === 0 ? (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-400 text-center">Belum ada pembayaran diterima.</div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 text-slate-500 uppercase font-bold">
                          <tr>
                            <th className="py-2 px-3">Tanggal</th>
                            <th className="py-2 px-3">No. Referensi</th>
                            <th className="py-2 px-3">Kas / Bank</th>
                            <th className="py-2 px-3">Jurnal</th>
                            <th className="py-2 px-3 text-right">Nominal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {payments.map((p, idx) => (
                            <tr key={p.id || idx}>
                              <td className="py-2 px-3">{formatDateIndo(p.paymentDate)}</td>
                              <td className="py-2 px-3 font-mono">{p.referenceNo || '-'}</td>
                              <td className="py-2 px-3">{p.cashAccountCode} - {p.cashAccountName}</td>
                              <td className="py-2 px-3 font-mono text-indigo-700">{p.journalEntryNumber || '-'}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">{formatRupiah(p.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                <button type="button" onClick={() => window.print()} className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5" /> Cetak
                </button>
                <div className="flex items-center gap-2">
                  {viewModalInvoice.status !== 'Void/Cancelled' && (
                    <button
                      type="button"
                      onClick={() => {
                        const inv = viewModalInvoice;
                        setViewModalInvoice(null);
                        handleOpenEditInvoice(inv);
                      }}
                      className="px-3.5 py-2 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded-lg text-xs font-bold flex items-center gap-1.5"
                    >
                      <Edit2 className="w-3.5 h-3.5" /> Edit
                    </button>
                  )}
                  {viewModalInvoice.status === 'Draft' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteDraftInvoice(viewModalInvoice)}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Hapus Draft
                    </button>
                  )}
                  {viewModalInvoice.status !== 'Draft' && viewModalInvoice.status !== 'Void/Cancelled' && (
                    <button
                      type="button"
                      onClick={() => {
                        setVoidModalInvoice(viewModalInvoice);
                        setVoidReason('');
                      }}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" /> Void Invoice
                    </button>
                  )}
                  <button type="button" onClick={() => setViewModalInvoice(null)} className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold">
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Konfirmasi Void Invoice */}
      {voidModalInvoice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <form onSubmit={handleConfirmVoidInvoice} className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="bg-rose-700 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2"><Ban className="w-4 h-4" /> Void Faktur ({voidModalInvoice.invoiceNumber})</h3>
              <button type="button" onClick={() => setVoidModalInvoice(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800">
                Tindakan ini akan mengubah status faktur menjadi <strong>Void/Cancelled</strong> dan otomatis membuat <strong>Jurnal Pembalik (Reversal)</strong> untuk semua jurnal terkait agar Buku Besar dan Neraca tetap seimbang.
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Alasan Void / Pembatalan *</label>
                <textarea
                  required
                  rows={3}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Contoh: Salah nominal / pembatalan pesanan pelanggan..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-rose-500 outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setVoidModalInvoice(null)} className="px-4 py-2 text-slate-600 rounded-lg font-semibold">Batal</button>
                <button type="submit" disabled={isSubmitting || !voidReason.trim()} className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg disabled:opacity-50">
                  Konfirmasi Void &amp; Reverse Jurnal
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

