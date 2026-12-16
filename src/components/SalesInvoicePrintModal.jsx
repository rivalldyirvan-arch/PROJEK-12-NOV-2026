import React, { useState, useMemo, useRef } from 'react';
import {
  X,
  Printer,
  Download,
  Edit2,
  Trash2,
  Ban,
  FileText,
  Building2,
  Landmark,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  CreditCard
} from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import {
  INVOICE_TEMPLATES,
  loadInvoiceTemplateSettings,
  computeInvoiceDisplayStatus,
  normalizeInvoiceItems
} from '../lib/invoiceTemplateService';

const STATUS_BADGE_MAP = {
  'Draft': { cls: 'bg-slate-100 text-slate-700 border-slate-300', icon: Clock },
  'Menunggu Persetujuan': { cls: 'bg-amber-100 text-amber-800 border-amber-300', icon: AlertCircle },
  'Belum Dibayar': { cls: 'bg-orange-100 text-orange-800 border-orange-300', icon: AlertCircle },
  'Dibayar Sebagian': { cls: 'bg-amber-100 text-amber-800 border-amber-300', icon: Clock },
  'Lunas': { cls: 'bg-emerald-100 text-emerald-800 border-emerald-300', icon: CheckCircle2 },
  'Jatuh Tempo': { cls: 'bg-rose-100 text-rose-800 border-rose-300', icon: AlertCircle },
  'Dibatalkan': { cls: 'bg-slate-200 text-slate-700 border-slate-400', icon: XCircle }
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function SalesInvoicePrintModal({
  invoice,
  customer,
  onClose,
  onEdit,
  onDeleteDraft,
  onVoid,
  twoStepPayments = [],
  onCreatePayment = null,
  onSelectPayment = null,
  overrideSettings = null
}) {
  const [settings] = useState(() => overrideSettings || loadInvoiceTemplateSettings());
  const [templateId, setTemplateId] = useState(overrideSettings?.templateId || settings.templateId);
  const [orientation, setOrientation] = useState(overrideSettings?.paperOrientation || settings.paperOrientation || 'portrait');
  const [selectedBankId, setSelectedBankId] = useState(
    invoice?.bankAccountId || settings.defaultBankId || settings.bankAccounts?.[0]?.id || ''
  );
  const printRef = useRef(null);

  const activeTemplate = useMemo(
    () => INVOICE_TEMPLATES.find(t => t.id === templateId) || INVOICE_TEMPLATES[0],
    [templateId]
  );

  const primaryColor = overrideSettings?.primaryColor || (
    templateId === settings.templateId ? settings.primaryColor : activeTemplate.defaultColor
  ) || activeTemplate.defaultColor;

  if (!invoice) return null;

  const snap = invoice.snapshot || {};
  const company = snap.company || settings.company;
  const custInfo = {
    name: invoice.customerName || snap.customer?.name || customer?.name || '-',
    address: invoice.billingAddress || snap.customer?.address || customer?.address || '-',
    phone: snap.customer?.phone || customer?.phone || '-',
    email: snap.customer?.email || customer?.email || '-',
    npwp: snap.customer?.npwp || customer?.npwp || '-'
  };

  const bank = settings.bankAccounts.find(b => b.id === selectedBankId) || snap.bank || settings.bankAccounts[0] || null;
  const items = normalizeInvoiceItems(invoice);
  const displayStatus = computeInvoiceDisplayStatus(invoice);
  const statusMeta = STATUS_BADGE_MAP[displayStatus] || STATUS_BADGE_MAP['Belum Dibayar'];
  const StatusIcon = statusMeta.icon;

  // Perhitungan ringkasan tagihan (anti double-counting DP)
  const itemSubtotal = items.reduce((s, it) => s + Number(it.qty || 1) * Number(it.unitPrice || 0), 0);
  const itemDiscountSum = items.reduce((s, it) => s + Number(it.discount || 0), 0);
  const subtotal = Number(invoice.subtotal || itemSubtotal);
  const discount = Number(invoice.discount || 0);
  const dpp = Number(invoice.dpp ?? Math.max(0, subtotal - discount));
  const ppnAmount = Number(invoice.ppnAmount || 0);
  const withheldPphAmount = Number(invoice.withheldPphAmount || 0);
  const totalAmount = Number(invoice.totalAmount ?? (dpp + ppnAmount));
  const advanceAllocated = Number(invoice.advanceAllocated || 0);
  const paidAmount = Number(invoice.paidAmount || 0);
  const remainingAmount = invoice.remainingAmount !== undefined
    ? Number(invoice.remainingAmount)
    : Math.max(0, totalAmount - paidAmount - advanceAllocated - withheldPphAmount);

  const activeTwoStepForPrint = (twoStepPayments || [])
    .filter((p) => p.status !== 'Void' && Number(p.allocatedAmount ?? p.totalAmount) > 0)
    .map((p) => ({
      id: p.id,
      paymentDate: p.paymentDate,
      referenceNo: p.paymentNumber,
      cashAccountCode: p.cashAccountCode,
      cashAccountName: p.cashAccountName || (p.paymentMethod === 'kas' ? 'Kas' : 'Bank'),
      amount: Number(p.allocatedAmount ?? p.totalAmount ?? 0)
    }));
  const legacyPayments = Array.isArray(invoice.paymentHistory)
    ? invoice.paymentHistory.filter(
        (h) =>
          h.status !== 'Void' &&
          Number(h.amount ?? h.allocatedAmount) > 0 &&
          !activeTwoStepForPrint.some((tp) => tp.referenceNo === (h.referenceNo || h.paymentNumber))
      )
    : [];
  const payments = [...activeTwoStepForPrint, ...legacyPayments];

  const logoSizePx = settings.logoSize === 'sm' ? 36 : settings.logoSize === 'lg' ? 68 : 50;

  // Cetak / Download PDF melalui iframe A4 terisolasi (tanpa chrome aplikasi)
  const triggerA4Print = (isPdfHint = false) => {
    const contentEl = printRef.current;
    if (!contentEl) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow.document;
    const prevTitle = document.title;
    document.title = invoice.invoiceNumber || 'Sales-Invoice';

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(invoice.invoiceNumber || 'Sales Invoice')}</title>
  <style>
    @page {
      size: A4 ${orientation};
      margin: 12mm 12mm 16mm 12mm;
      @bottom-right {
        content: "Halaman " counter(page) " dari " counter(pages);
        font-family: ui-sans-serif, system-ui, sans-serif;
        font-size: 9px;
        color: #64748b;
      }
      @bottom-left {
        content: "${escapeHtml(company.name)} • ${escapeHtml(invoice.invoiceNumber)}";
        font-family: ui-sans-serif, system-ui, sans-serif;
        font-size: 9px;
        color: #64748b;
      }
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11px; line-height: 1.45; background: #fff; }
    table { width: 100%; border-collapse: collapse; page-break-inside: auto; }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    .inv-wrap { width: 100%; }
    .inv-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 16px 20px; border-radius: 10px; margin-bottom: 14px; }
    .inv-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
    .inv-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; background: #f8fafc; }
    .inv-table th { padding: 8px 10px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid #cbd5e1; }
    .inv-table td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
    .text-right { text-align: right; }
    .text-center { text-align: center; }
    .font-mono { font-family: ui-monospace, SFMono-Regular, monospace; }
    .inv-summary-grid { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 16px; margin-top: 14px; page-break-inside: avoid; }
    .inv-footer { margin-top: 18px; padding-top: 12px; border-top: 1px solid #cbd5e1; font-size: 10px; color: #475569; page-break-inside: avoid; }
  </style>
</head>
<body>
  ${contentEl.innerHTML}
</body>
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

    if (isPdfHint) {
      // Browser Print dialog includes "Save as PDF" directly with filename = invoiceNumber.pdf
    }
  };

  const isDarkHeader = activeTemplate.id !== 'modern-minimalist';
  const showCols = settings.columns || { code: true, unit: true, discount: true };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto">
      <div className={`bg-slate-100 rounded-2xl w-full ${orientation === 'landscape' ? 'max-w-6xl' : 'max-w-4xl'} max-h-[94vh] flex flex-col shadow-2xl border border-slate-300 overflow-hidden`}>
        {/* Sticky Toolbar */}
        <div className="bg-slate-900 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-xs font-extrabold tracking-wide uppercase">Preview &amp; Cetak Sales Invoice</div>
              <div className="text-[11px] text-slate-300 font-mono">{invoice.invoiceNumber} • {displayStatus}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Switch Template */}
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 text-white rounded-lg text-xs font-semibold"
              title="Pilih Template Desain Invoice"
            >
              {INVOICE_TEMPLATES.map(t => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>

            {/* Switch Orientation */}
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 text-white rounded-lg text-xs font-semibold"
              title="Orientasi Kertas A4"
            >
              <option value="portrait">A4 Portrait</option>
              <option value="landscape">A4 Landscape</option>
            </select>

            {/* Bank Account Selector */}
            {settings.bankAccounts.length > 1 && (
              <select
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 text-white rounded-lg text-xs font-semibold max-w-[160px]"
                title="Pilih Rekening Pembayaran"
              >
                {settings.bankAccounts.map(b => (
                  <option key={b.id} value={b.id}>{b.bankName}</option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => triggerA4Print(false)}
              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded-lg font-bold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={() => triggerA4Print(true)}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold flex items-center gap-1.5"
              title="Pilih 'Save as PDF' pada dialog cetak untuk mengunduh PDF A4 presisi"
            >
              <Download className="w-3.5 h-3.5" /> Download PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable A4 Paper Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div
            ref={printRef}
            className="bg-white mx-auto shadow-lg border border-slate-200 rounded-xl p-6 sm:p-8 text-slate-800 text-xs"
            style={{ maxWidth: orientation === 'landscape' ? '1060px' : '794px' }}
          >
            <div className="inv-wrap space-y-5">
              {/* 1. HEADER PERUSAHAAN & 2. JUDUL INVOICE */}
              <div
                className="inv-header flex flex-col sm:flex-row justify-between gap-4 p-5 rounded-xl"
                style={{
                  backgroundColor: isDarkHeader ? activeTemplate.headerBg : '#ffffff',
                  color: isDarkHeader ? activeTemplate.headerText : '#0f172a',
                  border: isDarkHeader ? `2px solid ${primaryColor}` : `2px solid ${primaryColor}`,
                  borderTopWidth: activeTemplate.id === 'modern-minimalist' ? '5px' : '2px'
                }}
              >
                <div className={`flex gap-3.5 ${
                  settings.logoPosition === 'center' ? 'flex-col items-center text-center' :
                  settings.logoPosition === 'right' ? 'flex-row-reverse text-right' : 'items-start'
                }`}>
                  {settings.logoDataUrl ? (
                    <img
                      src={settings.logoDataUrl}
                      alt="Logo Perusahaan"
                      style={{ height: `${logoSizePx}px`, width: 'auto', objectFit: 'contain' }}
                      className="rounded-lg bg-white/90 p-1 flex-shrink-0"
                    />
                  ) : (
                    <div
                      className="p-2.5 rounded-xl flex-shrink-0"
                      style={{ backgroundColor: `${primaryColor}22`, color: isDarkHeader ? '#ffffff' : primaryColor }}
                    >
                      <Building2 className="w-7 h-7" />
                    </div>
                  )}
                  <div className="space-y-0.5">
                    <h1 className="text-base sm:text-lg font-black tracking-tight">{company.name}</h1>
                    {company.tagline && (
                      <div className="text-[10px] opacity-80 font-semibold">{company.tagline}</div>
                    )}
                    <div className="text-[10px] opacity-85 max-w-md leading-snug">{company.address}</div>
                    <div className="text-[10px] opacity-85 flex flex-wrap gap-x-2.5 gap-y-0.5 pt-0.5">
                      {company.phone && <span>Telp: {company.phone}</span>}
                      {company.email && <span>Email: {company.email}</span>}
                      {company.website && <span>Web: {company.website}</span>}
                      {company.npwp && <span>NPWP: {company.npwp}</span>}
                    </div>
                  </div>
                </div>

                <div className="sm:text-right flex-shrink-0 space-y-1">
                  <div
                    className="inline-block px-3 py-1 rounded-lg font-black text-sm tracking-widest uppercase"
                    style={{ backgroundColor: primaryColor, color: '#ffffff' }}
                  >
                    INVOICE
                  </div>
                  <div className="text-sm font-mono font-extrabold pt-1">{invoice.invoiceNumber}</div>
                  <div className="text-[11px] opacity-90">Tanggal: <strong>{formatDateIndo(invoice.invoiceDate)}</strong></div>
                  {invoice.dueDate && (
                    <div className="text-[11px] opacity-90">Jatuh Tempo: <strong>{formatDateIndo(invoice.dueDate)}</strong></div>
                  )}
                  <div className="pt-1">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusMeta.cls}`}>
                      <StatusIcon className="w-3 h-3" />
                      {displayStatus}
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. INFORMASI PELANGGAN & REFERENSI TRANSAKSI */}
              <div className="inv-grid-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="inv-box p-4 rounded-xl border border-slate-200 bg-slate-50/80 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: primaryColor }}>
                    Billing Address / Pelanggan
                  </div>
                  <div className="text-sm font-bold text-slate-900">{custInfo.name}</div>
                  <div className="text-[11px] text-slate-600 leading-snug">{custInfo.address}</div>
                  <div className="text-[11px] text-slate-600 space-x-2 pt-0.5">
                    {custInfo.phone && custInfo.phone !== '-' && <span>Telp: {custInfo.phone}</span>}
                    {custInfo.email && custInfo.email !== '-' && <span>• {custInfo.email}</span>}
                  </div>
                  {custInfo.npwp && custInfo.npwp !== '-' && (
                    <div className="text-[11px] font-mono text-slate-700">NPWP/NIK: {custInfo.npwp}</div>
                  )}
                </div>

                <div className="inv-box p-4 rounded-xl border border-slate-200 bg-slate-50/80 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: primaryColor }}>
                    Referensi Dokumen &amp; Akuntansi
                  </div>
                  <div className="grid grid-cols-2 gap-y-1 text-[11px]">
                    <span className="text-slate-500">Ref. Sales Order:</span>
                    <span className="font-mono font-bold text-slate-800 text-right">{invoice.salesOrderId || '-'}</span>
                    <span className="text-slate-500">Ref. Booking / Tour:</span>
                    <span className="font-mono font-bold text-slate-800 text-right">
                      {[invoice.bookingId, invoice.tourCode].filter(Boolean).join(' • ') || '-'}
                    </span>
                    <span className="text-slate-500">No. Jurnal Terkait:</span>
                    <span className="font-mono font-bold text-indigo-700 text-right">{invoice.journalEntryNumber || 'Belum Diposting'}</span>
                    <span className="text-slate-500">Perlakuan Pendapatan:</span>
                    <span className="font-semibold text-slate-800 text-right">
                      {invoice.deferRevenue ? 'Pendapatan Diterima di Muka' : 'Pendapatan Langsung'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 4. TABEL RINCIAN PENJUALAN */}
              {(() => {
                const includeFee = Boolean(invoice.includeServiceFee);
                const hasServiceFee = items.some(it => Number(it.serviceFee || 0) > 0 || Number(it.feePercent || 0) > 0);
                // Tampilkan kolom Fee % dan Service Fee baik pada mode biasa maupun Gross-Up Include Service Fee
                const showFeeCols = hasServiceFee;
                return (
                  <div className="space-y-1">
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="inv-table w-full text-left border-collapse text-xs">
                        <thead>
                          <tr
                            style={{
                              backgroundColor: activeTemplate.tableHeaderBg,
                              color: activeTemplate.tableHeaderText
                            }}
                          >
                            <th className="py-2.5 px-3 w-10 text-center font-semibold">No</th>
                            {showCols.code && <th className="py-2.5 px-3 w-24 font-semibold">Kode</th>}
                            <th className="py-2.5 px-3 font-semibold">Deskripsi Produk / Jasa</th>
                            <th className="py-2.5 px-3 w-14 text-right font-semibold">Qty</th>
                            {showCols.unit && <th className="py-2.5 px-3 w-20 text-center font-semibold">Unit</th>}
                            <th className="py-2.5 px-3 w-28 text-right font-semibold">Amount</th>
                            {showFeeCols && <th className="py-2.5 px-2 w-16 text-center font-semibold">Fee %</th>}
                            {showFeeCols && <th className="py-2.5 px-3 w-28 text-right font-semibold">Service Fee</th>}
                            {showCols.discount && !hasServiceFee && <th className="py-2.5 px-3 w-24 text-right font-semibold">Diskon</th>}
                            <th className="py-2.5 px-3 w-32 text-right font-semibold">Total Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {items.map((it) => (
                            <tr key={it.no}>
                              <td className="py-2.5 px-3 text-center text-slate-500">{it.no}</td>
                              {showCols.code && <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">{it.code}</td>}
                              <td className="py-2.5 px-3 text-slate-800 whitespace-normal break-words">{it.description}</td>
                              <td className="py-2.5 px-3 text-right font-mono">{it.qty}</td>
                              {showCols.unit && <td className="py-2.5 px-3 text-center text-slate-600">{it.unit}</td>}
                              <td className="py-2.5 px-3 text-right font-mono">
                                {formatRupiah(includeFee ? (it.netUnitPrice ?? it.displayUnitPrice ?? it.unitPrice) : it.unitPrice)}
                              </td>
                              {showFeeCols && (
                                <td className="py-2.5 px-2 text-center font-mono text-slate-600">
                                  {it.feePercent > 0 ? `${it.feePercent}%` : '-'}
                                </td>
                              )}
                              {showFeeCols && (
                                <td className="py-2.5 px-3 text-right font-mono text-indigo-700">
                                  {it.serviceFee > 0 ? formatRupiah(it.serviceFee) : '-'}
                                </td>
                              )}
                              {showCols.discount && !hasServiceFee && (
                                <td className="py-2.5 px-3 text-right font-mono text-rose-600">{it.discount > 0 ? formatRupiah(it.discount) : '-'}</td>
                              )}
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">{formatRupiah(it.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {includeFee && hasServiceFee && (
                      <div className="text-[10px] text-slate-500 italic px-1">
                        * Total Amount sudah termasuk Service Fee (Amount &amp; Service Fee dihitung otomatis dengan metode gross-up).
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 5. RINGKASAN TAGIHAN & 6. INFORMASI PEMBAYARAN */}
              <div className="inv-summary-grid grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 6. Informasi Pembayaran */}
                <div className="inv-box p-4 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: primaryColor }}>
                    <Landmark className="w-3.5 h-3.5" /> Informasi Pembayaran Transfer
                  </div>
                  {bank ? (
                    <div className="space-y-1 text-[11px]">
                      <div className="font-bold text-slate-900">{bank.bankName}</div>
                      <div>Atas Nama: <strong className="text-slate-800">{bank.accountHolder}</strong></div>
                      <div>No. Rekening: <strong className="font-mono text-sm text-slate-900">{bank.accountNumber}</strong></div>
                      {bank.instructions && <p className="text-slate-600 pt-1 leading-snug">{bank.instructions}</p>}
                    </div>
                  ) : (
                    <div className="text-slate-500">Hubungi bagian Finance untuk detail rekening pembayaran.</div>
                  )}
                  {settings.paymentNotes && (
                    <div className="text-[10px] text-slate-500 pt-1.5 border-t border-slate-200">{settings.paymentNotes}</div>
                  )}
                </div>

                {/* 5. Ringkasan Tagihan */}
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Subtotal</td>
                        <td className="py-2 px-4 text-right font-mono">{formatRupiah(subtotal)}</td>
                      </tr>
                      {(discount > 0 || itemDiscountSum > 0) && (
                        <tr>
                          <td className="py-2 px-4 text-slate-600">Diskon</td>
                          <td className="py-2 px-4 text-right font-mono text-rose-600">- {formatRupiah(discount || itemDiscountSum)}</td>
                        </tr>
                      )}
                      <tr className="bg-slate-50/70">
                        <td className="py-2 px-4 font-semibold text-slate-700">Dasar Pengenaan Pajak (DPP)</td>
                        <td className="py-2 px-4 text-right font-mono font-semibold">{formatRupiah(dpp)}</td>
                      </tr>
                      {ppnAmount > 0 && (
                        <tr>
                          <td className="py-2 px-4 text-slate-600">PPN ({invoice.ppnRate || 11}%)</td>
                          <td className="py-2 px-4 text-right font-mono">{formatRupiah(ppnAmount)}</td>
                        </tr>
                      )}
                      {withheldPphAmount > 0 && (
                        <tr>
                          <td className="py-2 px-4 text-slate-600">Potongan {invoice.withheldPphType || 'PPh'}</td>
                          <td className="py-2 px-4 text-right font-mono text-rose-600">- {formatRupiah(withheldPphAmount)}</td>
                        </tr>
                      )}
                      <tr style={{ backgroundColor: `${primaryColor}14` }}>
                        <td className="py-2.5 px-4 font-extrabold text-slate-900">Total Invoice</td>
                        <td className="py-2.5 px-4 text-right font-mono font-extrabold text-sm" style={{ color: primaryColor }}>{formatRupiah(totalAmount)}</td>
                      </tr>
                      {advanceAllocated > 0 && (
                        <tr>
                          <td className="py-2 px-4 text-slate-600">DP / Uang Muka Dialokasikan</td>
                          <td className="py-2 px-4 text-right font-mono text-indigo-700">- {formatRupiah(advanceAllocated)}</td>
                        </tr>
                      )}
                      <tr>
                        <td className="py-2 px-4 text-slate-600">Total Pembayaran Diterima</td>
                        <td className="py-2 px-4 text-right font-mono text-emerald-700 font-semibold">{formatRupiah(paidAmount)}</td>
                      </tr>
                      <tr className="bg-amber-50/80">
                        <td className="py-2.5 px-4 font-extrabold text-amber-950">Sisa Piutang</td>
                        <td className="py-2.5 px-4 text-right font-mono font-extrabold text-amber-900">{formatRupiah(remainingAmount)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Riwayat Pembayaran (jika ada) */}
              {payments.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                    Riwayat Pembayaran Diterima ({payments.length})
                  </div>
                  <table className="w-full text-[11px]">
                    <tbody className="divide-y divide-slate-100">
                      {payments.map((p, idx) => (
                        <tr key={p.id || idx}>
                          <td className="py-1.5 px-3">{formatDateIndo(p.paymentDate)}</td>
                          <td className="py-1.5 px-3 font-mono">{p.referenceNo || '-'}</td>
                          <td className="py-1.5 px-3">{p.cashAccountCode} - {p.cashAccountName}</td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-700">{formatRupiah(p.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 7. FOOTER */}
              <div className="inv-footer pt-4 border-t border-slate-300 flex flex-col sm:flex-row justify-between gap-6">
                <div className="space-y-1.5 max-w-md text-[10px] text-slate-500">
                  {settings.footerTerms && <p><strong>Syarat &amp; Ketentuan:</strong> {settings.footerTerms}</p>}
                  <p><strong>Kontak Finance:</strong> {company.phone} • {company.email}</p>
                  <p className="font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded inline-block">
                    {settings.taxDisclaimer}
                  </p>
                </div>

                <div className="flex gap-8 text-center text-[11px] flex-shrink-0">
                  <div>
                    <div className="text-slate-500 mb-12">Dibuat Oleh,</div>
                    <div className="font-bold text-slate-800 border-t border-slate-400 pt-1 px-4">
                      {invoice.createdBy || settings.financeOfficerName}
                    </div>
                  </div>
                  {settings.showApprovalColumn && (
                    <div>
                      <div className="text-slate-500 mb-12">Disetujui Oleh,</div>
                      <div className="font-bold text-slate-800 border-t border-slate-400 pt-1 px-4">
                        {settings.financeOfficerTitle}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Two-Step Payment Info Section (tidak ikut tercetak ke PDF) */}
          <div className="max-w-4xl mx-auto mt-5 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden print:hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Informasi Pembayaran (Penerimaan Bayaran)
                </h4>
                <div className="flex flex-wrap items-center gap-4 mt-1 text-xs text-slate-600">
                  <span>Total: <strong className="text-slate-900">{formatRupiah(totalAmount)}</strong></span>
                  <span>Sudah Dibayar: <strong className="text-emerald-700">{formatRupiah(paidAmount)}</strong></span>
                  <span>Sisa Tagihan: <strong className="text-amber-700">{formatRupiah(remainingAmount)}</strong></span>
                </div>
              </div>
              {remainingAmount > 0 && displayStatus !== 'Draft' && displayStatus !== 'Dibatalkan' && onCreatePayment && (
                <button
                  type="button"
                  onClick={() => onCreatePayment(invoice)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs"
                >
                  <CreditCard className="w-3.5 h-3.5" /> Buat Pembayaran
                </button>
              )}
            </div>

            {twoStepPayments.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50/70 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">No. Pembayaran</th>
                      <th className="py-2.5 px-3 font-semibold">Tanggal</th>
                      <th className="py-2.5 px-3 font-semibold">Metode</th>
                      <th className="py-2.5 px-3 font-semibold">Akun Kas / Bank</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 text-right font-semibold">Jumlah</th>
                      <th className="py-2.5 px-4 text-right font-semibold">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {twoStepPayments.map((p) => {
                      const isVoid = p.status === 'Void';
                      return (
                        <tr key={p.id} className={isVoid ? 'bg-slate-50/60 text-slate-400' : 'hover:bg-slate-50'}>
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => onSelectPayment && onSelectPayment(p, false)}
                              className="font-mono font-bold text-indigo-600 hover:text-indigo-800 hover:underline"
                            >
                              {p.paymentNumber}
                            </button>
                          </td>
                          <td className="py-2.5 px-3">{formatDateIndo(p.paymentDate)}</td>
                          <td className="py-2.5 px-3 capitalize">{p.paymentMethod === 'kas' ? 'Kas' : 'Bank'}</td>
                          <td className="py-2.5 px-3">{p.cashAccountCode} {p.cashAccountName ? `- ${p.cashAccountName}` : ''}</td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isVoid ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                              {isVoid ? 'Void' : 'Posted'}
                            </span>
                          </td>
                          <td className={`py-2.5 px-3 text-right font-mono font-bold ${isVoid ? 'line-through text-slate-400' : 'text-emerald-700'}`}>
                            {formatRupiah(p.allocatedAmount ?? p.totalAmount)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {!isVoid && onSelectPayment && (
                              <button
                                type="button"
                                onClick={() => onSelectPayment(p, true)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md"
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
              <div className="px-5 py-4 text-xs text-slate-500">
                Belum ada transaksi penerimaan pembayaran yang tercatat untuk invoice ini.
              </div>
            )}
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div className="bg-white px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-2 flex-shrink-0">
          <div className="text-[11px] text-slate-500">
            Mencetak atau mengunduh PDF tidak akan membuat jurnal ganda.
          </div>
          <div className="flex items-center gap-2">
            {remainingAmount > 0 && displayStatus !== 'Draft' && displayStatus !== 'Dibatalkan' && onCreatePayment && (
              <button
                type="button"
                onClick={() => onCreatePayment(invoice)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <CreditCard className="w-3.5 h-3.5" /> Buat Pembayaran
              </button>
            )}
            {displayStatus !== 'Dibatalkan' && onEdit && (
              <button
                type="button"
                onClick={() => onEdit(invoice)}
                className="px-3.5 py-2 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <Edit2 className="w-3.5 h-3.5" /> Edit
              </button>
            )}
            {displayStatus === 'Draft' && onDeleteDraft && (
              <button
                type="button"
                onClick={() => onDeleteDraft(invoice)}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Hapus Draft
              </button>
            )}
            {displayStatus !== 'Draft' && displayStatus !== 'Dibatalkan' && onVoid && (
              <button
                type="button"
                onClick={() => onVoid(invoice)}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
              >
                <Ban className="w-3.5 h-3.5" /> Void Invoice
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

