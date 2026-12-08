import React, { useState, useEffect, useMemo } from 'react';
import { X, Receipt, AlertTriangle, Ban, CheckCircle2, Lock, ArrowRight } from 'lucide-react';
import { voidTwoStepPayment } from '../lib/databaseService';
import {
  validatePeriodNotLocked,
  calculateInvoiceStatusFromAllocations
} from '../lib/paymentService';

const formatRp = (val) => `Rp ${Math.round(Number(val) || 0).toLocaleString('id-ID')}`;

export default function PaymentDetailModal({
  isOpen,
  onClose,
  payment = null,
  paymentAllocations = [],
  payments = [],
  salesInvoices = [],
  purchaseRequests = [],
  accountingPeriods = [],
  currentUser = null,
  initialShowVoidConfirm = false,
  onSuccess,
  showToast
}) {
  const [showVoidConfirm, setShowVoidConfirm] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setShowVoidConfirm(Boolean(initialShowVoidConfirm));
    setVoidReason('');
    setErrorMsg('');
  }, [isOpen, payment?.id, initialShowVoidConfirm]);

  const isSales = payment?.paymentType === 'penerimaan';
  const isVoid = payment?.status === 'Void';

  const periodCheck = useMemo(
    () => (payment ? validatePeriodNotLocked(payment.paymentDate, accountingPeriods) : { ok: true }),
    [payment?.paymentDate, accountingPeriods]
  );

  // Alokasi terkait pembayaran ini beserta proyeksi dampak jika dibatalkan
  const affectedItems = useMemo(() => {
    if (!payment) return [];
    const myAllocs = (paymentAllocations || []).filter((a) => a.paymentId === payment.id);
    const simulatedPayments = (payments || []).map((p) =>
      p.id === payment.id ? { ...p, status: 'Void' } : p
    );

    return myAllocs.map((alloc) => {
      const inv =
        alloc.invoiceType === 'sales'
          ? (salesInvoices || []).find((s) => s.id === alloc.invoiceId)
          : (purchaseRequests || []).find((p) => p.id === alloc.invoiceId);

      const currentStatus = inv?.status || '-';
      const totalAmount = Number(inv?.totalAmount ?? inv?.totalPayable ?? inv?.grandTotal) || 0;
      const simulated = inv
        ? calculateInvoiceStatusFromAllocations({
            invoiceType: alloc.invoiceType,
            invoice: inv,
            payments: simulatedPayments,
            allocations: paymentAllocations
          })
        : { status: '-', paidAmount: 0, remainingAmount: 0 };

      return {
        ...alloc,
        totalAmount,
        currentStatus,
        projectedStatus: simulated.status,
        projectedRemaining: simulated.remainingAmount
      };
    });
  }, [payment, paymentAllocations, payments, salesInvoices, purchaseRequests]);

  const handleConfirmVoid = async () => {
    setErrorMsg('');
    if (!periodCheck.ok) {
      setErrorMsg(periodCheck.message);
      return;
    }
    if (!voidReason.trim()) {
      setErrorMsg('Alasan pembatalan wajib diisi.');
      return;
    }

    setIsVoiding(true);
    try {
      const res = await voidTwoStepPayment(payment, voidReason.trim(), currentUser);
      if (showToast) {
        showToast(
          `Pembayaran ${payment.paymentNumber} dibatalkan (Void). Jurnal pembalik ${res.reversalEntry.journalNumber} dibuat & status invoice diperbarui.`,
          'success'
        );
      }
      if (onSuccess) onSuccess(res);
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membatalkan pembayaran.');
    } finally {
      setIsVoiding(false);
    }
  };

  if (!isOpen || !payment) return null;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl ${isVoid ? 'bg-rose-100 text-rose-700' : 'bg-indigo-100 text-indigo-700'}`}>
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-800">{payment.paymentNumber}</h3>
                <span
                  className={`px-2 py-0.5 text-[11px] font-bold rounded-full ${
                    isVoid
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {isVoid ? 'Void / Dibatalkan' : 'Posted'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {isSales ? 'Penerimaan Bayaran (Penjualan)' : 'Pengiriman Bayaran (Pembelian)'}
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
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Ringkasan Pembayaran */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">Tanggal</span>
              <span className="font-semibold text-slate-800">{payment.paymentDate}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Metode</span>
              <span className="font-semibold text-slate-800 capitalize">
                {payment.paymentMethod === 'kas' ? 'Kas / Tunai' : 'Transfer Bank'}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Total Pembayaran</span>
              <span className="font-bold text-slate-900">{formatRp(payment.totalAmount)}</span>
            </div>
            <div className="col-span-2 sm:col-span-2">
              <span className="text-xs text-slate-500 block">Akun Kas / Bank</span>
              <span className="font-semibold text-slate-800">
                {payment.cashAccountCode} {payment.cashAccountName ? `- ${payment.cashAccountName}` : ''}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">{isSales ? 'Pelanggan' : 'Vendor'}</span>
              <span className="font-semibold text-slate-800">{payment.partnerName || '-'}</span>
            </div>
            {payment.notes && (
              <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-200">
                <span className="text-xs text-slate-500 block">Catatan</span>
                <span className="text-slate-700">{payment.notes}</span>
              </div>
            )}
          </div>

          {isVoid && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 space-y-1">
              <div className="font-bold">Pembayaran ini telah dibatalkan (Void)</div>
              <div>Alasan: {payment.voidReason || '-'}</div>
              <div className="text-xs text-rose-600">
                Dibatalkan oleh {payment.voidedBy || '-'} pada {payment.voidedAt ? String(payment.voidedAt).slice(0, 19).replace('T', ' ') : '-'}
              </div>
            </div>
          )}

          {/* Daftar Invoice Terdampak */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-700">
              Alokasi Invoice
            </div>
            <table className="w-full text-sm">
              <thead className="bg-slate-50/50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2">No. Invoice</th>
                  <th className="text-left px-3 py-2">Status Saat Ini</th>
                  <th className="text-right px-4 py-2">Jumlah Dialokasikan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {affectedItems.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{item.invoiceNumber}</td>
                    <td className="px-3 py-2.5 text-slate-600">{item.currentStatus}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-slate-900">
                      {formatRp(item.amount)}
                    </td>
                  </tr>
                ))}
                {affectedItems.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-4 py-4 text-center text-xs text-slate-400">
                      Tidak ada rincian alokasi.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Panel Konfirmasi Void & Dampak */}
          {!isVoid && showVoidConfirm && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3">
              <div className="flex items-start gap-2.5 text-amber-900">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <h4 className="text-sm font-bold">Konfirmasi Pembatalan Pembayaran (Void)</h4>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Pembatalan akan membuat <strong>Jurnal Pembalik</strong> otomatis (soft delete / void) dalam satu transaksi.
                  </p>
                </div>
              </div>

              {!periodCheck.ok && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-rose-100 text-rose-800 text-xs font-medium">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>{periodCheck.message}</span>
                </div>
              )}

              <div className="bg-white rounded-lg border border-amber-200 p-3 text-xs space-y-2">
                <div className="font-bold text-slate-700">Dampak Pembatalan:</div>
                <div className="flex items-center justify-between text-slate-700">
                  <span>Saldo Akun Kas/Bank ({payment.cashAccountCode}):</span>
                  <span className={`font-bold ${isSales ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {isSales ? `Berkurang ${formatRp(payment.totalAmount)}` : `Bertambah kembali ${formatRp(payment.totalAmount)}`}
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-100 space-y-1">
                  <div className="font-semibold text-slate-600">Perubahan Status Invoice:</div>
                  {affectedItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between text-slate-700">
                      <span className="font-medium">{item.invoiceNumber}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100">{item.currentStatus}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400" />
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                          {item.projectedStatus}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-amber-900 mb-1">
                  Alasan Pembatalan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Contoh: Salah nominal transfer / batal transaksi..."
                  className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowVoidConfirm(false)}
                  disabled={isVoiding}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmVoid}
                  disabled={isVoiding || !periodCheck.ok}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
                >
                  <Ban className="w-3.5 h-3.5" />
                  {isVoiding ? 'Memproses Void...' : 'Ya, Batalkan Pembayaran'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            {!isVoid && !showVoidConfirm && (
              <button
                type="button"
                onClick={() => setShowVoidConfirm(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 transition-colors"
              >
                <Ban className="w-4 h-4" />
                Hapus / Batalkan Pembayaran
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-100"
          >
            <CheckCircle2 className="w-4 h-4 text-slate-500" />
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
