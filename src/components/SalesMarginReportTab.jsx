import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  Download,
  Search,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  ExternalLink
} from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import { buildSalesMarginReport } from '../lib/salesMarginService';

export default function SalesMarginReportTab({
  salesInvoices = [],
  purchaseRequests = [],
  coaList = [],
  onNavigateTab
}) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [customerFilter, setCustomerFilter] = useState('Semua');
  const [marginMode, setMarginMode] = useState('all'); // 'all' | 'with_margin' | 'no_cost' | 'loss'
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState(null);

  const report = useMemo(
    () =>
      buildSalesMarginReport({
        salesInvoices,
        purchaseRequests,
        coaList,
        startDate,
        endDate,
        categoryFilter,
        customerFilter,
        searchTerm,
        marginMode
      }),
    [salesInvoices, purchaseRequests, coaList, startDate, endDate, categoryFilter, customerFilter, searchTerm, marginMode]
  );

  const handleExportCSV = () => {
    const headers = [
      'No Invoice,Tanggal,Customer,Kategori Layanan,Keterangan,Penjualan (DPP),Total HPP Pembelian,Rincian PR Terkait,Margin (Rp),Margin (%)'
    ];
    const csvRows = report.rows.map(r => {
      const prSummary = r.costItems.map(c => `${c.prNumber}#${c.lineNo}: -${c.amount}`).join(' | ');
      return `"${r.invoiceNumber}","${r.invoiceDate}","${r.customerName}","${r.categoryLabel}","${r.title}","${r.salesAmount}","${r.totalHpp}","${prSummary}","${r.marginAmount}","${r.marginPercent}%"`;
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...csvRows].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `Laporan_Penjualan_Margin_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Total Penjualan (DPP)</div>
          <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
            {formatRupiah(report.summary.totalSales)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">{report.summary.invoiceCount} invoice aktif</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Total Pembelian / HPP</div>
          <div className="text-lg font-extrabold font-mono text-rose-700 mt-1">
            - {formatRupiah(report.summary.totalHpp)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {report.summary.withCostCount} invoice sudah ada HPP • {report.summary.noCostCount} belum ada HPP
          </div>
        </div>
        <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200 shadow-xs">
          <div className="text-[11px] font-bold text-emerald-800 uppercase">Total Margin (Laba Kotor)</div>
          <div className={`text-lg font-extrabold font-mono mt-1 ${report.summary.totalMargin >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
            {formatRupiah(report.summary.totalMargin)}
          </div>
          <div className="text-[11px] text-emerald-700 mt-0.5">Penjualan (DPP) − HPP Pembelian</div>
        </div>
        <div className="bg-indigo-50/70 p-4 rounded-xl border border-indigo-200 shadow-xs">
          <div className="text-[11px] font-bold text-indigo-800 uppercase">Rata-rata Margin (%)</div>
          <div className={`text-lg font-extrabold font-mono mt-1 flex items-center gap-1.5 ${report.summary.avgMarginPercent >= 0 ? 'text-indigo-800' : 'text-rose-700'}`}>
            {report.summary.avgMarginPercent >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
            {report.summary.avgMarginPercent.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%
          </div>
          <div className="text-[11px] text-indigo-700 mt-0.5">
            {report.summary.lossCount > 0 ? `${report.summary.lossCount} invoice margin negatif` : 'Semua invoice sehat'}
          </div>
        </div>
      </div>

      {/* Filter & Opsi Penjualan Margin */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `Semua Penjualan (${report.summary.invoiceCount})` },
              { id: 'with_margin', label: 'Opsi Penjualan Bermargin (Ada Pembelian)' },
              { id: 'no_cost', label: 'Belum Ada Pembelian (HPP = 0)' },
              { id: 'loss', label: 'Margin Negatif / Rugi' }
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMarginMode(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  marginMode === opt.id
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={report.rows.length === 0}
            className="px-3.5 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari no. invoice, tiket, customer, no. PR, atau vendor..."
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg font-semibold"
          >
            <option value="Semua">Semua Kategori Layanan</option>
            {report.categories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg font-semibold"
          >
            <option value="Semua">Semua Pelanggan</option>
            {report.customers.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              title="Dari Tanggal"
              className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px]"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              title="Sampai Tanggal"
              className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px]"
            />
          </div>
        </div>
      </div>

      {/* Margin Table per Invoice */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[11px]">
                <th className="py-3 px-4">No. Invoice &amp; Tgl</th>
                <th className="py-3 px-4">Customer &amp; Layanan</th>
                <th className="py-3 px-4 text-right">Penjualan (DPP)</th>
                <th className="py-3 px-4 text-right">Pembelian / HPP</th>
                <th className="py-3 px-4 text-right">Margin (Rp)</th>
                <th className="py-3 px-4 text-center">Margin (%)</th>
                <th className="py-3 px-4 text-center">Rincian HPP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <BarChart3 className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    Belum ada data penjualan yang sesuai filter.
                  </td>
                </tr>
              ) : (
                report.rows.map(row => {
                  const isExpanded = expandedInvoiceId === row.invoiceId;
                  return (
                    <React.Fragment key={row.invoiceId}>
                      <tr className={isExpanded ? 'bg-indigo-50/40' : 'hover:bg-slate-50'}>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900">{row.invoiceNumber}</div>
                          <div className="text-[10px] text-slate-400">{formatDateIndo(row.invoiceDate)}</div>
                        </td>
                        <td className="py-3 px-4 max-w-[260px]">
                          <div className="font-semibold text-slate-800 truncate">{row.customerName}</div>
                          <div className="text-[11px] text-slate-500 truncate">{row.title}</div>
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-semibold">
                            {row.categoryLabel}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {formatRupiah(row.salesAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                          {row.hasCost ? (
                            <div>
                              <span className="font-bold text-rose-700">- {formatRupiah(row.totalHpp)}</span>
                              <div className="text-[10px] text-slate-400">{row.costCount} pos biaya PR</div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 font-semibold">
                              <AlertCircle className="w-3 h-3" /> Belum ada PR
                            </span>
                          )}
                        </td>
                        <td className={`py-3 px-4 text-right font-mono font-extrabold whitespace-nowrap ${
                          row.marginAmount < 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}>
                          {formatRupiah(row.marginAmount)}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <span className={`inline-block px-2.5 py-0.5 rounded-full font-mono text-[11px] font-extrabold border ${
                            !row.hasCost
                              ? 'bg-slate-100 text-slate-600 border-slate-200'
                              : row.marginAmount < 0
                              ? 'bg-rose-100 text-rose-800 border-rose-200'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                          }`}>
                            {row.marginPercent.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedInvoiceId(isExpanded ? null : row.invoiceId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            {row.costCount > 0 ? `${row.costCount} Biaya` : 'Info'}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={7} className="bg-slate-50/80 px-5 py-3.5 border-b border-slate-200">
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-[11px] font-bold text-slate-700">
                                  Formula Margin {row.invoiceNumber}:{' '}
                                  <span className="font-mono text-slate-900">{formatRupiah(row.salesAmount)}</span>
                                  {row.costItems.map((c, idx) => (
                                    <span key={idx} className="font-mono text-rose-700"> − {formatRupiah(c.amount)}</span>
                                  ))}
                                  {' = '}
                                  <span className={`font-mono ${row.marginAmount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                    {formatRupiah(row.marginAmount)} ({row.marginPercent.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%)
                                  </span>
                                </div>
                                {onNavigateTab && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateTab('purchases')}
                                    className="text-[11px] font-bold text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    Input / Cek Pengajuan Pembelian
                                  </button>
                                )}
                              </div>

                              {row.costItems.length === 0 ? (
                                <div className="text-[11px] text-slate-500 italic bg-white p-2.5 rounded-lg border border-slate-200">
                                  Belum ada Pengajuan Pembelian (status Disetujui / Lunas) yang ditautkan ke invoice <strong>{row.invoiceNumber}</strong>. Tautkan melalui kolom <strong>Ref. Invoice Penjualan</strong> pada Form Pengajuan Pembelian.
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 gap-1.5">
                                  {row.costItems.map((c, idx) => (
                                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200 text-[11px]">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono font-bold text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                                          {c.prNumber} · Baris #{c.lineNo}
                                        </span>
                                        <span className="font-semibold text-slate-800">{c.description}</span>
                                        <span className="text-slate-400">•</span>
                                        <span className="text-slate-600">{c.vendorName}</span>
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                          {c.prStatus}
                                        </span>
                                      </div>
                                      <span className="font-mono font-bold text-rose-700">
                                        - {formatRupiah(c.amount)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
