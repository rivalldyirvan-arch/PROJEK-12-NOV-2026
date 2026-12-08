import React from 'react';
import { X, Printer, CheckCircle2, XCircle, Send, FileText, History } from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';

export default function ProformaInvoiceModal({
  isOpen,
  onClose,
  proforma,
  proformaHistory = [],
  mode = 'proforma', // 'proforma' | 'invoice'
  invoice = null,
  onUpdateStatus
}) {
  if (!isOpen || (!proforma && !invoice)) return null;

  const isInvoice = mode === 'invoice' && invoice;
  const docTitle = isInvoice ? 'SALES INVOICE' : 'PROFORMA INVOICE';
  const docNumber = isInvoice ? invoice.invoiceNumber : proforma.proformaNumber;
  const docDate = isInvoice ? invoice.invoiceDate : proforma.issueDate;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200">
        {/* Sticky Toolbar (hidden on print) */}
        <div className="sticky top-0 z-10 bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-xs font-extrabold tracking-wide uppercase">{docTitle}</div>
              <div className="text-[11px] text-slate-300 font-mono">{docNumber}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak / Simpan PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="p-6 space-y-5 text-xs text-slate-700">
          {/* Header Banner */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-800 pb-4">
            <div>
              <div className="text-lg font-black text-slate-900 tracking-tight">FINANCE & TAX CORE — TRAVEL ERP</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Divisi Tour & Perjalanan • Dokumen Penagihan Resmi</div>
            </div>
            <div className="sm:text-right">
              <div className={`inline-block px-3 py-1 rounded-lg font-black text-sm tracking-wider border-2 ${
                isInvoice
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-600'
                  : 'bg-amber-50 text-amber-800 border-amber-500'
              }`}>
                {docTitle}
              </div>
              <div className="font-mono font-bold text-slate-800 mt-1.5">{docNumber}</div>
              <div className="text-[11px] text-slate-500">Tanggal: {formatDateIndo(docDate)}</div>
              {!isInvoice && (
                <div className="text-[10px] font-bold text-amber-700 mt-0.5">
                  Revisi #{proforma.revisionNo || 1} • Status: {proforma.status}
                </div>
              )}
              {isInvoice && (
                <div className="text-[10px] font-bold text-emerald-700 mt-0.5">
                  Jatuh Tempo: {formatDateIndo(invoice.dueDate)} • Status: {invoice.status}
                </div>
              )}
            </div>
          </div>

          {/* Customer & Tour Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="space-y-1">
              <div className="text-[10px] font-bold uppercase text-slate-400">Ditujukan Kepada (Customer)</div>
              <div className="text-sm font-extrabold text-slate-900">
                {isInvoice ? invoice.customerName : proforma.customerName}
              </div>
              {!isInvoice && (
                <div className="text-[11px] text-slate-600">{proforma.customerAddress || '-'}</div>
              )}
              <div className="text-[11px] text-slate-500 font-mono">
                Ref Booking: {isInvoice ? (invoice.bookingNumber || invoice.bookingId || '-') : proforma.bookingNumber}
              </div>
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="text-[10px] font-bold uppercase text-slate-400">Detail Paket Tour</div>
              <div className="text-sm font-extrabold text-indigo-900">
                {isInvoice ? invoice.title : `${proforma.tourCode} — ${proforma.tourName}`}
              </div>
              {!isInvoice && (
                <>
                  <div className="text-[11px] text-slate-600">
                    Keberangkatan: <strong>{proforma.departureDate ? formatDateIndo(proforma.departureDate) : '-'}</strong> s/d{' '}
                    <strong>{proforma.returnDate ? formatDateIndo(proforma.returnDate) : '-'}</strong>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Jumlah Peserta: <strong>{proforma.seats} Pax</strong>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Pricing Breakdown Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-800 text-white text-[11px]">
                  <th className="py-2.5 px-3">Deskripsi Layanan</th>
                  <th className="py-2.5 px-3 text-center">Qty (Pax)</th>
                  <th className="py-2.5 px-3 text-right">Harga / Pax</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3 px-3 font-semibold text-slate-800">
                    {isInvoice ? invoice.title : `Paket Tour ${proforma.tourName} (${proforma.tourCode})`}
                  </td>
                  <td className="py-3 px-3 text-center font-mono font-bold">
                    {isInvoice ? (invoice.items?.[0]?.qty || 1) : proforma.seats}
                  </td>
                  <td className="py-3 px-3 text-right font-mono">
                    {formatRupiah(isInvoice ? (invoice.items?.[0]?.unitPrice || invoice.dpp) : proforma.basePricePerPax)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold">
                    {formatRupiah(isInvoice ? invoice.subtotal : proforma.initialTotal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Totals Summary */}
          <div className="flex justify-end">
            <div className="w-full sm:w-80 space-y-1.5 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Harga Awal</span>
                <span className="font-mono font-semibold">{formatRupiah(isInvoice ? invoice.subtotal : proforma.initialTotal)}</span>
              </div>
              {Number(isInvoice ? invoice.discount : proforma.discountAmount) > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>Diskon Disetujui</span>
                  <span className="font-mono font-semibold">- {formatRupiah(isInvoice ? invoice.discount : proforma.discountAmount)}</span>
                </div>
              )}
              {!isInvoice && Number(proforma.additionalFee) > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span>Biaya Tambahan</span>
                  <span className="font-mono font-semibold">+ {formatRupiah(proforma.additionalFee)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-1.5">
                <span className="text-slate-600 font-semibold">Subtotal / DPP</span>
                <span className="font-mono font-bold">{formatRupiah(isInvoice ? invoice.dpp : proforma.dpp)}</span>
              </div>
              {Number(isInvoice ? invoice.ppnAmount : proforma.taxAmount) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">PPN ({isInvoice ? invoice.ppnRate : proforma.taxRate}%)</span>
                  <span className="font-mono font-semibold">{formatRupiah(isInvoice ? invoice.ppnAmount : proforma.taxAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t-2 border-slate-800 pt-2 text-sm font-black text-slate-900">
                <span>TOTAL TAGIHAN</span>
                <span className="font-mono text-emerald-700">{formatRupiah(isInvoice ? invoice.totalAmount : proforma.grandTotal)}</span>
              </div>
              {isInvoice && (
                <>
                  <div className="flex justify-between text-emerald-700 text-[11px]">
                    <span>Terbayar / Alokasi DP</span>
                    <span className="font-mono font-bold">{formatRupiah(invoice.paidAmount)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700 text-xs font-extrabold">
                    <span>Sisa Piutang</span>
                    <span className="font-mono">{formatRupiah(invoice.remainingAmount)}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Payment Terms & Bank Info */}
          {!isInvoice && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-indigo-50/60 p-3.5 rounded-xl border border-indigo-200 text-[11px]">
              <div>
                <div className="font-bold text-indigo-900 mb-0.5">Termin Pembayaran</div>
                <div className="text-slate-700">
                  {proforma.paymentTermType === 'DP_REQUIRED'
                    ? `Syarat DP ${proforma.dpPercent}% (${formatRupiah(proforma.dpAmount)}) sebelum penerbitan Sales Invoice`
                    : 'Sales Invoice dapat diterbitkan setelah persetujuan klien (tanpa syarat DP)'}
                </div>
              </div>
              <div>
                <div className="font-bold text-indigo-900 mb-0.5">Rekening Perusahaan</div>
                <div className="text-slate-700 font-mono">{proforma.bankInfo}</div>
              </div>
            </div>
          )}

          {/* Notes */}
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900">
            <strong>Catatan:</strong>{' '}
            {isInvoice
              ? 'Pembayaran sebelum layanan tour selesai dicatat sebagai Kewajiban Kontrak / Pendapatan Diterima di Muka dan diakui sebagai pendapatan saat tour selesai diverifikasi.'
              : proforma.notes}
          </div>

          {/* Client Approval Action Bar (Proforma only, hidden on print) */}
          {!isInvoice && onUpdateStatus && proforma.status !== 'Cancelled' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 print:hidden">
              <div className="text-[11px] text-slate-500 font-semibold">
                Update Status Persetujuan Klien:
              </div>
              <div className="flex flex-wrap gap-2">
                {proforma.status !== 'Sent' && proforma.status !== 'Approved by Client' && (
                  <button
                    type="button"
                    onClick={() => onUpdateStatus('Sent')}
                    className="px-3 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Tandai Terkirim (Sent)
                  </button>
                )}
                {proforma.status !== 'Approved by Client' && (
                  <button
                    type="button"
                    onClick={() => onUpdateStatus('Approved by Client')}
                    className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Disetujui Klien (Approved)
                  </button>
                )}
                {proforma.status !== 'Rejected by Client' && proforma.status !== 'Approved by Client' && (
                  <button
                    type="button"
                    onClick={() => onUpdateStatus('Rejected by Client')}
                    className="px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg flex items-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Ditolak Klien
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Revision History (hidden on print) */}
          {!isInvoice && proformaHistory.length > 0 && (
            <div className="pt-3 border-t border-slate-200 print:hidden">
              <div className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5 mb-2">
                <History className="w-3.5 h-3.5" />
                Histori Penerbitan & Revisi Proforma ({proformaHistory.length})
              </div>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {proformaHistory.map((h, idx) => (
                  <div key={idx} className="flex items-center justify-between text-[11px] bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                    <div>
                      <span className="font-mono font-bold text-slate-800">{h.proformaNumber}</span>
                      <span className="mx-1.5 text-slate-400">•</span>
                      <span className="font-semibold text-indigo-700">{h.status}</span>
                      <span className="mx-1.5 text-slate-400">•</span>
                      <span className="text-slate-600">{h.note}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">{h.actor}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
