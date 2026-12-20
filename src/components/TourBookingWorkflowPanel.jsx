import React, { useState, useMemo, useEffect } from 'react';
import {
  Tag,
  CheckCircle2,
  XCircle,
  FileText,
  ArrowRight,
  CreditCard,
  Award,
  AlertTriangle,
  ExternalLink,
  Ban,
  ShieldCheck,
  Clock
} from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import { filterCashBankAccounts } from '../lib/paymentService';
import {
  PAYMENT_TERM_OPTIONS,
  DEFAULT_TOUR_COA,
  getTravelRoleCapabilities,
  calculateCommercialPricing,
  ensureBookingWorkflow,
  saveCommercialPricing,
  reviewDiscountRequest,
  createOrReviseProformaInvoice,
  updateProformaStatus,
  convertBookingToSalesOrder,
  issueTourSalesInvoice,
  recordTourPayment,
  verifyCompletionAndRecognizeRevenue,
  cancelBookingWorkflow
} from '../lib/travelWorkflowService';
import ProformaInvoiceModal from './ProformaInvoiceModal';

const formatThousandId = (val) => (Number(val) || 0).toLocaleString('id-ID');
const parseDigitsOnly = (raw) => {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

export default function TourBookingWorkflowPanel({
  booking,
  tour,
  estimatedModalPerPax = 0,
  baseSellingPricePerPax = 0,
  customerList = [],
  salesInvoices = [],
  coaList = [],
  allBookings = [],
  currentUser = null,
  initialStage = 'pricing',
  onRefresh,
  onNavigateTab,
  showToast
}) {
  const b = useMemo(() => ensureBookingWorkflow(booking, baseSellingPricePerPax), [booking, baseSellingPricePerPax]);
  const caps = useMemo(() => getTravelRoleCapabilities(currentUser), [currentUser]);
  const linkedCustomer = useMemo(
    () => customerList.find(c => c.id === b.customerId || c.name === b.customerName) || null,
    [customerList, b.customerId, b.customerName]
  );
  const linkedInvoice = useMemo(
    () => salesInvoices.find(inv => inv.id === b.salesInvoiceId || (inv.bookingId && inv.bookingId === b.id)) || null,
    [salesInvoices, b.salesInvoiceId, b.id]
  );

  const [activeStage, setActiveStage] = useState(initialStage || 'pricing'); // 'pricing' | 'proforma' | 'sales' | 'payment' | 'completion'
  useEffect(() => {
    if (initialStage) setActiveStage(initialStage);
  }, [initialStage]);
  const [busy, setBusy] = useState(false);

  // Stage 1: Commercial Pricing State
  const [pricingForm, setPricingForm] = useState({
    discountMode: b.pricing.discountMode || 'nominal',
    discountPercent: b.pricing.discountPercent || 0,
    discountAmount: b.pricing.totalDiscount || 0,
    additionalFee: b.pricing.additionalFee || 0,
    taxRate: b.pricing.taxRate || 0,
    paymentTermType: b.pricing.paymentTermType || 'CLIENT_APPROVAL',
    dpPercent: b.pricing.dpPercent ?? 30,
    discountReason: b.discountApproval?.reason || ''
  });
  const [managerNote, setManagerNote] = useState('');

  // Stage 2: Proforma Modal
  const [docModal, setDocModal] = useState({ open: false, mode: 'proforma' });

  // Stage 4: Payment State
  const [payForm, setPayForm] = useState({
    paymentType: linkedInvoice ? 'Pelunasan' : 'DP',
    amount: linkedInvoice
      ? Math.max(0, Number(linkedInvoice.remainingAmount || 0))
      : (b.pricing.dpAmount || b.pricing.grandTotal || 0),
    paymentDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'Transfer Bank',
    accountCode: DEFAULT_TOUR_COA.BANK,
    proofRef: '',
    notes: ''
  });

  // Stage 5: Completion & Revenue Recognition State
  const [compForm, setCompForm] = useState({
    completionDate: tour?.returnDate || new Date().toISOString().slice(0, 10),
    recognitionPercent: 100,
    verificationNote: 'Seluruh layanan paket tour telah dilaksanakan sesuai kontrak'
  });

  const estimatedTotalModal = estimatedModalPerPax * b.seats;
  const livePricing = useMemo(
    () =>
      calculateCommercialPricing({
        basePricePerPax: b.pricing.basePricePerPax || baseSellingPricePerPax,
        seats: b.seats,
        discountMode: pricingForm.discountMode,
        discountPercent: pricingForm.discountPercent,
        discountAmount: pricingForm.discountAmount,
        additionalFee: pricingForm.additionalFee,
        estimatedTotalModal,
        paymentTermType: pricingForm.paymentTermType,
        dpPercent: pricingForm.dpPercent,
        taxRate: pricingForm.taxRate
      }),
    [b.pricing.basePricePerPax, baseSellingPricePerPax, b.seats, pricingForm, estimatedTotalModal]
  );

  const runAction = async (fn, successMsg) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (successMsg) showToast?.(successMsg, 'success');
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast?.(err?.message || 'Terjadi kesalahan saat memproses workflow.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const cashBankAccounts = useMemo(
    () => filterCashBankAccounts(coaList),
    [coaList]
  );

  // Sinkronisasi status & nominal pembayaran dari Sales Invoice (Penjualan & Piutang) + Booking
  const paymentSync = useMemo(() => {
    const totalTagihan = Number(linkedInvoice?.totalAmount ?? b.pricing.grandTotal ?? 0);
    const invPaid = Number(linkedInvoice?.paidAmount ?? 0);
    const invAdvance = Number(linkedInvoice?.advanceAllocated ?? 0);
    const totalPaid = Math.max(Number(b.totalPaidAmount || 0), invPaid + invAdvance);
    const isLunas =
      linkedInvoice?.status === 'Lunas' ||
      linkedInvoice?.status === 'Paid' ||
      b.paymentStatus === 'Paid' ||
      (totalTagihan > 0 && totalPaid >= totalTagihan - 0.01);
    const remaining = isLunas ? 0 : Math.max(0, totalTagihan - totalPaid);
    const statusLabel = isLunas
      ? 'Lunas (Paid)'
      : totalPaid > 0.01 || ['Dibayar Sebagian', 'Sebagian Dibayar', 'Partially Paid'].includes(linkedInvoice?.status)
      ? 'Dibayar Sebagian'
      : b.paymentStatus || 'Unpaid';
    return { totalTagihan, totalPaid, remaining, isLunas, statusLabel };
  }, [linkedInvoice, b.pricing.grandTotal, b.totalPaidAmount, b.paymentStatus]);

  const contractDpp = Number(linkedInvoice?.dpp || b.pricing.finalTotal || 0);
  const isRevenueDone =
    ['Completed', 'Closed'].includes(b.completionStatus) &&
    (contractDpp <= 0 || Number(b.recognizedRevenueAmount || 0) >= contractDpp - 0.01);

  const stageItems = [
    { id: 'pricing', label: '1. Pricing & Diskon', done: b.priceFinalized },
    { id: 'proforma', label: '2. Proforma', done: b.proforma?.status === 'Approved by Client' },
    { id: 'sales', label: '3. Sales & Invoice', done: Boolean(linkedInvoice) },
    { id: 'payment', label: '4. Payment & AR', done: paymentSync.isLunas },
    { id: 'completion', label: '5. Completion & Revenue', done: isRevenueDone }
  ];

  return (
    <div className="bg-slate-50/90 border border-slate-200 rounded-xl p-3.5 space-y-3 mt-2">
      {/* Workflow Step Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {stageItems.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setActiveStage(st.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                activeStage === st.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : st.done
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {st.done && <CheckCircle2 className="w-3 h-3" />}
              {st.label}
            </button>
          ))}
        </div>

        {b.status !== 'Cancelled' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const reason = window.prompt(`Alasan pembatalan booking ${b.bookingNumber}? (Histori & jurnal akan dibalik otomatis, tidak dihapus permanen)`);
              if (!reason || !reason.trim()) return;
              runAction(
                () => cancelBookingWorkflow({ booking: b, invoice: linkedInvoice, reason, currentUser, coaList }),
                `Booking ${b.bookingNumber} dibatalkan beserta reversal/refund otomatis.`
              );
            }}
            className="px-2.5 py-1 text-[10px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Ban className="w-3 h-3" />
            Batalkan Booking
          </button>
        )}
      </div>

      {/* STAGE 1: COMMERCIAL PRICING & DISCOUNT APPROVAL */}
      {activeStage === 'pricing' && (
        <div className="space-y-3 text-xs">
          {/* Status Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2.5 rounded-lg border border-slate-200">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-indigo-600" />
              <span className="font-bold text-slate-800">Commercial Pricing & Approval Diskon</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                b.discountStatus === 'Approved' || b.discountStatus === 'No Discount'
                  ? 'bg-emerald-100 text-emerald-800'
                  : b.discountStatus === 'Pending Approval'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-rose-100 text-rose-800'
              }`}>
                Diskon: {b.discountStatus}
              </span>
              {b.priceFinalized && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                  ✓ Harga Final Disetujui
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              Harga Dasar Master: <strong className="font-mono text-slate-800">{formatRupiah(livePricing.basePricePerPax)}/pax</strong> × {b.seats} pax = <strong className="font-mono">{formatRupiah(livePricing.initialTotal)}</strong>
            </div>
          </div>

          {/* Pricing Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Metode Diskon</label>
              <select
                value={pricingForm.discountMode}
                onChange={(e) => setPricingForm({ ...pricingForm, discountMode: e.target.value })}
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-semibold"
              >
                <option value="nominal">Nominal (Rp)</option>
                <option value="percent">Persentase (%)</option>
              </select>
            </div>
            {pricingForm.discountMode === 'percent' ? (
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Diskon (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={pricingForm.discountPercent}
                  onChange={(e) => setPricingForm({ ...pricingForm, discountPercent: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
                />
              </div>
            ) : (
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Diskon (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatThousandId(pricingForm.discountAmount)}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setPricingForm({ ...pricingForm, discountAmount: parseDigitsOnly(e.target.value) })}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
                />
              </div>
            )}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Biaya Tambahan</label>
              <input
                type="text"
                inputMode="numeric"
                value={formatThousandId(pricingForm.additionalFee)}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPricingForm({ ...pricingForm, additionalFee: parseDigitsOnly(e.target.value) })}
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono font-bold text-right"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">PPN (%)</label>
              <select
                value={pricingForm.taxRate}
                onChange={(e) => setPricingForm({ ...pricingForm, taxRate: Number(e.target.value) || 0 })}
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-bold"
              >
                <option value={0}>0% (Non-PPN)</option>
                <option value={1.1}>1,1% (PPN Tour)</option>
                <option value={11}>11% (PPN Umum)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Termin Pembayaran (Trigger Invoice)</label>
              <select
                value={pricingForm.paymentTermType}
                onChange={(e) => setPricingForm({ ...pricingForm, paymentTermType: e.target.value })}
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-semibold"
              >
                {PAYMENT_TERM_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>

          {pricingForm.paymentTermType === 'DP_REQUIRED' && (
            <div className="flex flex-wrap items-center gap-3 bg-indigo-50/70 p-2.5 rounded-lg border border-indigo-200">
              <label className="text-[11px] font-bold text-indigo-900">Syarat DP (%):</label>
              <input
                type="number"
                min="1"
                max="100"
                value={pricingForm.dpPercent}
                onChange={(e) => setPricingForm({ ...pricingForm, dpPercent: Number(e.target.value) || 0 })}
                className="w-20 px-2 py-1 text-xs bg-white border border-indigo-300 rounded font-mono font-bold text-center"
              />
              <span className="text-[11px] text-indigo-800">
                Nominal DP: <strong className="font-mono">{formatRupiah(livePricing.dpAmount)}</strong> • Sisa Tagihan: <strong className="font-mono">{formatRupiah(livePricing.remainingAfterDp)}</strong>
              </span>
            </div>
          )}

          {/* Margin & Final Price Preview */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-3 rounded-lg border border-slate-200">
            <div>
              <div className="text-[10px] text-slate-400">Harga Final / Pax</div>
              <div className="font-mono font-extrabold text-slate-800">{formatRupiah(livePricing.finalPricePerPax)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Total Tagihan (incl. PPN)</div>
              <div className="font-mono font-extrabold text-emerald-700">{formatRupiah(livePricing.grandTotal)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Margin Sebelum Diskon</div>
              <div className="font-mono font-bold text-slate-700">{livePricing.marginBeforeDiscount}%</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Margin Setelah Diskon</div>
              <div className={`font-mono font-extrabold ${livePricing.marginAfterDiscount < 10 ? 'text-rose-600' : 'text-emerald-700'}`}>
                {livePricing.marginAfterDiscount}%
              </div>
            </div>
          </div>

          {livePricing.totalDiscount > 0 && (
            <div>
              <input
                type="text"
                placeholder="Alasan pengajuan diskon untuk pemeriksaan Manager..."
                value={pricingForm.discountReason}
                onChange={(e) => setPricingForm({ ...pricingForm, discountReason: e.target.value })}
                className="w-full px-3 py-1.5 text-xs bg-white border border-amber-300 rounded-lg"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy || b.status === 'Cancelled'}
              onClick={() =>
                runAction(
                  () => saveCommercialPricing(b, { ...pricingForm, estimatedTotalModal }, currentUser),
                  livePricing.totalDiscount > 0
                    ? `Pengajuan diskon ${formatRupiah(livePricing.totalDiscount)} dikirim ke Manager (Pending Approval).`
                    : `Harga final ${b.bookingNumber} berhasil difinalisasi.`
                )
              }
              className="px-3.5 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
            >
              {livePricing.totalDiscount > 0 ? 'Ajukan Diskon ke Manager' : 'Simpan & Finalisasi Harga'}
            </button>

            {/* Manager Approval Panel */}
            {b.discountStatus === 'Pending Approval' && caps.canApproveDiscount && (
              <div className="flex flex-wrap items-center gap-2 bg-amber-50 p-2 rounded-lg border border-amber-300">
                <input
                  type="text"
                  placeholder="Catatan Manager..."
                  value={managerNote}
                  onChange={(e) => setManagerNote(e.target.value)}
                  className="px-2 py-1 text-xs bg-white border border-amber-300 rounded w-44"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () => reviewDiscountRequest(b, { decision: 'APPROVE', note: managerNote }, currentUser),
                      'Diskon disetujui Manager! Harga final aktif.'
                    )
                  }
                  className="px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Setujui Diskon
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () => reviewDiscountRequest(b, { decision: 'REJECT', note: managerNote || 'Margin terlalu rendah' }, currentUser),
                      'Pengajuan diskon ditolak Manager. Admin dapat mengajukan ulang.'
                    )
                  }
                  className="px-2.5 py-1 text-xs font-bold text-rose-700 bg-rose-100 hover:bg-rose-200 rounded flex items-center gap-1 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Tolak
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STAGE 2: PROFORMA INVOICE */}
      {activeStage === 'proforma' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-lg border border-slate-200">
            <div>
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-amber-600" />
                Proforma Invoice (Dokumen Non-Jurnal)
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {b.proforma
                  ? `${b.proforma.proformaNumber} • Status: ${b.proforma.status} • Total: ${formatRupiah(b.proforma.grandTotal)}`
                  : 'Belum ada Proforma Invoice. Pastikan harga final sudah disetujui terlebih dahulu.'}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !b.priceFinalized || b.status === 'Cancelled'}
                onClick={() =>
                  runAction(
                    () =>
                      createOrReviseProformaInvoice(
                        b,
                        tour,
                        linkedCustomer,
                        { existingProformaNumbers: allBookings.map(x => x.proforma?.proformaNumber).filter(Boolean) },
                        currentUser
                      ),
                    b.proforma ? 'Revisi Proforma Invoice berhasil diterbitkan.' : 'Proforma Invoice berhasil dibuat (tanpa jurnal).'
                  )
                }
                className="px-3 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-40 rounded-lg cursor-pointer"
              >
                {b.proforma ? 'Revisi Proforma Invoice' : 'Create Proforma Invoice'}
              </button>
              {b.proforma && (
                <button
                  type="button"
                  onClick={() => setDocModal({ open: true, mode: 'proforma' })}
                  className="px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg cursor-pointer"
                >
                  Preview / Cetak PDF & Approval Klien
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STAGE 3: SALES ORDER & SALES INVOICE */}
      {activeStage === 'sales' && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Sales Order Card */}
            <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2">
              <div className="font-bold text-slate-800">3A. Sales Order</div>
              {b.salesOrder ? (
                <div className="text-[11px] space-y-0.5 text-slate-600">
                  <div>No. SO: <strong className="font-mono text-indigo-800">{b.salesOrder.soNumber}</strong></div>
                  <div>Total Final: <strong className="font-mono">{formatRupiah(b.salesOrder.grandTotal)}</strong></div>
                  <div>Status: <span className="font-bold text-emerald-700">{b.salesOrder.status}</span></div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">
                  Setelah Proforma Invoice disetujui klien, klik tombol di bawah untuk mengonversi Booking ke Sales Order tanpa input ulang.
                </div>
              )}
              {!b.salesOrder && (
                <button
                  type="button"
                  disabled={busy || b.proforma?.status !== 'Approved by Client' || b.status === 'Cancelled'}
                  onClick={() =>
                    runAction(
                      () =>
                        convertBookingToSalesOrder(
                          b,
                          tour,
                          linkedCustomer,
                          { existingSoNumbers: allBookings.map(x => x.salesOrder?.soNumber).filter(Boolean) },
                          currentUser
                        ),
                      'Booking berhasil dikonversi menjadi Sales Order!'
                    )
                  }
                  className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  Convert to Sales
                </button>
              )}
            </div>

            {/* Sales Invoice Card */}
            <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2">
              <div className="font-bold text-slate-800">3B. Sales Invoice (Deferred Revenue)</div>
              {linkedInvoice ? (
                <div className="text-[11px] space-y-1 text-slate-600">
                  <div>No. Invoice: <strong className="font-mono text-emerald-800">{linkedInvoice.invoiceNumber}</strong> ({linkedInvoice.status})</div>
                  <div>Total: <strong className="font-mono">{formatRupiah(linkedInvoice.totalAmount)}</strong> • Sisa Piutang: <strong className="font-mono text-rose-700">{formatRupiah(linkedInvoice.remainingAmount)}</strong></div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDocModal({ open: true, mode: 'invoice' })}
                      className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg cursor-pointer"
                    >
                      Preview / Cetak Invoice
                    </button>
                    {onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab('sales')}
                        className="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Buka di Penjualan & Piutang
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-[11px] text-slate-500">
                    {b.pricing.paymentTermType === 'DP_REQUIRED'
                      ? `Mekanisme B aktif: butuh DP terverifikasi min. ${formatRupiah(b.pricing.dpAmount)} (diterima: ${formatRupiah(b.advancePaidAmount)}).`
                      : 'Mekanisme A aktif: Sales Invoice dapat langsung diterbitkan setelah Sales Order terbentuk.'}
                  </div>
                  <button
                    type="button"
                    disabled={busy || !b.salesOrder || b.status === 'Cancelled'}
                    onClick={() =>
                      runAction(
                        () => issueTourSalesInvoice({ booking: b, tour, customer: linkedCustomer, currentUser, coaList }),
                        'Sales Invoice Tour berhasil diterbitkan (Dr Piutang Usaha / Cr Pendapatan Diterima Dimuka).'
                      )
                    }
                    className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg cursor-pointer"
                  >
                    Terbitkan Sales Invoice
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STAGE 4: PAYMENT & ACCOUNT RECEIVABLE */}
      {activeStage === 'payment' && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-white p-2.5 rounded-lg border border-slate-200">
            <div>
              <div className="text-[10px] text-slate-400">Uang Muka (Pra-Invoice)</div>
              <div className="font-mono font-bold text-indigo-700">{formatRupiah(b.advancePaidAmount)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Total Pembayaran Terverifikasi</div>
              <div className="font-mono font-bold text-emerald-700">{formatRupiah(paymentSync.totalPaid)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Status Pembayaran</div>
              <div className={`font-bold flex items-center gap-1 ${paymentSync.isLunas ? 'text-emerald-700' : 'text-slate-800'}`}>
                {paymentSync.isLunas && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                <span>{paymentSync.statusLabel}</span>
              </div>
            </div>
          </div>

          {paymentSync.isLunas && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>
                  Tagihan {linkedInvoice?.invoiceNumber ? <strong className="font-mono">{linkedInvoice.invoiceNumber}</strong> : 'booking ini'} sudah <strong>LUNAS</strong> terverifikasi ({formatRupiah(paymentSync.totalPaid)}) — tersinkronisasi otomatis dengan modul Penjualan &amp; Piutang. Tidak perlu mencatat pembayaran ulang.
                </span>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('sales')}
                  className="px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  Lihat di Penjualan &amp; Piutang
                </button>
              )}
            </div>
          )}

          {!paymentSync.isLunas && b.status !== 'Cancelled' && (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 bg-white p-3 rounded-lg border border-slate-200 items-end">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Jenis</label>
                <select
                  value={payForm.paymentType}
                  onChange={(e) => setPayForm({ ...payForm, paymentType: e.target.value })}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg font-semibold"
                >
                  <option value="DP">DP</option>
                  <option value="Cicilan">Cicilan</option>
                  <option value="Pelunasan">Pelunasan</option>
                  <option value="Refund">Refund</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Nominal (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatThousandId(payForm.amount)}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setPayForm({ ...payForm, amount: parseDigitsOnly(e.target.value) })}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg font-mono font-bold text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Akun Kas/Bank</label>
                <select
                  value={payForm.accountCode}
                  onChange={(e) => setPayForm({ ...payForm, accountCode: e.target.value })}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg font-semibold"
                >
                  {cashBankAccounts.map(c => (
                    <option key={c.code} value={c.code}>{c.code} - {c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Ref / Bukti Transfer</label>
                <input
                  type="text"
                  placeholder="TRF-001"
                  value={payForm.proofRef}
                  onChange={(e) => setPayForm({ ...payForm, proofRef: e.target.value })}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    () =>
                      recordTourPayment({
                        booking: b,
                        invoice: linkedInvoice,
                        ...payForm,
                        currentUser,
                        coaList
                      }),
                    `Pembayaran ${payForm.paymentType} (${formatRupiah(payForm.amount)}) berhasil dicatat & dijurnal.`
                  )
                }
                className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center justify-center gap-1 cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Catat Bayar
              </button>
            </div>
          )}

          {b.payments.length > 0 && (
            <div className="space-y-1">
              {b.payments.map(p => (
                <div key={p.id} className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-slate-200 text-[11px]">
                  <div>
                    <span className="font-bold text-slate-800">{p.paymentType}</span>
                    <span className="mx-1.5 text-slate-400">•</span>
                    <span>{formatDateIndo(p.paymentDate)}</span>
                    <span className="mx-1.5 text-slate-400">•</span>
                    <span className="font-mono text-indigo-700">{p.journalEntryNumber}</span>
                  </div>
                  <span className="font-mono font-bold text-emerald-700">{formatRupiah(p.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* STAGE 5: TOUR COMPLETION & REVENUE RECOGNITION */}
      {activeStage === 'completion' && (() => {
        const contractValue = Number(linkedInvoice?.dpp || b.pricing.finalTotal || 0);
        const alreadyRecognized = Number(b.recognizedRevenueAmount || 0);
        const remainingToRecognize = Math.max(0, contractValue - alreadyRecognized);
        const canStillRecognize = b.status !== 'Cancelled' && (
          !['Completed', 'Closed'].includes(b.completionStatus) || remainingToRecognize > 0.01
        );
        return (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-lg border border-slate-200">
            <div>
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-emerald-600" />
                Penyelesaian Layanan Tour &amp; Pengakuan Pendapatan (PSAK 72)
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Status Layanan: <strong>{b.completionStatus}</strong> • Pendapatan Diakui: <strong className="font-mono text-emerald-700">{formatRupiah(alreadyRecognized)}</strong> dari <strong className="font-mono">{formatRupiah(contractValue)}</strong>
              </div>
            </div>
            {b.completionInfo?.revenueJournalNumber && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[11px] font-bold">
                Jurnal: {b.completionInfo.revenueJournalNumber}
              </span>
            )}
          </div>

          {b.completionStatus === 'Closed' && remainingToRecognize > 0.01 && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-medium">
              ⚠️ Status layanan sempat tertutup (<strong>Closed</strong>) sebelum pendapatan diakui (sisa belum diakui: <strong className="font-mono">{formatRupiah(remainingToRecognize)}</strong>). Anda tetap dapat mengisi tanggal selesai tour di bawah ini untuk memposting Jurnal Pengakuan Pendapatan (PSAK 72).
            </div>
          )}

          {canStillRecognize && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-white p-3 rounded-lg border border-slate-200 items-end">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tanggal Selesai</label>
                <input
                  type="date"
                  value={compForm.completionDate}
                  onChange={(e) => setCompForm({ ...compForm, completionDate: e.target.value })}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Persentase Diakui (%)</label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={compForm.recognitionPercent}
                  onChange={(e) => setCompForm({ ...compForm, recognitionPercent: Number(e.target.value) || 100 })}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg font-mono font-bold text-center"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Catatan Verifikasi</label>
                <input
                  type="text"
                  value={compForm.verificationNote}
                  onChange={(e) => setCompForm({ ...compForm, verificationNote: e.target.value })}
                  className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    () =>
                      verifyCompletionAndRecognizeRevenue({
                        tour,
                        booking: b,
                        invoice: linkedInvoice,
                        ...compForm,
                        currentUser,
                        coaList
                      }),
                    'Penyelesaian tour diverifikasi & Jurnal Pengakuan Pendapatan otomatis diposting!'
                  )
                }
                className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center justify-center gap-1 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Verifikasi &amp; Akui Pendapatan
              </button>
            </div>
          )}
        </div>
        );
      })()}

      {/* Proforma / Sales Invoice Print & Preview Modal */}
      <ProformaInvoiceModal
        isOpen={docModal.open}
        onClose={() => setDocModal({ open: false, mode: 'proforma' })}
        proforma={b.proforma}
        proformaHistory={b.proformaHistory}
        mode={docModal.mode}
        invoice={linkedInvoice}
        onUpdateStatus={(newStatus) =>
          runAction(
            () => updateProformaStatus(b, newStatus, '', currentUser),
            `Status Proforma ${b.proforma?.proformaNumber} diubah menjadi ${newStatus}.`
          )
        }
      />
    </div>
  );
}
