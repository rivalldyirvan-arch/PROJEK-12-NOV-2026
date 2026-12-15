import React, { useState, useEffect, useMemo } from 'react';
import { X, CreditCard, AlertCircle, CheckCircle2, Plus, Trash2, Lock } from 'lucide-react';
import { createTwoStepPayment, saveCOAAccount, recordAuditLog } from '../lib/databaseService';
import {
  generatePaymentNumber,
  validatePeriodNotLocked,
  getActiveAllocatedAmount,
  filterCashBankAccounts
} from '../lib/paymentService';

const formatRp = (val) => `Rp ${Math.round(Number(val) || 0).toLocaleString('id-ID')}`;

export default function CreatePaymentModal({
  isOpen,
  onClose,
  paymentType = 'penerimaan',
  initialInvoice = null,
  initialInvoices = null,
  defaultNotes = '',
  availableInvoices = [],
  coaList = [],
  coaMappings = [],
  taxSettings = null,
  payments = [],
  paymentAllocations = [],
  journalSequences = [],
  accountingPeriods = [],
  currentUser = null,
  onCoaAdded,
  onSuccess,
  showToast
}) {
  const isSales = paymentType === 'penerimaan';
  const invoiceType = isSales ? 'sales' : 'purchase';

  const [paymentNumber, setPaymentNumber] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState('bank');
  const [cashAccountCode, setCashAccountCode] = useState('');
  const [notes, setNotes] = useState('');
  const [allocRows, setAllocRows] = useState([]);
  const [extraInvoiceId, setExtraInvoiceId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [localAddedCoa, setLocalAddedCoa] = useState([]);
  const [showQuickCoa, setShowQuickCoa] = useState(false);
  const [quickCoaType, setQuickCoaType] = useState('bank');
  const [quickCoaCode, setQuickCoaCode] = useState('');
  const [quickCoaName, setQuickCoaName] = useState('');
  const [isSavingCoa, setIsSavingCoa] = useState(false);

  const mergedCoaList = useMemo(() => {
    const base = Array.isArray(coaList) ? coaList : [];
    if (localAddedCoa.length === 0) return base;
    const existingCodes = new Set(base.map((c) => c.code));
    const extras = localAddedCoa.filter((c) => !existingCodes.has(c.code));
    return [...base, ...extras];
  }, [coaList, localAddedCoa]);

  // Filter akun Kas / Bank aktif dari COA (mendukung category 'Asset' maupun 'Aset')
  const cashBankAccounts = useMemo(
    () => filterCashBankAccounts(mergedCoaList),
    [mergedCoaList]
  );

  const suggestNextCashBankCode = (type = 'bank') => {
    const basePrefix = type === 'kas' ? '1-1001' : '1-1002';
    const existingCodes = new Set(mergedCoaList.map((c) => String(c.code || '').trim().toLowerCase()));
    if (!existingCodes.has(basePrefix.toLowerCase())) return basePrefix;
    for (let i = 1; i <= 99; i++) {
      const candidate = `${basePrefix}-${String(i).padStart(2, '0')}`;
      if (!existingCodes.has(candidate.toLowerCase())) return candidate;
    }
    return `${basePrefix}-${Date.now().toString().slice(-3)}`;
  };

  const handleOpenQuickCoa = () => {
    const defaultType = paymentMethod === 'kas' ? 'kas' : 'bank';
    setQuickCoaType(defaultType);
    setQuickCoaCode(suggestNextCashBankCode(defaultType));
    setQuickCoaName(defaultType === 'kas' ? 'Kas Operasional' : 'Bank BCA ');
    setShowQuickCoa(true);
    setErrorMsg('');
  };

  const handleSaveQuickCoa = async () => {
    const cleanCode = String(quickCoaCode || '').trim();
    const cleanName = String(quickCoaName || '').trim();
    if (!cleanCode || !cleanName) {
      setErrorMsg('Kode akun dan nama akun Kas/Bank baru wajib diisi.');
      return;
    }
    const dup = mergedCoaList.find((c) => String(c.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    if (dup) {
      setErrorMsg(`Kode akun "${cleanCode}" sudah digunakan oleh "${dup.name}".`);
      return;
    }
    setIsSavingCoa(true);
    try {
      const newAcc = {
        id: cleanCode,
        code: cleanCode,
        name: cleanName,
        category: 'Asset',
        subCategory: 'Kas & Bank',
        normalBalance: 'Debit',
        level: 3,
        parentCode: quickCoaType === 'kas' ? '1-1001' : '1-1002',
        balance: 0,
        isActive: true
      };
      await saveCOAAccount(newAcc);
      await recordAuditLog({
        userId: currentUser?.id || null,
        userName: currentUser?.fullName || 'Finance',
        action: 'CREATE_COA_QUICK_ADD',
        entityType: 'coa',
        entityId: cleanCode,
        referenceNo: cleanCode,
        afterData: newAcc,
        reason: `Quick Add Akun Kas/Bank (${cleanCode} - ${cleanName})`
      });
      setLocalAddedCoa((prev) => [...prev, newAcc]);
      setCashAccountCode(cleanCode);
      setShowQuickCoa(false);
      setErrorMsg('');
      if (onCoaAdded) {
        await onCoaAdded(newAcc);
      }
      if (showToast) {
        showToast(`Akun ${cleanCode} - ${cleanName} berhasil ditambahkan ke Master COA & dipilih.`, 'success');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal menyimpan akun Kas/Bank baru.');
    } finally {
      setIsSavingCoa(false);
    }
  };

  // Hitung sisa tagihan aktual tiap invoice
  const getInvoiceMeta = (inv) => {
    if (!inv) return { total: 0, paid: 0, remaining: 0, number: '', partnerName: '', partnerId: '' };
    const total = Number(inv.totalAmount ?? inv.totalPayable ?? inv.grandTotal) || 0;
    const activeAlloc = getActiveAllocatedAmount(invoiceType, inv.id, payments, paymentAllocations);
    const paid = activeAlloc > 0 ? activeAlloc : (Number(inv.paidAmount) || 0);
    const remaining = Math.max(0, total - paid);
    return {
      id: inv.id,
      number: isSales ? inv.invoiceNumber : (inv.prNumber || inv.requestNumber),
      partnerName: isSales ? (inv.customerName || 'Pelanggan') : (inv.vendorName || inv.supplier || 'Supplier'),
      partnerId: isSales ? (inv.customerId || '') : (inv.vendorId || ''),
      total,
      paid,
      remaining
    };
  };

  // Reset form saat modal dibuka
  useEffect(() => {
    if (!isOpen) return;
    const today = new Date().toISOString().slice(0, 10);
    setPaymentDate(today);
    setPaymentNumber(
      generatePaymentNumber({
        paymentType,
        paymentDate: today,
        existingPayments: payments,
        sequences: journalSequences
      })
    );
    setPaymentMethod('bank');
    const defaultCash =
      cashBankAccounts.find((c) => String(c.name || '').toLowerCase().includes('bank')) ||
      cashBankAccounts[0];
    setCashAccountCode(defaultCash?.code || '');
    setNotes(defaultNotes || '');
    setErrorMsg('');
    setExtraInvoiceId('');
    setShowQuickCoa(false);

    if (Array.isArray(initialInvoices) && initialInvoices.length > 0) {
      const rows = initialInvoices
        .map(inv => getInvoiceMeta(inv))
        .filter(meta => meta.id && meta.remaining > 0)
        .map(meta => ({
          invoiceId: meta.id,
          invoiceNumber: meta.number,
          partnerName: meta.partnerName,
          partnerId: meta.partnerId,
          total: meta.total,
          remaining: meta.remaining,
          amount: String(meta.remaining)
        }));
      setAllocRows(rows);
    } else if (initialInvoice) {
      const meta = getInvoiceMeta(initialInvoice);
      setAllocRows([
        {
          invoiceId: meta.id,
          invoiceNumber: meta.number,
          partnerName: meta.partnerName,
          partnerId: meta.partnerId,
          total: meta.total,
          remaining: meta.remaining,
          amount: meta.remaining > 0 ? String(meta.remaining) : ''
        }
      ]);
    } else {
      setAllocRows([]);
    }
  }, [isOpen, initialInvoice?.id, initialInvoices, defaultNotes, paymentType]);

  // Jika daftar COA baru termuat setelah modal terbuka dan akun belum terpilih, pilih otomatis
  useEffect(() => {
    if (!isOpen || cashAccountCode || cashBankAccounts.length === 0) return;
    const match =
      paymentMethod === 'kas'
        ? cashBankAccounts.find((c) => /kas|petty/i.test(c.name || ''))
        : cashBankAccounts.find((c) => /bank|bca|mandiri|bni|bri|bsi|cimb/i.test(c.name || ''));
    setCashAccountCode((match || cashBankAccounts[0])?.code || '');
  }, [isOpen, cashAccountCode, cashBankAccounts, paymentMethod]);

  // Update auto number when date changes (only if user hasn't heavily customized or still matches pattern)
  const handleDateChange = (newDate) => {
    setPaymentDate(newDate);
    setErrorMsg('');
  };

  const duplicateCheck = useMemo(() => {
    const clean = String(paymentNumber || '').trim().toLowerCase();
    if (!clean) return false;
    return (payments || []).some(
      (p) => String(p.paymentNumber || '').trim().toLowerCase() === clean
    );
  }, [paymentNumber, payments]);

  const periodCheck = useMemo(
    () => validatePeriodNotLocked(paymentDate, accountingPeriods),
    [paymentDate, accountingPeriods]
  );

  // Kandidat invoice tambahan yang belum masuk daftar alokasi dan masih ada sisa tagihan
  const remainingCandidateInvoices = useMemo(() => {
    const usedIds = new Set(allocRows.map((r) => r.invoiceId));
    return (availableInvoices || [])
      .map((inv) => ({ raw: inv, meta: getInvoiceMeta(inv) }))
      .filter(({ raw, meta }) => {
        if (usedIds.has(meta.id)) return false;
        if (meta.remaining <= 0) return false;
        const st = String(raw.status || '');
        if (st === 'Draft' || st === 'Ditolak' || st === 'Dibatalkan' || st === 'Void' || st === 'Menunggu Persetujuan') {
          return false;
        }
        return true;
      });
  }, [availableInvoices, allocRows, payments, paymentAllocations]);

  const handleAddInvoiceRow = () => {
    if (!extraInvoiceId) return;
    const found = remainingCandidateInvoices.find((c) => c.meta.id === extraInvoiceId);
    if (!found) return;
    setAllocRows((prev) => [
      ...prev,
      {
        invoiceId: found.meta.id,
        invoiceNumber: found.meta.number,
        partnerName: found.meta.partnerName,
        partnerId: found.meta.partnerId,
        total: found.meta.total,
        remaining: found.meta.remaining,
        amount: String(found.meta.remaining)
      }
    ]);
    setExtraInvoiceId('');
    setErrorMsg('');
  };

  const handleRemoveRow = (invoiceId) => {
    setAllocRows((prev) => prev.filter((r) => r.invoiceId !== invoiceId));
  };

  const handleAmountChange = (invoiceId, val) => {
    const sanitized = val.replace(/[^0-9.]/g, '');
    setAllocRows((prev) =>
      prev.map((r) => (r.invoiceId === invoiceId ? { ...r, amount: sanitized } : r))
    );
    setErrorMsg('');
  };

  const totalPaymentAmount = useMemo(
    () => allocRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
    [allocRows]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!paymentNumber.trim()) {
      setErrorMsg('Nomor pembayaran wajib diisi.');
      return;
    }
    if (duplicateCheck) {
      setErrorMsg(`Nomor pembayaran "${paymentNumber.trim()}" sudah digunakan. Gunakan nomor lain.`);
      return;
    }
    if (!periodCheck.ok) {
      setErrorMsg(periodCheck.message);
      return;
    }
    if (!cashAccountCode) {
      setErrorMsg('Pilih akun Kas / Bank terlebih dahulu.');
      return;
    }
    if (allocRows.length === 0) {
      setErrorMsg('Minimal satu invoice harus dialokasikan.');
      return;
    }

    const parsedAllocations = [];
    for (const row of allocRows) {
      const amt = Number(row.amount) || 0;
      if (amt <= 0) {
        setErrorMsg(`Nominal pembayaran untuk ${row.invoiceNumber} harus lebih dari Rp 0.`);
        return;
      }
      if (amt > row.remaining + 0.01) {
        setErrorMsg(
          `Jumlah bayar untuk ${row.invoiceNumber} (${formatRp(amt)}) melebihi sisa tagihan (${formatRp(row.remaining)}).`
        );
        return;
      }
      parsedAllocations.push({
        invoiceId: row.invoiceId,
        invoiceNumber: row.invoiceNumber,
        amount: amt
      });
    }

    const selectedCoa = cashBankAccounts.find((c) => c.code === cashAccountCode);
    const primaryRow = allocRows[0];

    setIsSubmitting(true);
    try {
      const res = await createTwoStepPayment({
        paymentType,
        paymentNumber: paymentNumber.trim(),
        paymentDate,
        cashAccountCode,
        cashAccountName: selectedCoa?.name || '',
        paymentMethod,
        partnerId: primaryRow?.partnerId || '',
        partnerName: primaryRow?.partnerName || '',
        notes: notes.trim(),
        allocations: parsedAllocations,
        currentUser,
        coaList: mergedCoaList,
        coaMappings,
        taxSettings
      });

      if (showToast) {
        showToast(
          `Pembayaran ${res.payment.paymentNumber} (${formatRp(totalPaymentAmount)}) berhasil dicatat & dijurnal (${res.journal.journalNumber}).`,
          'success'
        );
      }
      if (onSuccess) onSuccess(res);
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal mencatat pembayaran.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl ${isSales ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'}`}>
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">
                {isSales ? 'Buat Penerimaan Bayaran (Penjualan)' : 'Buat Pengiriman Bayaran (Pembelian)'}
              </h3>
              <p className="text-xs text-slate-500">
                {isSales
                  ? 'Jurnal otomatis: Dr Kas/Bank → Cr Piutang Usaha'
                  : 'Jurnal otomatis: Dr Hutang Usaha → Cr Kas/Bank'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!periodCheck.ok && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
              <Lock className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{periodCheck.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Nomor Pembayaran <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={paymentNumber}
                onChange={(e) => {
                  setPaymentNumber(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="PAY-IN-202612-0001"
                className={`w-full px-3 py-2 text-sm border rounded-xl focus:outline-none focus:ring-2 ${
                  duplicateCheck
                    ? 'border-rose-400 bg-rose-50 focus:ring-rose-200'
                    : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-500'
                }`}
              />
              {duplicateCheck && (
                <p className="text-xs text-rose-600 mt-1">
                  Nomor pembayaran sudah ada (duplikat ditolak).
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Tanggal Pembayaran <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Metode Pembayaran
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  const nextMethod = e.target.value;
                  setPaymentMethod(nextMethod);
                  const preferred =
                    nextMethod === 'kas'
                      ? cashBankAccounts.find((c) => c.code.startsWith('1-1001') || /\bkas\b|petty/i.test(c.name || ''))
                      : cashBankAccounts.find((c) => c.code.startsWith('1-1002') || /bank|bca|mandiri|bni|bri|bsi|cimb/i.test(c.name || ''));
                  if (preferred) setCashAccountCode(preferred.code);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-500 bg-white"
              >
                <option value="bank">Transfer Bank</option>
                <option value="kas">Kas / Tunai</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-600">
                  Akun Kas / Bank <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => (showQuickCoa ? setShowQuickCoa(false) : handleOpenQuickCoa())}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  title="Tambah rekening bank atau akun kas baru langsung ke Master COA"
                >
                  <Plus className="w-3 h-3" />
                  {showQuickCoa ? 'Tutup' : 'Tambah Akun Kas/Bank'}
                </button>
              </div>
              <select
                value={cashAccountCode}
                onChange={(e) => setCashAccountCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-500 bg-white"
              >
                <option value="">-- Pilih Akun Kas / Bank --</option>
                {cashBankAccounts.map((acc) => (
                  <option key={acc.code} value={acc.code}>
                    {acc.code} - {acc.name}
                  </option>
                ))}
              </select>

              {showQuickCoa && (
                <div className="mt-2 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-indigo-900">
                      Tambah Akun Kas / Bank Baru (Tersimpan ke Master COA)
                    </span>
                    <div className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCoaType('bank');
                          setQuickCoaCode(suggestNextCashBankCode('bank'));
                        }}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          quickCoaType === 'bank' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        Bank
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCoaType('kas');
                          setQuickCoaCode(suggestNextCashBankCode('kas'));
                        }}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          quickCoaType === 'kas' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        Kas
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={quickCoaCode}
                      onChange={(e) => setQuickCoaCode(e.target.value)}
                      placeholder="1-1002-01"
                      className="col-span-4 px-2.5 py-1.5 text-xs font-mono border border-indigo-200 rounded-lg bg-white"
                    />
                    <input
                      type="text"
                      value={quickCoaName}
                      onChange={(e) => setQuickCoaName(e.target.value)}
                      placeholder="Contoh: Bank BCA - 5420192811"
                      className="col-span-8 px-2.5 py-1.5 text-xs border border-indigo-200 rounded-lg bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowQuickCoa(false)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={isSavingCoa}
                      onClick={handleSaveQuickCoa}
                      className="px-3 py-1 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
                    >
                      {isSavingCoa ? 'Menyimpan...' : 'Simpan & Pilih Akun'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Alokasi ke Invoice */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Alokasi Pembayaran ke Invoice
                </h4>
                <p className="text-xs text-slate-500">
                  Ubah nominal untuk pembayaran cicilan/sebagian, atau tambahkan invoice lain.
                </p>
              </div>
              {remainingCandidateInvoices.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={extraInvoiceId}
                    onChange={(e) => setExtraInvoiceId(e.target.value)}
                    className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white max-w-[230px]"
                  >
                    <option value="">+ Tambah Invoice Lain...</option>
                    {remainingCandidateInvoices.map(({ meta }) => (
                      <option key={meta.id} value={meta.id}>
                        {meta.number} ({meta.partnerName}) — Sisa {formatRp(meta.remaining)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddInvoiceRow}
                    disabled={!extraInvoiceId}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" /> Tambah
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50/60 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">No. Invoice</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isSales ? 'Pelanggan' : 'Vendor'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Total Tagihan</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Sisa Tagihan</th>
                    <th className="text-right px-4 py-2.5 font-semibold w-48">Jumlah Dibayar</th>
                    <th className="px-2 py-2.5 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allocRows.map((row) => {
                    const numAmt = Number(row.amount) || 0;
                    const over = numAmt > row.remaining + 0.01;
                    return (
                      <tr key={row.invoiceId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{row.invoiceNumber}</td>
                        <td className="px-3 py-2.5 text-slate-600">{row.partnerName}</td>
                        <td className="px-3 py-2.5 text-right text-slate-600">{formatRp(row.total)}</td>
                        <td className="px-3 py-2.5 text-right font-medium text-amber-700">{formatRp(row.remaining)}</td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={row.amount}
                              onChange={(e) => handleAmountChange(row.invoiceId, e.target.value)}
                              className={`w-32 text-right px-2.5 py-1.5 text-sm font-semibold border rounded-lg focus:outline-none focus:ring-2 ${
                                over
                                  ? 'border-rose-400 bg-rose-50 text-rose-700 focus:ring-rose-200'
                                  : 'border-slate-300 text-slate-800 focus:ring-indigo-200'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => handleAmountChange(row.invoiceId, String(row.remaining))}
                              title="Isi penuh sesuai sisa tagihan"
                              className="px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded"
                            >
                              Penuh
                            </button>
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {allocRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.invoiceId)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded"
                              title="Hapus baris"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {allocRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-400 text-xs">
                        Belum ada invoice yang dipilih.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Catatan Pembayaran
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Transfer BCA tahap 1 / Pelunasan invoice..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-500"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs text-slate-500 block">Total Pembayaran</span>
            <span className="text-lg font-bold text-slate-900">{formatRp(totalPaymentAmount)}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isSubmitting || duplicateCheck || !periodCheck.ok || totalPaymentAmount <= 0}
              className={`inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white rounded-xl shadow-sm transition-colors disabled:opacity-50 ${
                isSales
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSubmitting ? 'Menyimpan...' : 'Simpan & Posting Jurnal'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
