import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Building2, Trash2, CreditCard, Calendar, Hash, Banknote, CheckCircle } from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import { loadInvoiceTemplateSettings } from '../lib/invoiceTemplateService';

export default function PurchasePrintPreviewModal({
  pr,
  vendor,
  onClose,
  onDelete,
  twoStepPayments = [],
  resolvedPayments = [],
  onCreatePayment = null,
  onSelectPayment = null
}) {
  const printRef = useRef(null);
  const docSettings = loadInvoiceTemplateSettings();
  const company = docSettings?.company || {};

  if (!pr) return null;

  const handlePrint = () => {
    const contentEl = printRef.current;
    if (!contentEl) {
      window.print();
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow.document;
    const prevTitle = document.title;
    document.title = pr.requestNumber || 'Pengajuan-Pembelian';

    const styleTags = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map((el) => el.outerHTML)
      .join('\n');

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${pr.requestNumber}</title>
  ${styleTags}
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { background: #ffffff !important; margin: 0; padding: 0; }
    .no-print { display: none !important; }
  </style>
</head>
<body>${contentEl.outerHTML}</body>
</html>`);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => {
        document.title = prevTitle;
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    }, 300);
  };

  // Gabungkan semua pembayaran aktif (SOP 2 Langkah + riwayat pembayaran)
  const allPaymentRows = resolvedPayments.length > 0
    ? resolvedPayments
    : [
        ...twoStepPayments.map((p) => ({
          id: p.id,
          paymentNumber: p.paymentNumber,
          paymentDate: p.paymentDate,
          methodLabel: p.paymentMethod === 'kas' ? 'Kas / Tunai' : 'Transfer Bank',
          accountLabel: p.cashAccountCode
            ? `${p.cashAccountCode}${p.cashAccountName ? ` - ${p.cashAccountName}` : ''}`
            : (p.cashAccountName || '-'),
          allocatedAmount: Number(p.allocatedAmount ?? p.totalAmount ?? 0),
          status: p.status || 'Posted',
          journalEntryNumber: p.journalEntryNumber || '',
          isTwoStep: true,
          rawPayment: p
        })),
        ...(Array.isArray(pr.paymentHistory)
          ? pr.paymentHistory
              .filter((h) => Number(h.allocatedAmount) > 0 && !twoStepPayments.some((tp) => tp.paymentNumber === (h.paymentNumber || h.referenceNo)))
              .map((h, i) => ({
                id: h.id || `hist-${i}`,
                paymentNumber: h.paymentNumber || h.referenceNo || '-',
                paymentDate: h.paymentDate || '',
                methodLabel: h.paymentMethod === 'Kas' || h.paymentMethod === 'kas' ? 'Kas / Tunai' : 'Transfer Bank',
                accountLabel: h.accountCode
                  ? `${h.accountCode}${h.accountName ? ` - ${h.accountName}` : ''}`
                  : (h.accountName || '-'),
                allocatedAmount: Number(h.allocatedAmount || 0),
                status: h.status || 'Posted',
                journalEntryNumber: h.journalEntryNumber || '',
                isTwoStep: false,
                rawPayment: null
              }))
          : [])
      ];

  const activePrintedPayments = allPaymentRows.filter((p) => p.status !== 'Void' && Number(p.allocatedAmount) > 0);

  const isLunas = pr.status === 'Lunas';
  const isSebagian = pr.status === 'Sebagian Dibayar' || pr.status === 'Dibayar Sebagian';
  const isApproved = pr.status === 'Disetujui' || pr.status === 'Disetujui - Belum Dibayar';
  const totalAmount = Number(pr.totalPayable || pr.grandTotal || pr.totalAmount || 0);
  const paidAmount = Number(pr.paidAmount || 0);
  const remainingAmount = pr.remainingPayable !== undefined
    ? Number(pr.remainingPayable)
    : Math.max(0, totalAmount - paidAmount);
  const hasPembayaran = activePrintedPayments.length > 0 || isLunas || isSebagian;

  const handleDelete = () => {
    if (onDelete) onDelete(pr);
  };

  const modalNode = (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/65 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-slate-100 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[93vh] flex flex-col border border-slate-200 overflow-hidden">
        {/* Top Control Bar (Hidden when printing) */}
        <div className="no-print bg-slate-900 px-6 py-3.5 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">Pratinjau Dokumen Cetak</span>
            <span className="text-slate-400">•</span>
            <span className="text-xs font-mono">{pr.requestNumber}</span>
            {isLunas && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-500 text-white">LUNAS</span>
            )}
            {isSebagian && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">SEBAGIAN DIBAYAR</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak / Simpan PDF
            </button>
            {isLunas && onDelete && (
              <button
                onClick={handleDelete}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition"
                title="Hapus pengajuan ini (akan membalik jurnal COA)"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        {/* Printable Purchase Requisition / Order Voucher */}
        <div ref={printRef} className="p-8 space-y-6 text-slate-800 bg-white rounded-xl border border-slate-200 shadow-md mx-auto max-w-[794px]" id="printable-po">
          {/* Company & Document Header */}
          <div className="flex items-start justify-between border-b-2 border-slate-900 pb-5">
            <div>
              <div className="flex items-center gap-2">
                {company.logoDataUrl ? (
                  <img src={company.logoDataUrl} alt="Logo" className="h-10 w-auto object-contain" />
                ) : (
                  <Building2 className="w-6 h-6 text-emerald-600" />
                )}
                <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
                  {company.name || 'PT SOLUSI FINANSIAL DIGITAL'}
                </h1>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {company.address || 'Gedung Cyber One Lt. 14, Jl. HR Rasuna Said, Jakarta Selatan'}<br />
                {company.npwp ? `NPWP: ${company.npwp}` : 'NPWP: 01.222.333.4-055.000'}
                {company.phone ? ` • Telp: ${company.phone}` : ''}
              </p>
            </div>
            <div className="text-right">
              <span className="text-sm font-black uppercase tracking-widest text-emerald-700 bg-emerald-50 px-3 py-1 rounded-md border border-emerald-200 inline-block mb-1">
                PENGAJUAN PEMBELIAN
              </span>
              <div className="text-xs font-mono font-bold text-slate-800">{pr.requestNumber}</div>
              <div className="text-xs text-slate-500">Tanggal: {formatDateIndo(pr.requestDate)}</div>
              <div className="text-xs text-slate-500">Jatuh Tempo: {formatDateIndo(pr.dueDate) || '-'}</div>
            </div>
          </div>

          {/* Info Details Grid */}
          <div className="grid grid-cols-2 gap-6 text-xs">
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
              <span className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">Informasi Pemohon</span>
              <div className="font-bold text-slate-800 text-sm">{pr.requesterName}</div>
              <div className="text-slate-600">Departemen: <strong>{pr.department}</strong></div>
              <div className="text-slate-600">Keperluan: <strong>{pr.title}</strong></div>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
              <span className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">Vendor / Rekanan Dituju</span>
              <div className="font-bold text-slate-800 text-sm">{pr.vendorName}</div>
              <div className="text-slate-600">NPWP: {vendor?.npwp || 'Tidak Ada (Non-NPWP)'}</div>
              <div className="text-slate-600">Bank: {vendor?.bankName || '-'} ({vendor?.bankAccount || '-'} a/n {vendor?.bankAccountHolder || '-'})</div>
            </div>
          </div>

          {/* Description */}
          {pr.description && (
            <div className="text-xs bg-slate-50/50 p-3 rounded-lg border border-slate-100">
              <span className="font-semibold text-slate-600">Keterangan / Rincian Kebutuhan:</span>
              <p className="text-slate-700 mt-0.5">{pr.description}</p>
            </div>
          )}

          {/* Items Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <th className="py-2.5 px-3 w-8 text-center">No</th>
                  <th className="py-2.5 px-3">Deskripsi Barang / Jasa</th>
                  <th className="py-2.5 px-3 text-center">Qty</th>
                  <th className="py-2.5 px-3 text-center">Satuan</th>
                  <th className="py-2.5 px-3 text-right">Harga Satuan</th>
                  <th className="py-2.5 px-3 text-center">PPN</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pr.items && pr.items.length > 0 ? (
                  pr.items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td className="py-2.5 px-3 text-center text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800">{it.description}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-slate-800">{it.qty}</td>
                      <td className="py-2.5 px-3 text-center text-slate-600">{it.unit}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(it.unitPrice)}</td>
                      <td className="py-2.5 px-3 text-center text-emerald-700 font-semibold">
                        {it.taxRate !== undefined && it.taxRate !== null && Number(it.taxRate) > 0 
                          ? `${it.taxRate}%` 
                          : (pr.ppnRate && Number(pr.ppnRate) > 0 ? `${pr.ppnRate}%` : '0%')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">{formatRupiah(it.subtotal)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="py-2.5 px-3 text-center text-slate-500">Tidak ada item rincian.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Tax & Financial Summary */}
          <div className="flex justify-end text-xs">
            <div className="w-72 space-y-2 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal Barang/Jasa:</span>
                <span className="font-mono font-semibold">{formatRupiah(pr.subtotal)}</span>
              </div>
              {pr.discount > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>Diskon:</span>
                  <span className="font-mono font-semibold">- {formatRupiah(pr.discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-700 font-bold border-t border-slate-200 pt-1.5">
                <span>DPP (Dasar Pengenaan Pajak):</span>
                <span className="font-mono">{formatRupiah(pr.dpp)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>PPN ({pr.ppnRate || 0}%):</span>
                <span className="font-mono font-semibold">+ {formatRupiah(pr.ppnAmount)}</span>
              </div>
              {pr.pphType !== 'Non-PPh' && (
                <div className="flex justify-between text-purple-700 font-medium">
                  <span>Potongan {pr.pphType} ({pr.pphRate}%):</span>
                  <span className="font-mono font-bold">- {formatRupiah(pr.pphAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-900 font-extrabold text-sm border-t-2 border-slate-800 pt-2">
                <span>Total Net Dibayar (Payable):</span>
                <span className="font-mono text-emerald-700">{formatRupiah(pr.totalPayable)}</span>
              </div>
            </div>
          </div>

          {/* ================================================================ */}
          {/* SECTION: INFORMASI PEMBAYARAN / PELUNASAN                        */}
          {/* ================================================================ */}
          {hasPembayaran && (
            <div className="mt-4">
              {/* Status Badge Lunas / Sebagian */}
              {isLunas && (
                <div className="mb-3 flex items-center gap-2 px-4 py-2.5 bg-teal-50 rounded-xl border border-teal-200">
                  <CheckCircle className="w-4 h-4 text-teal-600 flex-shrink-0" />
                  <div>
                    <span className="text-xs font-extrabold text-teal-800 uppercase tracking-wide">LUNAS</span>
                    <span className="text-[11px] text-teal-700 ml-2">— Pengajuan ini telah selesai dibayarkan</span>
                  </div>
                </div>
              )}
              {isSebagian && (
                <div className="mb-3 flex items-center gap-2 px-4 py-2.5 bg-amber-50 rounded-xl border border-amber-200">
                  <Banknote className="w-4 h-4 text-amber-600 flex-shrink-0" />
                  <div>
                    <span className="text-xs font-extrabold text-amber-800 uppercase tracking-wide">SEBAGIAN DIBAYAR</span>
                    <span className="text-[11px] text-amber-700 ml-2">
                      — Sisa: <strong>{formatRupiah(pr.remainingPayable || 0)}</strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Tabel Riwayat Pembayaran (SOP 2 Langkah & Pelunasan) */}
              {activePrintedPayments.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-teal-800 px-4 py-2 text-white text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                    <CreditCard className="w-3 h-3" />
                    Riwayat Pembayaran / Pengiriman Bayaran ({activePrintedPayments.length})
                  </div>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <th className="py-2 px-3 w-6 text-center">#</th>
                        <th className="py-2 px-3">
                          <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />Tgl Bayar</span>
                        </th>
                        <th className="py-2 px-3">
                          <span className="flex items-center gap-1"><Hash className="w-3 h-3" />No. Transaksi</span>
                        </th>
                        <th className="py-2 px-3">
                          <span className="flex items-center gap-1"><CreditCard className="w-3 h-3" />Metode</span>
                        </th>
                        <th className="py-2 px-3">Akun Bank / Kas</th>
                        <th className="py-2 px-3 text-right">
                          <span className="flex items-center justify-end gap-1"><Banknote className="w-3 h-3" />Nominal</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activePrintedPayments.map((pay, idx) => (
                        <tr key={pay.id || idx} className="hover:bg-teal-50/40 transition">
                          <td className="py-2.5 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap">{formatDateIndo(pay.paymentDate)}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-teal-800 font-bold">{pay.paymentNumber}</td>
                          <td className="py-2.5 px-3 text-slate-600">{pay.methodLabel}</td>
                          <td className="py-2.5 px-3 text-slate-700 font-medium text-[11px]">{pay.accountLabel}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-teal-800">
                            {formatRupiah(Number(pay.allocatedAmount || 0))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-teal-800 text-white font-bold text-[11px]">
                        <td colSpan={5} className="py-2 px-3 uppercase tracking-wider text-[10px]">Total Dibayarkan</td>
                        <td className="py-2 px-3 text-right font-mono text-teal-200">
                          {formatRupiah(activePrintedPayments.reduce((s, p) => s + Number(p.allocatedAmount || 0), 0))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Signature Boxes */}
          <div className="grid grid-cols-3 gap-6 text-center text-xs pt-4 border-t border-slate-200">
            <div>
              <span className="text-slate-500">Diajukan Oleh,</span>
              <div className="h-16 flex items-center justify-center font-bold text-slate-800">
                {pr.requesterName}
              </div>
              <div className="border-t border-slate-300 pt-1 font-semibold text-slate-700">Staff / Pemohon</div>
            </div>

            <div>
              <span className="text-slate-500">Diperiksa Keuangan,</span>
              <div className="h-16 flex items-center justify-center font-bold text-slate-800">
                Siti Rahmawati
              </div>
              <div className="border-t border-slate-300 pt-1 font-semibold text-slate-700">Finance &amp; Tax Spv</div>
            </div>

            <div>
              <span className="text-slate-500">Disetujui Oleh,</span>
              <div className="h-16 flex items-center justify-center font-bold text-emerald-800">
                {pr.approvedBy || (isApproved || isSebagian || isLunas ? 'Irfan Hakim' : '(Menunggu Approval)')}
              </div>
              <div className="border-t border-slate-300 pt-1 font-semibold text-slate-700">Direktur / Manajemen</div>
            </div>
          </div>
          </div>

          {/* Interactive Two-Step Payment Section (no-print, di luar lembar A4 — identik dengan SOP 2 Langkah Penjualan) */}
          <div className="no-print mx-auto max-w-[794px] bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Informasi Pembayaran (Pengiriman Bayaran — SOP 2 Langkah)
                </h4>
                <div className="flex flex-wrap items-center gap-4 mt-1 text-xs text-slate-600">
                  <span>Total: <strong className="text-slate-900">{formatRupiah(totalAmount)}</strong></span>
                  <span>Sudah Dibayar: <strong className="text-emerald-700">{formatRupiah(paidAmount)}</strong></span>
                  <span>Sisa Tagihan: <strong className="text-amber-700">{formatRupiah(remainingAmount)}</strong></span>
                </div>
              </div>
              {remainingAmount > 0 && (isApproved || isSebagian) && onCreatePayment && (
                <button
                  type="button"
                  onClick={() => onCreatePayment(pr)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs"
                >
                  <CreditCard className="w-3.5 h-3.5" /> Buat Pembayaran
                </button>
              )}
            </div>

            {allPaymentRows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50/70 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">No. Transaksi</th>
                      <th className="py-2.5 px-3 font-semibold">Tanggal Bayar</th>
                      <th className="py-2.5 px-3 font-semibold">Metode</th>
                      <th className="py-2.5 px-3 font-semibold">Akun Kas / Bank</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 text-right font-semibold">Nominal</th>
                      <th className="py-2.5 px-4 text-right font-semibold">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allPaymentRows.map((p) => {
                      const isVoid = p.status === 'Void';
                      return (
                        <tr key={p.id} className={isVoid ? 'bg-slate-50/60 text-slate-400' : 'hover:bg-slate-50'}>
                          <td className="py-2.5 px-4">
                            {p.isTwoStep && p.rawPayment && onSelectPayment ? (
                              <button
                                type="button"
                                onClick={() => onSelectPayment(p.rawPayment, false)}
                                className="font-mono font-bold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                              >
                                {p.paymentNumber}
                              </button>
                            ) : (
                              <span className="font-mono font-bold text-slate-800">{p.paymentNumber}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">{formatDateIndo(p.paymentDate)}</td>
                          <td className="py-2.5 px-3">{p.methodLabel}</td>
                          <td className="py-2.5 px-3 font-medium">{p.accountLabel}</td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isVoid ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                              {isVoid ? 'Void' : 'Posted'}
                            </span>
                          </td>
                          <td className={`py-2.5 px-3 text-right font-mono font-bold ${isVoid ? 'line-through text-slate-400' : 'text-emerald-700'}`}>
                            {formatRupiah(p.allocatedAmount)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {!isVoid && p.isTwoStep && p.rawPayment && onSelectPayment && (
                              <button
                                type="button"
                                onClick={() => onSelectPayment(p.rawPayment, true)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md cursor-pointer"
                              >
                                Batalkan Pembayaran
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-4 py-3.5 text-xs text-slate-500">
                Belum ada transaksi pengiriman pembayaran dua-langkah yang tercatat untuk pengajuan ini.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}

