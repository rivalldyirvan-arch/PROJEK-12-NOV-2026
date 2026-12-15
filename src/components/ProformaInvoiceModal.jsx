import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, CheckCircle2, XCircle, Send, FileText, History, Landmark } from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import { loadInvoiceTemplateSettings } from '../lib/invoiceTemplateService';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function ProformaInvoiceModal({
  isOpen,
  onClose,
  proforma,
  proformaHistory = [],
  mode = 'proforma', // 'proforma' | 'invoice'
  invoice = null,
  onUpdateStatus
}) {
  const printRef = useRef(null);
  const settings = loadInvoiceTemplateSettings();
  const [selectedBankId, setSelectedBankId] = useState(
    settings.defaultBankId || settings.bankAccounts?.[0]?.id || ''
  );

  if (!isOpen || (!proforma && !invoice)) return null;

  const isInvoice = mode === 'invoice' && Boolean(invoice);
  const docTitle = isInvoice ? 'SALES INVOICE' : 'PROFORMA INVOICE';
  const docNumber = isInvoice ? invoice.invoiceNumber : proforma.proformaNumber;
  const docDate = isInvoice ? invoice.invoiceDate : proforma.issueDate;

  const company = settings.company || {};
  const primaryColor = isInvoice ? (settings.primaryColor || '#0f766e') : '#b45309';
  const selectedBank =
    settings.bankAccounts?.find((b) => b.id === selectedBankId) ||
    settings.bankAccounts?.[0] ||
    null;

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
    document.title = docNumber || docTitle;

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docNumber || docTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 12mm 16mm 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11px; line-height: 1.45; background: #fff; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
    th { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; background: #0f172a; color: #fff; }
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
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1000);
    }, 250);
  };

  const initialTotalVal = Number(isInvoice ? invoice.subtotal : proforma.initialTotal) || 0;
  const discountVal = Number(isInvoice ? invoice.discount : proforma.discountAmount) || 0;
  const additionalFeeVal = !isInvoice ? Number(proforma.additionalFee) || 0 : 0;
  const dppVal = Number(isInvoice ? invoice.dpp : proforma.dpp) || 0;
  const taxRateVal = Number(isInvoice ? invoice.ppnRate : proforma.taxRate) || 0;
  const taxAmountVal = Number(isInvoice ? invoice.ppnAmount : proforma.taxAmount) || 0;
  const grandTotalVal = Number(isInvoice ? invoice.totalAmount : proforma.grandTotal) || 0;

  const modalContent = (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/75 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[93vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        {/* Sticky Top Toolbar */}
        <div className="bg-slate-900 text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-xs font-extrabold tracking-wide uppercase">{docTitle}</div>
              <div className="text-[11px] text-slate-300 font-mono">
                {docNumber} • Status: {isInvoice ? invoice.status : proforma.status}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(settings.bankAccounts?.length || 0) > 1 && (
              <div className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs">
                <Landmark className="w-3.5 h-3.5 text-slate-300" />
                <select
                  value={selectedBankId}
                  onChange={(e) => setSelectedBankId(e.target.value)}
                  className="bg-transparent text-white text-xs focus:outline-none"
                >
                  {settings.bankAccounts.map((b) => (
                    <option key={b.id} value={b.id} className="text-slate-900">
                      {b.bankName} — {b.accountNumber}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak A4 / Simpan PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer"
              title="Tutup Preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Preview Body */}
        <div className="flex-1 overflow-y-auto bg-slate-100 p-4 sm:p-6 space-y-4">
          {/* Client Approval Action Bar (Proforma only — Interactive UI outside A4 paper) */}
          {!isInvoice && onUpdateStatus && proforma.status !== 'Cancelled' && (
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
              <div className="text-xs text-slate-700 font-bold">
                Status Persetujuan Klien Saat Ini:{' '}
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-extrabold">
                  {proforma.status}
                </span>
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

          {/* A4 Printable Sheet */}
          <div
            ref={printRef}
            className="bg-white mx-auto max-w-[794px] shadow-md border border-slate-200 rounded-xl p-6 sm:p-8 text-xs text-slate-800"
          >
            {/* Header Kop Perusahaan & Identitas Dokumen */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '16px',
                borderBottom: `3px solid ${primaryColor}`,
                paddingBottom: '14px',
                marginBottom: '18px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {company.logoDataUrl && (
                  <img
                    src={company.logoDataUrl}
                    alt="Logo"
                    style={{ maxHeight: '52px', maxWidth: '130px', objectFit: 'contain' }}
                  />
                )}
                <div>
                  <div style={{ fontSize: '16px', fontWeight: 900, color: '#0f172a' }}>
                    {company.name || 'PT Travel ERP Indonesia'}
                  </div>
                  {company.tagline && (
                    <div style={{ fontSize: '11px', color: '#475569' }}>{company.tagline}</div>
                  )}
                  <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px', maxWidth: '380px' }}>
                    {company.address || 'Divisi Tour & Perjalanan • Dokumen Penagihan Resmi'}
                    {company.phone ? ` • Telp: ${company.phone}` : ''}
                    {company.email ? ` • ${company.email}` : ''}
                  </div>
                  {company.npwp && (
                    <div style={{ fontSize: '10px', color: '#64748b' }}>NPWP: {company.npwp}</div>
                  )}
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div
                  style={{
                    display: 'inline-block',
                    padding: '4px 12px',
                    borderRadius: '6px',
                    fontSize: '15px',
                    fontWeight: 900,
                    letterSpacing: '0.06em',
                    color: primaryColor,
                    background: isInvoice ? '#ecfdf5' : '#fffbeb',
                    border: `1.5px solid ${primaryColor}`
                  }}
                >
                  {docTitle}
                </div>
                <div
                  style={{
                    fontFamily: 'monospace',
                    fontWeight: 800,
                    fontSize: '13px',
                    marginTop: '6px',
                    color: '#0f172a'
                  }}
                >
                  {docNumber}
                </div>
                <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px' }}>
                  Tanggal: <strong>{formatDateIndo(docDate)}</strong>
                </div>
                {!isInvoice ? (
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#b45309', marginTop: '2px' }}>
                    Revisi #{proforma.revisionNo || 1} • Status: {proforma.status}
                  </div>
                ) : (
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0f766e', marginTop: '2px' }}>
                    Jatuh Tempo: {formatDateIndo(invoice.dueDate)} • Status: {invoice.status}
                  </div>
                )}
              </div>
            </div>

            {/* Info Pelanggan & Detail Paket Tour */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '16px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '12px 14px',
                marginBottom: '18px'
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#64748b',
                    marginBottom: '3px'
                  }}
                >
                  Ditujukan Kepada (Customer)
                </div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a' }}>
                  {isInvoice ? invoice.customerName : proforma.customerName}
                </div>
                {!isInvoice && proforma.customerAddress && (
                  <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px' }}>
                    {proforma.customerAddress}
                  </div>
                )}
                <div
                  style={{
                    fontSize: '11px',
                    color: '#475569',
                    fontFamily: 'monospace',
                    marginTop: '4px'
                  }}
                >
                  Ref Booking:{' '}
                  <strong>
                    {isInvoice
                      ? invoice.bookingNumber || invoice.bookingId || '-'
                      : proforma.bookingNumber}
                  </strong>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#64748b',
                    marginBottom: '3px'
                  }}
                >
                  Detail Paket Tour
                </div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#1e1b4b' }}>
                  {isInvoice ? invoice.title : `${proforma.tourCode} — ${proforma.tourName}`}
                </div>
                {!isInvoice && (
                  <>
                    <div style={{ fontSize: '11px', color: '#475569', marginTop: '3px' }}>
                      Jadwal:{' '}
                      <strong>
                        {proforma.departureDate ? formatDateIndo(proforma.departureDate) : '-'}
                      </strong>{' '}
                      s/d{' '}
                      <strong>
                        {proforma.returnDate ? formatDateIndo(proforma.returnDate) : '-'}
                      </strong>
                    </div>
                    <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px' }}>
                      Jumlah Peserta: <strong>{proforma.seats} Pax</strong>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Tabel Rincian Layanan */}
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '18px' }}>
              <thead>
                <tr style={{ background: '#0f172a', color: '#ffffff' }}>
                  <th style={{ padding: '8px 10px', textAlign: 'left', fontSize: '10px', width: '36px' }}>
                    No
                  </th>
                  <th style={{ padding: '8px 10px', textAlign: 'left', fontSize: '10px' }}>
                    Deskripsi Layanan Paket Tour
                  </th>
                  <th style={{ padding: '8px 10px', textAlign: 'center', fontSize: '10px', width: '90px' }}>
                    Qty (Pax)
                  </th>
                  <th style={{ padding: '8px 10px', textAlign: 'right', fontSize: '10px', width: '140px' }}>
                    Harga / Pax
                  </th>
                  <th style={{ padding: '8px 10px', textAlign: 'right', fontSize: '10px', width: '150px' }}>
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding: '10px', borderBottom: '1px solid #e2e8f0', textAlign: 'center' }}>
                    1
                  </td>
                  <td style={{ padding: '10px', borderBottom: '1px solid #e2e8f0', fontWeight: 700, color: '#0f172a' }}>
                    {isInvoice
                      ? invoice.title
                      : `Paket Tour ${proforma.tourName} (${proforma.tourCode})`}
                  </td>
                  <td
                    style={{
                      padding: '10px',
                      borderBottom: '1px solid #e2e8f0',
                      textAlign: 'center',
                      fontFamily: 'monospace',
                      fontWeight: 700
                    }}
                  >
                    {isInvoice ? invoice.items?.[0]?.qty || 1 : proforma.seats}
                  </td>
                  <td
                    style={{
                      padding: '10px',
                      borderBottom: '1px solid #e2e8f0',
                      textAlign: 'right',
                      fontFamily: 'monospace'
                    }}
                  >
                    {formatRupiah(
                      isInvoice
                        ? invoice.items?.[0]?.unitPrice || invoice.dpp
                        : proforma.basePricePerPax
                    )}
                  </td>
                  <td
                    style={{
                      padding: '10px',
                      borderBottom: '1px solid #e2e8f0',
                      textAlign: 'right',
                      fontFamily: 'monospace',
                      fontWeight: 700
                    }}
                  >
                    {formatRupiah(initialTotalVal)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Ringkasan Pembayaran (Kiri: Rekening & Termin | Kanan: Rincian Total) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 0.85fr', gap: '18px', alignItems: 'start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Rekening Pembayaran */}
                <div
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '10px 12px'
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      color: '#334155',
                      marginBottom: '4px'
                    }}
                  >
                    Rekening Pembayaran Resmi
                  </div>
                  {selectedBank ? (
                    <div style={{ fontSize: '11.5px', lineHeight: 1.5 }}>
                      <div>
                        <strong>{selectedBank.bankName}</strong>
                        {selectedBank.branch ? ` (${selectedBank.branch})` : ''}
                      </div>
                      <div
                        style={{
                          fontFamily: 'monospace',
                          fontWeight: 800,
                          fontSize: '12.5px',
                          color: '#0f172a'
                        }}
                      >
                        No. Rek: {selectedBank.accountNumber}
                      </div>
                      <div>a.n. {selectedBank.accountHolder || company.name}</div>
                    </div>
                  ) : (
                    <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#334155' }}>
                      {proforma?.bankInfo || '-'}
                    </div>
                  )}
                </div>

                {/* Termin & Catatan */}
                {!isInvoice && (
                  <div
                    style={{
                      background: '#eef2ff',
                      border: '1px solid #c7d2fe',
                      borderRadius: '10px',
                      padding: '10px 12px',
                      fontSize: '11px'
                    }}
                  >
                    <div style={{ fontWeight: 800, color: '#312e81', marginBottom: '2px' }}>
                      Termin Pembayaran
                    </div>
                    <div style={{ color: '#334155' }}>
                      {proforma.paymentTermType === 'DP_REQUIRED'
                        ? `Syarat DP ${proforma.dpPercent}% (${formatRupiah(proforma.dpAmount)}) sebelum penerbitan Sales Invoice.`
                        : 'Sales Invoice dapat diterbitkan setelah persetujuan klien (tanpa syarat DP).'}
                    </div>
                  </div>
                )}

                <div
                  style={{
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderRadius: '10px',
                    padding: '9px 12px',
                    fontSize: '10.5px',
                    color: '#78350f'
                  }}
                >
                  <strong>Catatan:</strong>{' '}
                  {isInvoice
                    ? 'Pembayaran sebelum layanan tour selesai dicatat sebagai Kewajiban Kontrak / Pendapatan Diterima di Muka dan diakui sebagai pendapatan saat tour selesai diverifikasi.'
                    : proforma.notes}
                </div>
              </div>

              {/* Box Total */}
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  padding: '12px 14px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                  <span style={{ color: '#64748b' }}>Total Harga Awal</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                    {formatRupiah(initialTotalVal)}
                  </span>
                </div>

                {discountVal > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '3px 0',
                      color: '#be123c'
                    }}
                  >
                    <span>Diskon Disetujui</span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                      - {formatRupiah(discountVal)}
                    </span>
                  </div>
                )}

                {additionalFeeVal > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                    <span style={{ color: '#475569' }}>Biaya Tambahan</span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                      + {formatRupiah(additionalFeeVal)}
                    </span>
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '6px 0 3px',
                    marginTop: '4px',
                    borderTop: '1px solid #cbd5e1'
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#334155' }}>Subtotal / DPP</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{formatRupiah(dppVal)}</span>
                </div>

                {taxAmountVal > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                    <span style={{ color: '#64748b' }}>PPN ({taxRateVal}%)</span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                      {formatRupiah(taxAmountVal)}
                    </span>
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '8px 0 4px',
                    marginTop: '6px',
                    borderTop: '2px solid #0f172a',
                    fontSize: '13.5px',
                    fontWeight: 900,
                    color: '#0f172a'
                  }}
                >
                  <span>TOTAL TAGIHAN</span>
                  <span style={{ fontFamily: 'monospace', color: '#047857' }}>
                    {formatRupiah(grandTotalVal)}
                  </span>
                </div>

                {isInvoice && (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '3px 0',
                        color: '#047857',
                        fontSize: '11px'
                      }}
                    >
                      <span>Terbayar / Alokasi DP</span>
                      <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                        {formatRupiah(invoice.paidAmount)}
                      </span>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '3px 0',
                        color: '#be123c',
                        fontWeight: 800,
                        fontSize: '12px'
                      }}
                    >
                      <span>Sisa Piutang</span>
                      <span style={{ fontFamily: 'monospace' }}>
                        {formatRupiah(invoice.remainingAmount)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Blok Tanda Tangan & Persetujuan Klien */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '32px',
                marginTop: '28px',
                paddingTop: '14px',
                borderTop: '1px dashed #cbd5e1',
                textAlign: 'center'
              }}
            >
              <div>
                <div style={{ fontSize: '11px', color: '#475569' }}>Disetujui Oleh Klien,</div>
                <div style={{ height: '54px' }} />
                <div style={{ fontWeight: 700, borderTop: '1px solid #94a3b8', display: 'inline-block', minWidth: '170px', paddingTop: '4px' }}>
                  {isInvoice ? invoice.customerName : proforma.customerName}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: '#475569' }}>
                  Hormat Kami, {company.name || 'Finance & Commercial'}
                </div>
                {company.signatureDataUrl ? (
                  <img
                    src={company.signatureDataUrl}
                    alt="Signature"
                    style={{ height: '50px', margin: '2px auto', objectFit: 'contain' }}
                  />
                ) : (
                  <div style={{ height: '54px' }} />
                )}
                <div style={{ fontWeight: 700, borderTop: '1px solid #94a3b8', display: 'inline-block', minWidth: '170px', paddingTop: '4px' }}>
                  {company.signerName || 'Authorized Signatory'}
                </div>
                {company.signerTitle && (
                  <div style={{ fontSize: '10px', color: '#64748b' }}>{company.signerTitle}</div>
                )}
              </div>
            </div>
          </div>

          {/* Histori Penerbitan & Revisi Proforma (di luar kertas A4) */}
          {!isInvoice && proformaHistory.length > 0 && (
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs mx-auto max-w-[794px]">
              <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5 mb-2">
                <History className="w-3.5 h-3.5 text-indigo-600" />
                Histori Penerbitan & Revisi Proforma ({proformaHistory.length})
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {proformaHistory.map((h, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-[11px] bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100"
                  >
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

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
