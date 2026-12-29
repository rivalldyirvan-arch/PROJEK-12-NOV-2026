import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  TrendingUp,
  Plus,
  Users,
  CheckCircle2,
  X,
  Banknote,
  FileText,
  FileSpreadsheet,
  Trash2,
  Ban,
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
import { getSupabase } from '../lib/supabase';
import SearchableSelect from '../components/SearchableSelect';
import ProductQuickAddModal from '../components/ProductQuickAddModal';
import SalesInvoicePrintModal from '../components/SalesInvoicePrintModal';
import CreatePaymentModal from '../components/CreatePaymentModal';
import PaymentDetailModal from '../components/PaymentDetailModal';
import SalesMarginReportTab from '../components/SalesMarginReportTab';
import BillingSummaryTab from '../components/BillingSummaryTab';
import BillingSummaryPrintModal from '../components/BillingSummaryPrintModal';
import {
  fetchBillingSummaries,
  enrichBillingSummary,
  buildActiveBillingSummaryByInvoiceMap
} from '../lib/billingSummaryService';
import {
  getInvoicePaymentsList,
  validateInvoiceCanBeDeletedOrVoided,
  filterCashBankAccounts
} from '../lib/paymentService';
import {
  loadInvoiceTemplateSettings,
  computeInvoiceDisplayStatus,
  buildInvoiceSnapshot,
  computeSalesLineAmounts
} from '../lib/invoiceTemplateService';

export default function SalesModule({
  salesInvoices = [],
  purchaseRequests = [],
  customers = [],
  productList = [],
  coaList = [],
  coaMappings = [],
  tourList = [],
  taxSettings = null,
  payments = [],
  paymentAllocations = [],
  journalSequences = [],
  accountingPeriods = [],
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
  const [customerInputMode, setCustomerInputMode] = useState('master'); // 'master' | 'manual'
  const [saveManualCustomer, setSaveManualCustomer] = useState(false);
  const [payModalInvoice, setPayModalInvoice] = useState(null);
  const [createPaymentInvoice, setCreatePaymentInvoice] = useState(null);
  const [createPaymentBatch, setCreatePaymentBatch] = useState(null); // { invoices, notes }
  const [selectedPaymentDetail, setSelectedPaymentDetail] = useState(null);
  const [billingSummaries, setBillingSummaries] = useState([]);
  const [selectedInvoiceIdsForBS, setSelectedInvoiceIdsForBS] = useState([]);
  const [pendingBSInvoiceIds, setPendingBSInvoiceIds] = useState([]);
  const [quickViewBS, setQuickViewBS] = useState(null);
  const [quickAddProductRowIdx, setQuickAddProductRowIdx] = useState(null);
  const [localAddedProducts, setLocalAddedProducts] = useState([]);

  const loadBillingSummaries = useCallback(async () => {
    const list = await fetchBillingSummaries();
    setBillingSummaries(list);
  }, []);

  useEffect(() => {
    loadBillingSummaries();
  }, [loadBillingSummaries]);

  const activeBSByInvoiceMap = useMemo(
    () => buildActiveBillingSummaryByInvoiceMap(billingSummaries),
    [billingSummaries]
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('Semua');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const getNextInvoiceNumber = useCallback((dateStr = today) => {
    const ym = String(dateStr || today).slice(0, 7).replace('-', '');
    const prefix = `INV-${ym}-`;
    let maxSeq = 0;
    const scanRef = (val) => {
      const s = String(val || '').trim();
      if (!s.toUpperCase().startsWith(prefix)) return;
      const tail = s.slice(prefix.length);
      if (/^\d+$/.test(tail)) {
        const n = parseInt(tail, 10);
        if (n > maxSeq) maxSeq = n;
      }
    };
    salesInvoices.forEach((inv) => scanRef(inv.invoiceNumber));
    try {
      const cachedJournals = JSON.parse(localStorage.getItem('erp_journal_entries') || '[]');
      if (Array.isArray(cachedJournals)) {
        cachedJournals.forEach((j) => scanRef(j.referenceNo || j.reference_no));
      }
    } catch {
      // Abaikan jika localStorage tidak tersedia
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  }, [salesInvoices, today]);

  const [invForm, setInvForm] = useState(() => ({
    invoiceNumber: getNextInvoiceNumber(today),
    invoiceDate: today,
    dueDate: today,
    customerId: '',
    customerName: '',
    billingAddress: '',
    title: '',
    subtotal: 0,
    discount: 0,
    ppnRate: 11,
    salesAccountCode: '4-1001',
    tourCode: '',
    salesOrderId: '',
    bookingId: '',
    bankAccountId: '',
    items: []
  }));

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
    () => filterCashBankAccounts(coaList),
    [coaList]
  );

  const mergedProductList = useMemo(() => {
    const byId = new Map();
    (productList || []).forEach(p => byId.set(p.id, p));
    (localAddedProducts || []).forEach(p => byId.set(p.id, p));
    return Array.from(byId.values());
  }, [productList, localAddedProducts]);

  const sellableProducts = useMemo(() => {
    const active = mergedProductList.filter(p => p.isActive !== false);
    // Prioritaskan produk yang dicentang "Saya jual produk ini" (isSold), namun tetap tampilkan semua produk aktif agar tidak memblokir
    return [...active].sort((a, b) => Number(Boolean(b.isSold)) - Number(Boolean(a.isSold)));
  }, [mergedProductList]);

  const formatThousandId = (val) => (Number(val) || 0).toLocaleString('id-ID');
  const parseDigitsOnly = (raw) => {
    const digits = String(raw ?? '').replace(/\D/g, '');
    return digits ? Number(digits) : 0;
  };

  const createEmptySalesItem = () => ({
    id: `sitem-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    productId: '',
    code: '',
    description: '',
    qty: 1,
    unit: 'Pax',
    unitPrice: 0,
    feePercent: 0,
    serviceFee: 0,
    discount: 0,
    amount: 0,
    salesAccountCode: ''
  });

  const recomputeSalesFormFromItems = (prev, nextItems) => {
    const nextSub = nextItems.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const firstCoa = nextItems.find(it => it.salesAccountCode)?.salesAccountCode || prev.salesAccountCode || '4-1001';
    const autoTitle = prev.title?.trim()
      ? prev.title
      : nextItems.map(it => it.description).filter(Boolean).slice(0, 2).join(', ');
    return {
      ...prev,
      items: nextItems,
      subtotal: nextItems.length > 0 ? nextSub : prev.subtotal,
      salesAccountCode: firstCoa,
      title: autoTitle
    };
  };

  const handleOpenCreateInvoice = async () => {
    setEditingInvoice(null);
    setCustomerInputMode(customers.length > 0 ? 'master' : 'manual');
    setSaveManualCustomer(false);
    const tpl = loadInvoiceTemplateSettings();
    const initialNo = getNextInvoiceNumber(today);
    setInvForm({
      invoiceNumber: initialNo,
      invoiceDate: today,
      dueDate: today,
      customerId: '',
      customerName: '',
      billingAddress: '',
      title: '',
      subtotal: 0,
      discount: 0,
      ppnRate: 11,
      includeServiceFee: false,
      salesAccountCode: '4-1001',
      tourCode: '',
      salesOrderId: '',
      bookingId: '',
      bankAccountId: tpl.defaultBankId || '',
      items: [createEmptySalesItem()]
    });
    setIsInvoiceModalOpen(true);

    // Cek langsung ke database Supabase (sales_invoices + journal_entries) agar
    // nomor faktur otomatis tidak pernah bentrok dengan faktur terhapus atau jurnal yang sudah ada.
    const supabase = getSupabase();
    if (!supabase) return;
    try {
      const ym = String(today).slice(0, 7).replace('-', '');
      const prefix = `INV-${ym}-`;
      let maxSeq = 0;
      const scanRef = (val) => {
        const s = String(val || '').trim();
        if (!s.toUpperCase().startsWith(prefix)) return;
        const tail = s.slice(prefix.length);
        if (/^\d+$/.test(tail)) {
          const n = parseInt(tail, 10);
          if (n > maxSeq) maxSeq = n;
        }
      };
      salesInvoices.forEach((inv) => scanRef(inv.invoiceNumber));
      const [siRes, jeRes] = await Promise.all([
        supabase.from('sales_invoices').select('invoice_number').ilike('invoice_number', `${prefix}%`),
        supabase.from('journal_entries').select('reference_no').ilike('reference_no', `${prefix}%`)
      ]);
      (siRes?.data || []).forEach((r) => scanRef(r.invoice_number));
      (jeRes?.data || []).forEach((r) => scanRef(r.reference_no));
      const nextNo = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
      setInvForm((prev) => (prev.invoiceNumber === initialNo ? { ...prev, invoiceNumber: nextNo } : prev));
    } catch {
      // Abaikan error jaringan; tetap pakai nomor lokal sementara
    }
  };

  const handleOpenEditInvoice = (inv) => {
    setEditingInvoice(inv);
    setCustomerInputMode(inv.customerId && customers.length > 0 ? 'master' : 'manual');
    setSaveManualCustomer(false);
    const normalizedItems = Array.isArray(inv.items) && inv.items.length > 0
      ? inv.items.map((it, idx) => {
          const qty = Number(it.qty || 1);
          const unitPrice = Number(it.unitPrice ?? it.price ?? 0);
          const serviceFee = Number(it.serviceFee || 0);
          const feePercent = it.feePercent !== undefined
            ? Number(it.feePercent)
            : (qty * unitPrice > 0 ? Number(((serviceFee / (qty * unitPrice)) * 100).toFixed(2)) : 0);
          const amount = it.amount !== undefined ? Number(it.amount) : (qty * unitPrice + serviceFee);
          const linkedProd = productList.find(p => p.id === it.productId || (it.code && p.code === it.code));
          return {
            id: it.id || `sitem-edit-${idx}`,
            productId: it.productId || linkedProd?.id || '',
            code: it.code || linkedProd?.code || '',
            description: it.description || '',
            qty,
            unit: it.unit || linkedProd?.unit || 'Paket',
            unitPrice,
            feePercent,
            serviceFee,
            discount: Number(it.discount || 0),
            amount,
            salesAccountCode: it.salesAccountCode || linkedProd?.salesAccountCode || inv.salesAccountCode || '4-1001'
          };
        })
      : [createEmptySalesItem()];

    setInvForm({
      invoiceNumber: inv.invoiceNumber || '',
      invoiceDate: inv.invoiceDate || today,
      dueDate: inv.dueDate || inv.invoiceDate || today,
      customerId: inv.customerId || '',
      customerName: inv.customerName || '',
      billingAddress: inv.billingAddress || '',
      title: inv.title || '',
      subtotal: Number(inv.subtotal || 0),
      discount: Number(inv.discount || 0),
      ppnRate: Number(inv.ppnRate ?? 11),
      includeServiceFee: Boolean(inv.includeServiceFee),
      salesAccountCode: inv.salesAccountCode || '4-1001',
      tourCode: inv.tourCode || '',
      salesOrderId: inv.salesOrderId || '',
      bookingId: inv.bookingId || '',
      bankAccountId: inv.bankAccountId || '',
      items: normalizedItems
    });
    setIsInvoiceModalOpen(true);
  };

  const handleToggleIncludeServiceFee = (checked) => {
    setInvForm(prev => {
      const nextItems = (prev.items || []).map(it => {
        const calc = computeSalesLineAmounts({
          qty: it.qty,
          unitPrice: it.unitPrice,
          feePercent: it.feePercent,
          serviceFee: it.serviceFee,
          discount: it.discount,
          includeServiceFee: checked
        });
        return {
          ...it,
          netUnitPrice: calc.netUnitPrice,
          feePercent: calc.feePercent,
          serviceFee: calc.serviceFee,
          amount: calc.amount
        };
      });
      return {
        ...recomputeSalesFormFromItems(prev, nextItems),
        includeServiceFee: checked
      };
    });
  };

  const applyProductToItemRow = (idx, prod) => {
    if (!prod) return;
    setInvForm(prev => {
      const nextItems = (prev.items || []).map((it, i) => {
        if (i !== idx) return it;
        const unitPrice = Number(prod.sellingPrice || prod.purchasePrice || it.unitPrice || 0);
        const calc = computeSalesLineAmounts({
          qty: it.qty || 1,
          unitPrice,
          feePercent: it.feePercent || 0,
          discount: it.discount || 0,
          includeServiceFee: Boolean(prev.includeServiceFee)
        });
        return {
          ...it,
          productId: prod.id,
          code: prod.code || '-',
          description: it.description?.trim() ? it.description : (prod.name || ''),
          unit: prod.unit || it.unit || 'Unit',
          unitPrice,
          netUnitPrice: calc.netUnitPrice,
          serviceFee: calc.serviceFee,
          amount: calc.amount,
          salesAccountCode: prod.salesAccountCode || '4-1001'
        };
      });
      return recomputeSalesFormFromItems(prev, nextItems);
    });
  };

  const handleSelectItemProduct = (idx, prodId) => {
    const prod = mergedProductList.find(p => p.id === prodId);
    applyProductToItemRow(idx, prod);
  };

  const handleUpdateInvoiceItem = (idx, field, val) => {
    setInvForm(prev => {
      const includeFee = Boolean(prev.includeServiceFee);
      const nextItems = (prev.items || []).map((it, i) => {
        if (i !== idx) return it;
        const updated = { ...it, [field]: val };
        const calc = computeSalesLineAmounts({
          qty: updated.qty,
          unitPrice: updated.unitPrice,
          feePercent: updated.feePercent,
          serviceFee: updated.serviceFee,
          discount: updated.discount,
          includeServiceFee: includeFee,
          manualServiceFee: !includeFee && field === 'serviceFee'
        });
        return {
          ...updated,
          netUnitPrice: calc.netUnitPrice,
          feePercent: calc.feePercent,
          serviceFee: calc.serviceFee,
          amount: calc.amount
        };
      });
      return recomputeSalesFormFromItems(prev, nextItems);
    });
  };

  const handleRemoveInvoiceItem = (idx) => {
    setInvForm(prev => {
      const nextItems = (prev.items || []).filter((_, i) => i !== idx);
      const safeItems = nextItems.length > 0 ? nextItems : [createEmptySalesItem()];
      return recomputeSalesFormFromItems(prev, safeItems);
    });
  };

  const handleSaveInvoice = async (postNow) => {
    if (!invForm.customerName.trim() || !invForm.title.trim() || Number(invForm.subtotal) <= 0) {
      alert('Pelanggan, judul/keperluan penjualan, dan nominal subtotal wajib diisi.');
      return;
    }
    if (invForm.includeServiceFee) {
      const missingFeeItem = (invForm.items || []).find(it => Number(it.unitPrice || 0) > 0 && Number(it.feePercent || 0) <= 0);
      if (missingFeeItem) {
        alert('Opsi "Harga sudah termasuk Service Fee" aktif: kolom Fee % wajib diisi (> 0%) pada setiap baris item agar perhitungan gross-up (Net Amount & Service Fee) otomatis terbentuk.');
        return;
      }
    }
    const duplicate = salesInvoices.find(
      s => s.invoiceNumber?.trim().toLowerCase() === invForm.invoiceNumber.trim().toLowerCase() && s.id !== editingInvoice?.id
    );
    if (duplicate) {
      alert(`Nomor invoice "${invForm.invoiceNumber}" sudah digunakan. Gunakan nomor invoice unik.`);
      return;
    }
    setIsSubmitting(true);
    try {
      const isPostedEdit = editingInvoice && editingInvoice.status !== 'Draft';
      let resolvedCustomerId = invForm.customerId || '';
      const trimmedCustomerName = invForm.customerName.trim();
      let custObj = customers.find(c => c.id === resolvedCustomerId || c.name === trimmedCustomerName);

      // Jika input manual + centang "Simpan ke Master Pelanggan", simpan otomatis dulu
      if (customerInputMode === 'manual' && saveManualCustomer && trimmedCustomerName && !custObj) {
        const newCust = await saveCustomer({
          code: `CUST-${String(customers.length + 1).padStart(3, '0')}`,
          name: trimmedCustomerName,
          address: invForm.billingAddress || '',
          npwp: '',
          phone: '',
          email: ''
        });
        if (newCust) {
          custObj = newCust;
          resolvedCustomerId = newCust.id || resolvedCustomerId;
        }
      }
      const baseData = editingInvoice
        ? {
            ...editingInvoice,
            ...invForm,
            customerId: resolvedCustomerId,
            customerName: trimmedCustomerName,
            subtotal: Number(invForm.subtotal),
            discount: Number(invForm.discount),
            ppnRate: Number(invForm.ppnRate),
            includeServiceFee: Boolean(invForm.includeServiceFee),
            dpp: invDpp,
            ppnAmount: invPpn,
            totalAmount: invTotal,
            salesAccountCode: invForm.salesAccountCode,
            items: invForm.items
          }
        : {
            ...invForm,
            customerId: resolvedCustomerId,
            customerName: trimmedCustomerName,
            includeServiceFee: Boolean(invForm.includeServiceFee),
            dpp: invDpp,
            ppnAmount: invPpn,
            totalAmount: invTotal
          };

      const payload = {
        ...baseData,
        snapshot: buildInvoiceSnapshot({ invoice: baseData, customer: custObj })
      };

      await saveSalesInvoice(payload, {
        postNow: isPostedEdit ? false : postNow,
        syncPostedJournal: Boolean(isPostedEdit),
        currentUser,
        coaList,
        mappings: coaMappings
      });
      showToast?.(
        isPostedEdit
          ? `Faktur ${invForm.invoiceNumber} berhasil disimpan & Jurnal/COA/Laporan Keuangan otomatis disinkronkan.`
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
    const guard = validateInvoiceCanBeDeletedOrVoided('sales', inv.id, payments, paymentAllocations);
    if (!guard.ok) {
      showToast?.(guard.message, 'error');
      return;
    }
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200">
        <div className="flex items-center gap-3">
          <TrendingUp className="w-5 h-5 text-slate-400 shrink-0" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Penjualan &amp; Piutang Usaha</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Faktur penjualan, PPN Keluaran, dan penerimaan pelunasan piutang dengan jurnal otomatis
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap bg-slate-100 p-1 rounded-lg gap-0.5">
            <button onClick={() => setActiveSubTab('invoices')} className={`h-8 px-3 text-xs font-medium rounded-md transition-colors ${activeSubTab === 'invoices' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}>
              Faktur Penjualan
            </button>
            <button onClick={() => setActiveSubTab('billing-summary')} className={`h-8 px-3 text-xs font-medium rounded-md transition-colors tabular-nums ${activeSubTab === 'billing-summary' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}>
              Billing Summary ({billingSummaries.filter(b => b.status !== 'Dibatalkan').length})
            </button>
            <button onClick={() => setActiveSubTab('customers')} className={`h-8 px-3 text-xs font-medium rounded-md transition-colors tabular-nums ${activeSubTab === 'customers' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}>
              Pelanggan ({customers.length})
            </button>
            <button onClick={() => setActiveSubTab('margin-report')} className={`h-8 px-3 text-xs font-medium rounded-md transition-colors ${activeSubTab === 'margin-report' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}>
              Laporan Margin
            </button>
          </div>

          {activeSubTab === 'customers' ? (
            <button
              onClick={() => setIsCustomerModalOpen(true)}
              className="h-9 px-4 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Tambah Pelanggan
            </button>
          ) : (
            <button
              onClick={handleOpenCreateInvoice}
              className="h-9 px-4 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Buat Faktur Penjualan
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards & Search Bar (khusus tab Faktur & Pelanggan) */}
      {(activeSubTab === 'invoices' || activeSubTab === 'customers') && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <span className="text-xs font-medium text-slate-500">Total penjualan terposting</span>
              <div className="text-xl font-semibold text-slate-900 mt-2 tabular-nums">{formatRupiah(summary.totalSales)}</div>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <span className="text-xs font-medium text-slate-500">Piutang belum tertagih (AR)</span>
              <div className="text-xl font-semibold text-amber-700 mt-2 tabular-nums">{formatRupiah(summary.totalRemainingAR)}</div>
            </div>
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <span className="text-xs font-medium text-slate-500">Total kas diterima</span>
              <div className="text-xl font-semibold text-emerald-700 mt-2 tabular-nums">{formatRupiah(summary.totalCollected)}</div>
            </div>
          </div>

      {/* Search & Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeSubTab === 'invoices'
                ? 'Cari no. invoice, pelanggan, Tour Code, atau nominal'
                : 'Cari kode, nama pelanggan, NPWP, atau termin'
            }
            className="w-full h-9 pl-9 pr-8 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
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
        </>
      )}

      {activeSubTab === 'margin-report' ? (
        <SalesMarginReportTab
          salesInvoices={salesInvoices}
          purchaseRequests={purchaseRequests}
          coaList={coaList}
          onNavigateTab={onNavigateTab}
        />
      ) : activeSubTab === 'billing-summary' ? (
        <BillingSummaryTab
          billingSummaries={billingSummaries}
          salesInvoices={salesInvoices}
          customers={customers}
          initialSelectedInvoiceIds={pendingBSInvoiceIds}
          onClearInitialSelection={() => setPendingBSInvoiceIds([])}
          onPayInvoices={(invs, notes) => setCreatePaymentBatch({ invoices: invs, notes })}
          onRefreshSummaries={loadBillingSummaries}
          currentUser={currentUser}
          showToast={showToast}
        />
      ) : activeSubTab === 'invoices' ? (
        <div className="space-y-3">
          {selectedInvoiceIdsForBS.length > 0 && (() => {
            const picked = salesInvoices.filter(i => selectedInvoiceIdsForBS.includes(i.id));
            const totalRem = picked.reduce((s, i) => s + Number(i.remainingAmount || 0), 0);
            return (
              <div className="bg-indigo-900 text-white px-4 py-3 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-md">
                <div className="text-xs">
                  <strong>{picked.length} Faktur Penjualan dipilih</strong> • Total Sisa Piutang:{' '}
                  <strong className="font-mono text-emerald-300">{formatRupiah(totalRem)}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedInvoiceIdsForBS([])}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white"
                  >
                    Batal Pilih
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingBSInvoiceIds(selectedInvoiceIdsForBS);
                      setSelectedInvoiceIdsForBS([]);
                      setActiveSubTab('billing-summary');
                    }}
                    className="px-3.5 py-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Buat Billing Summary dari Pilihan
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-3 px-3 w-9 text-center" title="Pilih faktur untuk Billing Summary">BS</th>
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
                  <tr><td colSpan={11} className="py-12 text-center text-slate-400">{salesInvoices.length === 0 ? 'Belum ada faktur penjualan.' : 'Tidak ada faktur yang cocok dengan pencarian/filter.'}</td></tr>
                ) : (
                  filteredInvoices.map(inv => {
                    const linkedBS = activeBSByInvoiceMap.get(inv.id);
                    const canSelectBS = !linkedBS && !['Draft', 'Void', 'Void/Cancelled', 'Dibatalkan', 'Cancelled'].includes(inv.status);
                    const isCheckedBS = selectedInvoiceIdsForBS.includes(inv.id);
                    return (
                    <tr key={inv.id} className={`hover:bg-slate-50 ${inv.status === 'Void/Cancelled' ? 'opacity-65 bg-rose-50/20' : ''} ${isCheckedBS ? 'bg-indigo-50/40' : ''}`}>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          disabled={!canSelectBS}
                          checked={isCheckedBS}
                          onChange={() =>
                            setSelectedInvoiceIdsForBS(prev =>
                              prev.includes(inv.id) ? prev.filter(x => x !== inv.id) : [...prev, inv.id]
                            )
                          }
                          title={linkedBS ? `Sudah masuk di ${linkedBS.summaryNumber}` : 'Centang untuk digabung ke Billing Summary'}
                          className="w-3.5 h-3.5 accent-indigo-600 rounded cursor-pointer disabled:opacity-30"
                        />
                      </td>
                      <td className="py-3 px-4 font-mono font-bold">
                        <button
                          type="button"
                          onClick={() => setViewModalInvoice(inv)}
                          title="Klik untuk melihat detail invoice"
                          className="text-indigo-700 hover:text-indigo-900 hover:underline font-mono font-bold cursor-pointer text-left"
                        >
                          {inv.invoiceNumber}
                        </button>
                        {linkedBS && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setQuickViewBS(linkedBS)}
                              title="Klik untuk membuka Billing Summary"
                              className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[9px] font-mono font-bold hover:bg-purple-100 cursor-pointer"
                            >
                              {linkedBS.summaryNumber}
                            </button>
                          </div>
                        )}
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
                        {(() => {
                          const dispStatus = computeInvoiceDisplayStatus(inv, today);
                          const badgeCls =
                            dispStatus === 'Lunas' ? 'bg-teal-100 text-teal-800'
                            : dispStatus === 'Dibatalkan' ? 'bg-slate-200 text-slate-700'
                            : dispStatus === 'Jatuh Tempo' ? 'bg-rose-100 text-rose-800'
                            : dispStatus === 'Dibayar Sebagian' || dispStatus === 'Menunggu Persetujuan' ? 'bg-amber-100 text-amber-800'
                            : dispStatus === 'Belum Dibayar' ? 'bg-orange-100 text-orange-800'
                            : 'bg-slate-100 text-slate-700';
                          return (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeCls}`}>
                              {dispStatus}
                            </span>
                          );
                        })()}
                        {inv.journalEntryNumber && <div className="text-[10px] font-mono text-indigo-700 mt-0.5">{inv.journalEntryNumber}</div>}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {inv.status === 'Draft' && (
                            <button
                              disabled={isSubmitting}
                              onClick={async () => {
                                setIsSubmitting(true);
                                try {
                                  await saveSalesInvoice(inv, { postNow: true, currentUser, coaList, mappings: coaMappings });
                                  showToast?.(`Faktur ${inv.invoiceNumber} berhasil diposting ke Jurnal Umum.`);
                                  await onRefresh?.();
                                } catch (err) {
                                  showToast?.(err?.message || 'Gagal memposting faktur ke jurnal.', 'error');
                                } finally {
                                  setIsSubmitting(false);
                                }
                              }}
                              className="px-2.5 py-1 text-[10px] font-bold bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-50"
                            >
                              Posting Jurnal
                            </button>
                          )}
                          {(inv.status === 'Posted' || inv.status === 'Issued' || inv.status === 'Belum Dibayar' || inv.status === 'Sebagian Dibayar' || inv.status === 'Dibayar Sebagian') && (Number(inv.remainingAmount) > 0 || inv.remainingAmount === undefined) && (
                            <button
                              onClick={() => setCreatePaymentInvoice(inv)}
                              className="px-2.5 py-1 text-[10px] font-bold bg-emerald-600 text-white rounded-md hover:bg-emerald-700 flex items-center gap-1"
                            >
                              <Banknote className="w-3 h-3" /> Buat Pembayaran
                            </button>
                          )}
                          {inv.status === 'Lunas' && (
                            <span title="Lunas"><CheckCircle2 className="w-4 h-4 text-teal-600" /></span>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3">
          <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full border border-slate-200 overflow-hidden max-h-[94vh] flex flex-col">
            <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingInvoice ? `Edit Faktur Penjualan (${editingInvoice.invoiceNumber})` : 'Buat Faktur Penjualan Baru'}
              </h3>
              <button onClick={() => { setIsInvoiceModalOpen(false); setEditingInvoice(null); }}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs overflow-y-auto">
              {editingInvoice && editingInvoice.status !== 'Draft' && (
                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-indigo-600" />
                  <span>Faktur berstatus <strong>{editingInvoice.status}</strong>. Saat klik <strong>Simpan</strong>, semua perubahan (nominal, item, PPN, tanggal, akun COA) akan otomatis menyinkronkan Jurnal Umum, COA, Buku Besar, Neraca, Laba Rugi, dan Rekap Pajak.</span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Faktur *</label>
                  <input type="text" disabled={Boolean(editingInvoice && editingInvoice.status !== 'Draft')} value={invForm.invoiceNumber} onChange={(e) => setInvForm({ ...invForm, invoiceNumber: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold disabled:opacity-60" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tanggal Faktur *</label>
                  <input type="date" value={invForm.invoiceDate} onChange={(e) => setInvForm({ ...invForm, invoiceDate: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jatuh Tempo</label>
                  <input type="date" value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block font-bold text-slate-700">Pelanggan *</label>
                  {customers.length > 0 && (
                    <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-[10px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setCustomerInputMode('master')}
                        className={`px-2 py-0.5 rounded transition-colors ${customerInputMode === 'master' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
                      >
                        Dari Master
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerInputMode('manual');
                          setInvForm((prev) => ({ ...prev, customerId: '' }));
                        }}
                        className={`px-2 py-0.5 rounded transition-colors ${customerInputMode === 'manual' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
                      >
                        Manual
                      </button>
                    </div>
                  )}
                </div>
                {customers.length > 0 && customerInputMode === 'master' ? (
                  <SearchableSelect
                    options={customers.map(c => ({ value: c.id, label: `${c.code} - ${c.name}` }))}
                    value={invForm.customerId}
                    onChange={(val) => {
                      const c = customers.find(x => x.id === val);
                      setInvForm({
                        ...invForm,
                        customerId: val,
                        customerName: c?.name || '',
                        billingAddress: invForm.billingAddress || c?.address || ''
                      });
                    }}
                    placeholder="Pilih pelanggan..."
                  />
                ) : (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      placeholder="Ketik nama pelanggan / perusahaan..."
                      value={invForm.customerName}
                      onChange={(e) => setInvForm({ ...invForm, customerId: '', customerName: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={saveManualCustomer}
                        onChange={(e) => setSaveManualCustomer(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                      />
                      <span>Simpan pelanggan ini ke Master Pelanggan</span>
                    </label>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  <label className="block font-bold text-slate-700 mb-1">Ref. Sales Order / Booking</label>
                  <input
                    type="text"
                    value={invForm.salesOrderId || invForm.bookingId || ''}
                    onChange={(e) => setInvForm({ ...invForm, salesOrderId: e.target.value })}
                    placeholder="Contoh: SO-202612-001"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Alamat Penagihan (Billing Address)</label>
                <input
                  type="text"
                  value={invForm.billingAddress || ''}
                  onChange={(e) => setInvForm({ ...invForm, billingAddress: e.target.value })}
                  placeholder="Otomatis dari Master Pelanggan atau isi manual..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Keterangan / Judul Faktur *</label>
                <input type="text" value={invForm.title} onChange={(e) => setInvForm({ ...invForm, title: e.target.value })} placeholder="Contoh: Jasa Implementasi Sistem ERP Q4" className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg" />
              </div>

              {/* Rincian Multi-Produk & Service Fee (COA Pendapatan Otomatis dari Master Produk & Jasa) */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-800 uppercase tracking-wide text-[11px]">
                      Rincian Produk / Jasa Penjualan ({(invForm.items || []).length} baris)
                    </span>
                    <div className="text-[10px] text-slate-500">
                      Pilih produk dari <strong>Master Produk &amp; Jasa</strong> agar akun COA Pendapatan (Kredit) terhubung otomatis sesuai pengaturan &quot;Saya jual produk ini&quot;.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setInvForm(prev => ({
                        ...prev,
                        items: [...(prev.items || []), createEmptySalesItem()]
                      }))
                    }
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Tambah Baris Produk
                  </button>
                </div>

                {/* 1 Ceklis Global mewakili semua baris: Harga sudah termasuk Service Fee (Gross-Up Back-Calculate) */}
                <label className="flex items-center gap-2.5 px-3 py-2 bg-indigo-50/80 border border-indigo-200 rounded-lg cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(invForm.includeServiceFee)}
                    onChange={(e) => handleToggleIncludeServiceFee(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                  />
                  <div className="text-[11px]">
                    <span className="font-bold text-indigo-900">Harga sudah termasuk Service Fee (Gross-Up / Back-Calculate)</span>
                    <span className="text-indigo-700 ml-1.5">
                      — Wajib isi <strong>Fee %</strong>. Contoh: input Rp 3.500.000 dengan Fee 2% → otomatis dihitung <strong>Amount Rp 3.431.373</strong> + <strong>Service Fee Rp 68.627</strong> = <strong>Total Rp 3.500.000</strong>.
                    </span>
                  </div>
                </label>

                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 text-[10px] font-bold uppercase">
                        <th className="py-2 px-2.5 min-w-[180px]">Pilih Produk *</th>
                        <th className="py-2 px-2.5 min-w-[170px]">Deskripsi</th>
                        <th className="py-2 px-2 w-16 text-center">Qty</th>
                        <th className="py-2 px-2 w-20 text-center">Unit</th>
                        <th className="py-2 px-2 w-32 text-right">
                          {invForm.includeServiceFee ? 'Harga Jual (All-In)' : 'Amount'}
                        </th>
                        <th className="py-2 px-2 w-20 text-center">
                          Fee %{invForm.includeServiceFee ? ' *' : ''}
                        </th>
                        <th className="py-2 px-2 w-28 text-right">Service Fee</th>
                        <th className="py-2 px-2.5 w-32 text-right">Total Amount</th>
                        <th className="py-2 px-1.5 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(invForm.items || []).map((it, idx) => {
                        const calc = computeSalesLineAmounts({
                          qty: it.qty,
                          unitPrice: it.unitPrice,
                          feePercent: it.feePercent,
                          serviceFee: it.serviceFee,
                          discount: it.discount,
                          includeServiceFee: Boolean(invForm.includeServiceFee)
                        });
                        const feeMissing = Boolean(invForm.includeServiceFee) && Number(it.unitPrice || 0) > 0 && Number(it.feePercent || 0) <= 0;
                        return (
                          <tr key={it.id || idx} className="align-top">
                            <td className="py-2 px-2">
                              <SearchableSelect
                                value={it.productId || ''}
                                onChange={(val) => handleSelectItemProduct(idx, val)}
                                options={sellableProducts.map(p => ({
                                  value: p.id,
                                  label: p.name,
                                  code: p.code,
                                  subtitle: `COA Jual: ${p.salesAccountCode || '4-1001'}`,
                                  extraSearch: `${p.category || ''} ${p.salesAccountCode || ''}`
                                }))}
                                placeholder="Pilih Produk..."
                                searchPlaceholder="Cari Visa, Tiket, Hotel..."
                                size="sm"
                                actionOption={{
                                  label: '➕ Tambah Produk / Jasa Baru',
                                  onSelect: () => setQuickAddProductRowIdx(idx)
                                }}
                                actionPosition="bottom"
                                renderSelected={(opt) => opt ? (
                                  <div className="flex items-center gap-1 truncate">
                                    {opt.code && (
                                      <span className="font-mono font-bold text-[10px] bg-slate-100 text-slate-700 px-1 py-0.5 rounded border border-slate-200 flex-shrink-0">
                                        {opt.code}
                                      </span>
                                    )}
                                    <span className="font-semibold text-slate-800 truncate">{opt.label}</span>
                                  </div>
                                ) : null}
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                placeholder="Isi deskripsi sendiri..."
                                value={it.description}
                                onChange={(e) => handleUpdateInvoiceItem(idx, 'description', e.target.value)}
                                className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-xs"
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="1"
                                value={it.qty}
                                onWheel={(e) => e.target.blur()}
                                onChange={(e) => handleUpdateInvoiceItem(idx, 'qty', Number(e.target.value) || 0)}
                                className="w-full px-1.5 py-1.5 border border-slate-300 rounded-md text-center font-mono font-bold text-xs [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="text"
                                value={it.unit}
                                onChange={(e) => handleUpdateInvoiceItem(idx, 'unit', e.target.value)}
                                className="w-full px-1.5 py-1.5 border border-slate-300 rounded-md text-center text-xs"
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={formatThousandId(it.unitPrice)}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => handleUpdateInvoiceItem(idx, 'unitPrice', parseDigitsOnly(e.target.value))}
                                className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-right font-mono font-bold text-xs"
                              />
                              {invForm.includeServiceFee && Number(it.feePercent || 0) > 0 && (
                                <div className="text-[9px] text-emerald-700 font-mono font-bold text-right mt-0.5">
                                  Amount: {formatThousandId(calc.netUnitPrice)}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={it.feePercent}
                                onWheel={(e) => e.target.blur()}
                                onChange={(e) => handleUpdateInvoiceItem(idx, 'feePercent', Number(e.target.value) || 0)}
                                className={`w-full px-1.5 py-1.5 border rounded-md text-center font-mono font-semibold text-xs [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                  feeMissing ? 'border-rose-400 bg-rose-50 text-rose-700' : 'border-slate-300'
                                }`}
                              />
                              {feeMissing && (
                                <div className="text-[9px] text-rose-600 font-bold text-center mt-0.5">Wajib &gt;0%</div>
                              )}
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="text"
                                inputMode="numeric"
                                readOnly={Boolean(invForm.includeServiceFee)}
                                value={formatThousandId(calc.serviceFee)}
                                onFocus={(e) => !invForm.includeServiceFee && e.target.select()}
                                onChange={(e) => !invForm.includeServiceFee && handleUpdateInvoiceItem(idx, 'serviceFee', parseDigitsOnly(e.target.value))}
                                className={`w-full px-2 py-1.5 border rounded-md text-right font-mono font-semibold text-xs ${
                                  invForm.includeServiceFee
                                    ? 'bg-indigo-50/70 border-indigo-200 text-indigo-800 cursor-not-allowed'
                                    : 'border-slate-300 text-indigo-800'
                                }`}
                              />
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-extrabold text-slate-900 whitespace-nowrap pt-2.5">
                              {formatRupiah(calc.amount)}
                            </td>
                            <td className="py-2 px-1.5 text-center pt-2">
                              <button
                                type="button"
                                onClick={() => handleRemoveInvoiceItem(idx)}
                                className="text-slate-400 hover:text-rose-600 p-1 rounded cursor-pointer"
                                title="Hapus Baris"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Subtotal (Rp) *</label>
                  <input
                    type="text"
                    readOnly
                    value={formatThousandId(invForm.subtotal)}
                    className="w-full px-3 py-2 bg-slate-100 border border-slate-300 rounded-lg font-mono font-bold text-right text-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Diskon (Rp)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatThousandId(invForm.discount)}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setInvForm({ ...invForm, discount: parseDigitsOnly(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-right"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">PPN (%)</label>
                  <select value={invForm.ppnRate} onChange={(e) => setInvForm({ ...invForm, ppnRate: Number(e.target.value) })} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-semibold">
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
                  <button type="button" disabled={isSubmitting} onClick={() => handleSaveInvoice(false)} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold">Simpan</button>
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

      {/* Modal View & Print/PDF Invoice Profesional */}
      {viewModalInvoice && (() => {
        const activeViewInvoice = salesInvoices.find(s => s.id === viewModalInvoice.id) || viewModalInvoice;
        const invoiceTwoStepPayments = getInvoicePaymentsList('sales', activeViewInvoice.id, payments, paymentAllocations);
        return (
          <SalesInvoicePrintModal
            invoice={activeViewInvoice}
            customer={customers.find(c => c.id === activeViewInvoice.customerId || c.name === activeViewInvoice.customerName)}
            twoStepPayments={invoiceTwoStepPayments}
            onClose={() => setViewModalInvoice(null)}
            onEdit={(inv) => {
              setViewModalInvoice(null);
              handleOpenEditInvoice(inv);
            }}
            onDeleteDraft={(inv) => handleDeleteDraftInvoice(inv)}
            onVoid={(inv) => {
              const guard = validateInvoiceCanBeDeletedOrVoided('sales', inv.id, payments, paymentAllocations);
              if (!guard.ok) {
                showToast?.(guard.message, 'error');
                return;
              }
              setVoidModalInvoice(inv);
              setVoidReason('');
            }}
            onCreatePayment={(inv) => setCreatePaymentInvoice(inv)}
            onSelectPayment={(pay, openVoidDirectly = false) =>
              setSelectedPaymentDetail({ payment: pay, openVoidDirectly })
            }
          />
        );
      })()}

      {/* Modal Buat Pembayaran Two-Step (Penerimaan Bayaran — Single atau Batch Billing Summary) */}
      <CreatePaymentModal
        isOpen={Boolean(createPaymentInvoice || createPaymentBatch)}
        onClose={() => {
          setCreatePaymentInvoice(null);
          setCreatePaymentBatch(null);
        }}
        paymentType="penerimaan"
        initialInvoice={createPaymentInvoice}
        initialInvoices={createPaymentBatch?.invoices || null}
        defaultNotes={createPaymentBatch?.notes || ''}
        availableInvoices={salesInvoices}
        coaList={coaList}
        coaMappings={coaMappings}
        taxSettings={taxSettings}
        payments={payments}
        paymentAllocations={paymentAllocations}
        journalSequences={journalSequences}
        accountingPeriods={accountingPeriods}
        currentUser={currentUser}
        onCoaAdded={async () => {
          if (onRefresh) await onRefresh();
        }}
        onSuccess={async () => {
          if (onRefresh) await onRefresh();
          await loadBillingSummaries();
        }}
        showToast={showToast}
      />

      {/* Quick Preview Modal untuk badge Billing Summary pada tabel Faktur */}
      <BillingSummaryPrintModal
        isOpen={Boolean(quickViewBS)}
        onClose={() => setQuickViewBS(null)}
        summary={quickViewBS ? enrichBillingSummary(quickViewBS, salesInvoices) : null}
        customer={customers.find(c => c.id === quickViewBS?.customerId || c.name === quickViewBS?.customerName)}
        onPayAll={(bs) => {
          setQuickViewBS(null);
          setCreatePaymentBatch({ invoices: bs.linkedInvoices, notes: `Pelunasan Billing Summary ${bs.summaryNumber}` });
        }}
      />

      {/* Modal Detail & Void Pembayaran */}
      <PaymentDetailModal
        isOpen={Boolean(selectedPaymentDetail?.payment)}
        onClose={() => setSelectedPaymentDetail(null)}
        payment={selectedPaymentDetail?.payment || null}
        paymentAllocations={paymentAllocations}
        payments={payments}
        salesInvoices={salesInvoices}
        accountingPeriods={accountingPeriods}
        currentUser={currentUser}
        initialShowVoidConfirm={Boolean(selectedPaymentDetail?.openVoidDirectly)}
        onSuccess={async () => {
          if (onRefresh) await onRefresh();
        }}
        showToast={showToast}
      />

      {/* Modal Konfirmasi Void Invoice (z-index di atas Preview Sales Invoice z-[80]) */}
      {voidModalInvoice && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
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

      {/* Modal Quick Add Produk / Jasa Baru (Sama seperti Pembelian & Budget Tour) */}
      <ProductQuickAddModal
        isOpen={quickAddProductRowIdx !== null}
        onClose={() => setQuickAddProductRowIdx(null)}
        productList={mergedProductList}
        coaList={coaList}
        defaultUnit="Pax"
        defaultProductType="Jasa"
        defaultIsSold={true}
        showToast={showToast}
        onSaved={async (savedProduct) => {
          if (!savedProduct) return;
          const targetIdx = quickAddProductRowIdx;
          setLocalAddedProducts(prev => [savedProduct, ...prev.filter(p => p.id !== savedProduct.id)]);
          if (targetIdx !== null && targetIdx !== undefined) {
            applyProductToItemRow(targetIdx, savedProduct);
          }
          showToast?.(`Produk "${savedProduct.code} - ${savedProduct.name}" berhasil ditambahkan ke Master Produk & langsung dipilih.`, 'success');
          await onRefresh?.();
        }}
      />
    </div>
  );
}

