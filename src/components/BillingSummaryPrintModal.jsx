import React, { useRef, useState } from 'react';
import { X, Printer, Banknote, Landmark, FileSpreadsheet, Ban } from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import { loadInvoiceTemplateSettings } from '../lib/invoiceTemplateService';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function BillingSummaryPrintModal({
  isOpen,
  onClose,
  summary,
  customer = null,
  onPayAll,
  onCancelSummary
}) {
  const printRef = useRef(null);
  const settings = loadInvoiceTemplateSettings();
  const [selectedBankId, setSelectedBankId] = useState(summary?.bankAccountId || settings.defaultBankId || settings.bankAccounts?.[0]?.id || '');

  if (!isOpen || !summary) return null;

  const company = settings.company || {};
  const primaryColor = settings.primaryColor || '#0f766e';
  const bank = settings.bankAccounts?.find(b => b.id === selectedBankId) || settings.bankAccounts?.[0] || null;
  const rows = summary.linkedInvoices || [];

  const handlePrint = () => {
    const contentEl = printRef.current;
    if (!contentEl) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow.document;
    const prevTitle = document.title;
    document.title = summary.summaryNumber || 'Billing-Summary';

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(summary.summaryNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 12mm 16mm 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11px; line-height: 1.45; background: #fff; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 7px 9px; border-bottom: 1px solid #e2e8f0; }
    th { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; background: #0f172a; color: #fff; }
    .text-right { text-align: right; }
    .text-center { text-align: center; }
    .font-mono { font-family: ui-monospace, SFMono-Regular, monospace; }
  </style>
</head>
<body>${contentEl.innerHTML}</body>
</html>`);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => {
        document.title = prevTitle;
        document.body.removeChild(iframe);
      }, 1000);
    }, 250);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        {/* Sticky Toolbar */}
        <div className="bg-slate-900 text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wide">BILLING SUMMARY (REKAP TAGIHAN)</div>
              <div className="text-[11px] font-mono text-slate-300">
                {summary.summaryNumber} • {summary.invoiceCount} Faktur • Status: {summary.computedStatus}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {settings.bankAccounts?.length > 1 && (
              <select
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-200"
              >
                {settings.bankAccounts.map(b => (
                  <option key={b.id} value={b.id}>{b.bankName} - {b.accountNumber}</option>
                ))}
              </select>
            )}
            {onPayAll && summary.computedStatus !== 'Lunas' && summary.computedStatus !== 'Dibatalkan' && (
              <button
                type="button"
                onClick={() => onPayAll(summary)}
                className="px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Banknote className="w-3.5 h-3.5" />
                Terima Pembayaran Sekaligus
              </button>
            )}
            {onCancelSummary && summary.computedStatus !== 'Dibatalkan' && (
              <button
                type="button"
                onClick={() => onCancelSummary(summary)}
                className="px-2.5 py-1.5 text-xs font-bold bg-rose-600/20 hover:bg-rose-600/40 text-rose-200 border border-rose-500/40 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                Batalkan BS
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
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

        {/* Printable A4 Body */}
        <div className="p-6 overflow-y-auto bg-slate-100/70">
          <div ref={printRef} className="bg-white p-7 rounded-xl border border-slate-200 shadow-xs space-y-5 text-xs text-slate-800">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b-2" style={{ borderColor: primaryColor }}>
              <div className="flex items-start gap-3">
                {company.logoDataUrl && (
                  <img src={company.logoDataUrl} alt="Logo" style={{ height: 48 }} className="object-contain" />
                )}
                <div>
                  <div className="text-base font-black text-slate-900">{company.name || 'PT Travel Finance Core'}</div>
                  {company.tagline && <div className="text-[11px] text-slate-500">{company.tagline}</div>}
                  <div className="text-[11px] text-slate-600 mt-0.5">{company.address || ''}</div>
                  {company.npwp && <div className="text-[10px] font-mono text-slate-500">NPWP: {company.npwp}</div>}
                </div>
              </div>
              <div className="sm:text-right">
                <div
                  className="inline-block px-3.5 py-1 rounded-lg font-black text-sm tracking-wider text-white"
                  style={{ backgroundColor: primaryColor }}
                >
                  BILLING SUMMARY
                </div>
                <div className="font-mono font-extrabold text-sm text-slate-900 mt-1.5">{summary.summaryNumber}</div>
                <div className="text-[11px] text-slate-600">Tanggal Penagihan: <strong>{formatDateIndo(summary.summaryDate)}</strong></div>
                <div className="text-[11px] text-rose-700">Jatuh Tempo: <strong>{formatDateIndo(summary.dueDate || summary.summaryDate)}</strong></div>
              </div>
            </div>

            {/* Recipient & Summary Box */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-400">Ditagihkan Kepada</div>
                <div className="text-sm font-extrabold text-slate-900">{summary.customerName}</div>
                <div className="text-[11px] text-slate-600">{summary.billingAddress || customer?.address || '-'}</div>
                {(customer?.npwp) && <div className="text-[10px] font-mono text-slate-500">NPWP: {customer.npwp}</div>}
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-400">Perihal Rekapitulasi Tagihan</div>
                <div className="text-xs font-bold text-slate-900">{summary.title}</div>
                <div className="text-[11px] text-slate-600">Jumlah Faktur Tergabung: <strong>{rows.length} Invoice</strong></div>
                <div className="text-[11px] text-slate-600">Status Pembayaran: <strong className="text-indigo-700">{summary.computedStatus}</strong></div>
              </div>
            </div>

            {/* Invoices Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white text-[10px] uppercase">
                    <th className="py-2.5 px-3 w-8 text-center">No</th>
                    <th className="py-2.5 px-3">No. Invoice</th>
                    <th className="py-2.5 px-3">Tgl Invoice</th>
                    <th className="py-2.5 px-3">Keterangan / Layanan</th>
                    <th className="py-2.5 px-3 text-right">DPP</th>
                    <th className="py-2.5 px-3 text-right">PPN</th>
                    <th className="py-2.5 px-3 text-right">Total Invoice</th>
                    <th className="py-2.5 px-3 text-right">Terbayar</th>
                    <th className="py-2.5 px-3 text-right">Sisa Tagihan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((inv, idx) => {
                    const rem = Math.max(0, Number(inv.remainingAmount ?? (Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0))));
                    return (
                      <tr key={inv.id || idx}>
                        <td className="py-2.5 px-3 text-center text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">{inv.invoiceNumber}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">{formatDateIndo(inv.invoiceDate)}</td>
                        <td className="py-2.5 px-3 text-slate-800">{inv.title || '-'}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(inv.dpp ?? inv.subtotal ?? 0)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600">{formatRupiah(inv.ppnAmount || 0)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold">{formatRupiah(inv.totalAmount || 0)}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{formatRupiah(inv.paidAmount || 0)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">{formatRupiah(rem)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold border-t-2 border-slate-300">
                    <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-[11px]">Total Rekapitulasi ({rows.length} Invoice)</td>
                    <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(summary.totalDpp)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(summary.totalPpn)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(summary.totalAmount)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{formatRupiah(summary.totalPaid)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-sm text-rose-700">{formatRupiah(summary.totalRemaining)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Bank Info & Grand Total Payable */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="text-[10px] font-bold uppercase flex items-center gap-1.5" style={{ color: primaryColor }}>
                  <Landmark className="w-3.5 h-3.5" /> Rekening Pembayaran Transfer
                </div>
                {bank ? (
                  <div className="text-[11px] space-y-0.5">
                    <div className="font-bold text-slate-900">{bank.bankName}</div>
                    <div>No. Rekening: <strong className="font-mono text-xs">{bank.accountNumber}</strong></div>
                    <div>Atas Nama: <strong>{bank.accountHolder}</strong></div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500">Hubungi bagian Finance untuk informasi rekening pembayaran.</div>
                )}
                {summary.notes && (
                  <div className="text-[11px] text-slate-600 pt-1.5 border-t border-slate-200">
                    <strong>Catatan:</strong> {summary.notes}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl border-2 space-y-2" style={{ borderColor: primaryColor, backgroundColor: `${primaryColor}0d` }}>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600">Total Nilai Faktur</span>
                  <span className="font-mono font-bold">{formatRupiah(summary.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Pembayaran Diterima</span>
                  <span className="font-mono font-bold">- {formatRupiah(summary.totalPaid)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-300 text-sm font-black text-slate-900">
                  <span>TOTAL TAGIHAN HARUS DIBAYAR</span>
                  <span className="font-mono" style={{ color: primaryColor }}>{formatRupiah(summary.totalRemaining)}</span>
                </div>
              </div>
            </div>

            {/* Signature / Tanda Terima Tagihan */}
            <div className="grid grid-cols-2 gap-8 pt-6 text-center text-[11px]">
              <div>
                <div className="text-slate-500 mb-14">Diterima Oleh (Tanda Terima Klien),</div>
                <div className="border-t border-slate-300 pt-1 font-semibold text-slate-700">({summary.customerName})</div>
              </div>
              <div>
                <div className="text-slate-500 mb-14">Hormat Kami,</div>
                <div className="border-t border-slate-300 pt-1 font-bold text-slate-800">
                  {settings.signatoryName || summary.createdBy || 'Finance & Accounting'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
