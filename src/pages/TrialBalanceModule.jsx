import React, { useState, useMemo } from 'react';
import {
  Scale,
  Download,
  Printer,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  ArrowDownLeft,
  ArrowUpRight,
  Search
} from 'lucide-react';
import { formatRupiah } from '../lib/taxRules';
import { buildTrialBalance } from '../lib/accountingService';

const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export default function TrialBalanceModule({
  coaList = [],
  journalEntries = [],
  onDrillDownLedger
}) {
  const now = new Date();
  const [periodMode, setPeriodMode] = useState('monthly'); // 'monthly' | 'quarterly' | 'yearly' | 'custom'
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [quarter, setQuarter] = useState(Math.ceil((now.getMonth() + 1) / 3));
  const [customStart, setCustomStart] = useState(`${now.getFullYear()}-01-01`);
  const [customEnd, setCustomEnd] = useState(`${now.getFullYear()}-12-31`);
  const [hideZeroRows, setHideZeroRows] = useState(false);
  const [searchAccount, setSearchAccount] = useState('');

  const { startDate, endDate, periodLabel } = useMemo(() => {
    if (periodMode === 'monthly') {
      const mm = String(month).padStart(2, '0');
      const lastDay = new Date(year, month, 0).getDate();
      return {
        startDate: `${year}-${mm}-01`,
        endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
        periodLabel: `Bulan ${MONTHS[month - 1]} ${year}`
      };
    }
    if (periodMode === 'quarterly') {
      const startM = (quarter - 1) * 3 + 1;
      const endM = quarter * 3;
      const lastDay = new Date(year, endM, 0).getDate();
      return {
        startDate: `${year}-${String(startM).padStart(2, '0')}-01`,
        endDate: `${year}-${String(endM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
        periodLabel: `Triwulan Q${quarter} ${year}`
      };
    }
    if (periodMode === 'yearly') {
      return {
        startDate: `${year}-01-01`,
        endDate: `${year}-12-31`,
        periodLabel: `Tahun Buku ${year}`
      };
    }
    return {
      startDate: customStart,
      endDate: customEnd,
      periodLabel: `${customStart} s/d ${customEnd}`
    };
  }, [periodMode, year, month, quarter, customStart, customEnd]);

  const tb = useMemo(
    () => buildTrialBalance({ coaList, journalEntries, startDate, endDate }),
    [coaList, journalEntries, startDate, endDate]
  );

  const displayedRows = useMemo(() => {
    const q = searchAccount.trim().toLowerCase();
    return tb.rows.filter(r => {
      if (hideZeroRows && !r.hasActivity) return false;
      if (!q) return true;
      return `${r.code} ${r.name}`.toLowerCase().includes(q);
    });
  }, [tb.rows, hideZeroRows, searchAccount]);

  const handleExportCSV = () => {
    const headers = ['Kode Akun,Nama Akun,Saldo Awal Debit,Saldo Awal Kredit,Mutasi Debit,Mutasi Kredit,Saldo Akhir Debit,Saldo Akhir Kredit'];
    const rows = displayedRows.map(r =>
      `"${r.code}","${r.name}","${r.openDebit}","${r.openCredit}","${r.mutDebit}","${r.mutCredit}","${r.endDebit}","${r.endCredit}"`
    );
    const totalRow = `"TOTAL","","${tb.totals.openDebit}","${tb.totals.openCredit}","${tb.totals.mutDebit}","${tb.totals.mutCredit}","${tb.totals.endDebit}","${tb.totals.endCredit}"`;
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...rows, totalRow].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `Neraca_Saldo_${startDate}_sd_${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs no-print">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-teal-50 text-teal-700 rounded-xl">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">Neraca Saldo (Trial Balance)</h2>
            <p className="text-xs text-slate-500">
              Ikhtisar keseimbangan saldo awal, mutasi, dan saldo akhir seluruh akun Buku Besar • {periodLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCSV}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor Excel (CSV)
          </button>
          <button
            onClick={() => window.print()}
            className="px-4 py-2 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 rounded-xl shadow-sm transition flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak / PDF
          </button>
        </div>
      </div>

      {/* Period Controls */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-slate-100 p-1 rounded-xl">
            {[
              { id: 'monthly', label: 'Bulanan' },
              { id: 'quarterly', label: 'Triwulanan' },
              { id: 'yearly', label: 'Tahunan' },
              { id: 'custom', label: 'Kustom' }
            ].map(m => (
              <button
                key={m.id}
                onClick={() => setPeriodMode(m.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                  periodMode === m.id ? 'bg-white text-teal-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {periodMode !== 'custom' && (
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-20 px-2.5 py-1.5 text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-lg"
            />
          )}

          {periodMode === 'monthly' && (
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
            >
              {MONTHS.map((mName, idx) => (
                <option key={idx + 1} value={idx + 1}>{mName}</option>
              ))}
            </select>
          )}

          {periodMode === 'quarterly' && (
            <select
              value={quarter}
              onChange={(e) => setQuarter(Number(e.target.value))}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
            >
              <option value={1}>Q1 (Jan - Mar)</option>
              <option value={2}>Q2 (Apr - Jun)</option>
              <option value={3}>Q3 (Jul - Sep)</option>
              <option value={4}>Q4 (Okt - Des)</option>
            </select>
          )}

          {periodMode === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchAccount}
              onChange={(e) => setSearchAccount(e.target.value)}
              placeholder="Cari kode / nama akun..."
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 w-48"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={hideZeroRows}
              onChange={(e) => setHideZeroRows(e.target.checked)}
              className="rounded border-slate-300 text-teal-600"
            />
            <span>Sembunyikan akun bersaldo 0</span>
          </label>
        </div>
      </div>

      {/* 3 Executive Summary Cards (Stripe & Xero Inspired) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Saldo Akhir Debit
            </span>
            <div className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-1.5">
              {formatRupiah(tb.totals.endDebit)}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-medium">
              Mutasi Debit: <span className="font-mono text-slate-600">{formatRupiah(tb.totals.mutDebit)}</span>
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-100">
            <ArrowDownLeft className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Saldo Akhir Kredit
            </span>
            <div className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-1.5">
              {formatRupiah(tb.totals.endCredit)}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-medium">
              Mutasi Kredit: <span className="font-mono text-slate-600">{formatRupiah(tb.totals.mutCredit)}</span>
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100">
            <ArrowUpRight className="w-4 h-4" />
          </div>
        </div>

        <div className={`rounded-2xl border p-5 shadow-xs flex items-start justify-between gap-3 ${
          tb.isBalanced ? 'bg-white border-emerald-200' : 'bg-rose-50 border-rose-300'
        }`}>
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Status Keseimbangan
            </span>
            <div className="mt-2">
              {tb.isBalanced ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold border border-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  SEIMBANG — Siap Closing
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-100 text-rose-800 text-xs font-extrabold border border-rose-200">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  TIDAK SEIMBANG
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5 font-medium">
              {tb.isBalanced
                ? `Selisih Debit & Kredit: ${formatRupiah(0)} • ${displayedRows.length} akun`
                : `Selisih ${formatRupiah(tb.diffEnd)} — Closing Diblokir`}
            </p>
          </div>
          <div className={`p-2.5 rounded-xl border ${
            tb.isBalanced ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-rose-100 text-rose-700 border-rose-200'
          }`}>
            <Scale className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Diagnostic Alert Banner (Hanya tampil jika TIDAK SEIMBANG) */}
      {!tb.isBalanced && (
        <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl space-y-2 text-xs text-rose-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-extrabold">
              <ShieldAlert className="w-5 h-5 text-rose-600 flex-shrink-0" />
              <span>
                PERINGATAN AKUNTANSI: Neraca Saldo TIDAK SEIMBANG pada {periodLabel} (Selisih: {formatRupiah(tb.diffEnd)}). Proses Closing DIBLOKIR!
              </span>
            </div>
          </div>
          {Math.abs(tb.openDiff || 0) >= 0.01 && (
            <div className="pl-7 text-[11px] text-rose-800">
              • <strong>Saldo Awal COA tidak seimbang</strong> (Debit: {formatRupiah(tb.totals.openDebit)} vs Kredit: {formatRupiah(tb.totals.openCredit)}, Selisih: {formatRupiah(Math.abs(tb.openDiff))}). Periksa saldo awal di Modul COA atau jurnal periode sebelumnya.
            </div>
          )}
          {Math.abs(tb.mutDiff || 0) >= 0.01 && (
            <div className="pl-7 text-[11px] text-rose-800">
              • <strong>Mutasi Periode tidak seimbang</strong> (Debit: {formatRupiah(tb.totals.mutDebit)} vs Kredit: {formatRupiah(tb.totals.mutCredit)}, Selisih: {formatRupiah(Math.abs(tb.mutDiff))}).
            </div>
          )}
          {tb.orphanLines && tb.orphanLines.length > 0 && (
            <div className="pl-7 text-[11px] text-rose-800 space-y-1">
              <div className="font-bold">
                • Ditemukan {tb.orphanLines.length} baris jurnal dengan kode COA yang tidak terdaftar di Master COA saat ini:
              </div>
              <ul className="list-disc pl-5 space-y-0.5 font-mono text-[10px]">
                {tb.orphanLines.slice(0, 8).map((ol, i) => (
                  <li key={i}>
                    {ol.entryNumber} ({ol.entryDate}) → Kode COA <strong>{ol.accountCode}</strong> ({ol.accountName}) — Debit {formatRupiah(ol.debit)} / Kredit {formatRupiah(ol.credit)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {tb.unbalancedJournals.length > 0 && (
            <div className="pl-7 text-[11px] text-rose-800">
              • Jurnal terdeteksi tidak seimbang:{' '}
              {tb.unbalancedJournals.map(j => j.entryNumber).join(', ')}
            </div>
          )}
        </div>
      )}

      {/* Trial Balance 8-Column Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                <th rowSpan={2} className="py-3 px-3 border-r border-slate-700 bg-slate-900 sticky top-0 z-20">Kode</th>
                <th rowSpan={2} className="py-3 px-3 border-r border-slate-700 bg-slate-900 sticky top-0 z-20">Nama Akun</th>
                <th colSpan={2} className="py-2 px-3 text-center border-b border-r border-slate-700 bg-slate-900 sticky top-0 z-20">Saldo Awal</th>
                <th colSpan={2} className="py-2 px-3 text-center border-b border-r border-slate-700 bg-slate-900 sticky top-0 z-20">Mutasi</th>
                <th colSpan={2} className="py-2 px-3 text-center border-b border-slate-700 bg-slate-900 sticky top-0 z-20">Saldo Akhir</th>
              </tr>
              <tr className="bg-slate-900 text-slate-200 text-[10px] uppercase tracking-wider">
                <th className="py-2 px-3 text-right border-r border-slate-700 bg-slate-900 sticky top-[33px] z-20">Debit</th>
                <th className="py-2 px-3 text-right border-r border-slate-700 bg-slate-900 sticky top-[33px] z-20">Kredit</th>
                <th className="py-2 px-3 text-right border-r border-slate-700 bg-slate-900 sticky top-[33px] z-20">Debit</th>
                <th className="py-2 px-3 text-right border-r border-slate-700 bg-slate-900 sticky top-[33px] z-20">Kredit</th>
                <th className="py-2 px-3 text-right border-r border-slate-700 bg-slate-900 sticky top-[33px] z-20 text-emerald-300">Debit</th>
                <th className="py-2 px-3 text-right bg-slate-900 sticky top-[33px] z-20 text-emerald-300">Kredit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedRows.map(row => (
                <tr
                  key={row.code}
                  onClick={() => onDrillDownLedger?.(row.code, startDate, endDate)}
                  className="hover:bg-slate-50/90 transition cursor-pointer group"
                  title="Klik untuk membuka Buku Besar akun ini"
                >
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-mono text-[11px] font-bold text-slate-700">
                      {row.code}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-medium text-slate-800">
                    <div className="flex items-center gap-1.5">
                      <span className={row.hasActivity ? 'font-semibold text-slate-900' : 'text-slate-600'}>{row.name}</span>
                      <ExternalLink className="w-3 h-3 text-teal-600 opacity-0 group-hover:opacity-100 transition no-print flex-shrink-0" />
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.openDebit > 0 ? <span className="text-slate-700">{formatRupiah(row.openDebit)}</span> : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.openCredit > 0 ? <span className="text-slate-700">{formatRupiah(row.openCredit)}</span> : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.mutDebit > 0 ? <span className="text-blue-700 font-medium">{formatRupiah(row.mutDebit)}</span> : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.mutCredit > 0 ? <span className="text-emerald-700 font-medium">{formatRupiah(row.mutCredit)}</span> : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums bg-slate-50/40">
                    {row.endDebit > 0 ? <span className="font-bold text-slate-900">{formatRupiah(row.endDebit)}</span> : <span className="text-slate-300">–</span>}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums bg-slate-50/40">
                    {row.endCredit > 0 ? <span className="font-bold text-slate-900">{formatRupiah(row.endCredit)}</span> : <span className="text-slate-300">–</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 z-10">
              <tr className="bg-slate-100 text-slate-900 font-extrabold text-[11px] border-t-2 border-slate-300 shadow-[0_-2px_8px_rgba(15,23,42,0.06)]">
                <td colSpan={2} className="py-3 px-3 uppercase tracking-wider bg-slate-100">TOTAL NERACA SALDO</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums bg-slate-100">{formatRupiah(tb.totals.openDebit)}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums bg-slate-100">{formatRupiah(tb.totals.openCredit)}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-800 bg-slate-100">{formatRupiah(tb.totals.mutDebit)}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-800 bg-slate-100">{formatRupiah(tb.totals.mutCredit)}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums bg-slate-100">
                  <span className="inline-block pb-0.5 border-b-4 border-double border-slate-800">{formatRupiah(tb.totals.endDebit)}</span>
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums bg-slate-100">
                  <span className="inline-block pb-0.5 border-b-4 border-double border-slate-800">{formatRupiah(tb.totals.endCredit)}</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}

