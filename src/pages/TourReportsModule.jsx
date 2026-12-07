import React, { useState, useMemo } from 'react';
import { BarChart3, TrendingUp, AlertTriangle, Award, Users, Building2, Percent, Layers } from 'lucide-react';
import { formatRupiah } from '../lib/taxRules';
import { buildTourAnalytics } from '../lib/tourCostingService';

const REPORT_TABS = [
  { id: 'profit', label: '1. Profit per Tour Code', icon: TrendingUp },
  { id: 'bva', label: '2. Budget vs Actual', icon: Layers },
  { id: 'ranking', label: '3. Ranking Profit Tour', icon: Award },
  { id: 'loss', label: '4. Tour yang Rugi', icon: AlertTriangle },
  { id: 'vendor', label: '5. Vendor Cost Analysis', icon: Building2 },
  { id: 'hotel', label: '6. Hotel Cost / Peserta', icon: Building2 },
  { id: 'margin', label: '7. Margin per Seat', icon: Percent },
  { id: 'occupancy', label: '8. Seat Occupancy', icon: Users }
];

export default function TourReportsModule({
  tours = [],
  budgets = [],
  bookings = [],
  purchaseRequests = [],
  salesInvoices = [],
  vendorList = [],
  productList = []
}) {
  const [activeReport, setActiveReport] = useState('profit');

  const analytics = useMemo(() => {
    return buildTourAnalytics({
      tours,
      budgets,
      bookings,
      purchaseRequests,
      salesInvoices,
      vendorList,
      productList
    });
  }, [tours, budgets, bookings, purchaseRequests, salesInvoices, vendorList, productList]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-purple-50 text-purple-600 rounded-xl border border-purple-100">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-800">
              Laporan Profitabilitas & Manajerial Tour (Project Costing)
            </h2>
            <p className="text-xs text-slate-500">
              8 laporan otomatis berbasis Tour Code: Profitabilitas, Budget vs Actual, Margin per Seat, Vendor, dan Okupansi
            </p>
          </div>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-2">
        {REPORT_TABS.map(tab => {
          const Icon = tab.icon;
          const active = activeReport === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveReport(tab.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                active
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Report Content Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          {/* 1. Profit per Tour Code */}
          {activeReport === 'profit' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                  <th className="py-3 px-4">Tour Code</th>
                  <th className="py-3 px-4">Nama Tour</th>
                  <th className="py-3 px-4 text-right">Revenue</th>
                  <th className="py-3 px-4 text-right">Actual Cost</th>
                  <th className="py-3 px-4 text-right">Profit</th>
                  <th className="py-3 px-4 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.tourMetrics.map(r => (
                  <tr key={r.tourCode} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-bold text-emerald-700">{r.tourCode}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800">{r.name}</td>
                    <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.revenue)}</td>
                    <td className="py-3 px-4 text-right font-mono text-rose-700">{formatRupiah(r.actualCost)}</td>
                    <td className={`py-3 px-4 text-right font-mono font-bold ${r.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {formatRupiah(r.profit)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold">{r.marginPercent.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* 2. Budget vs Actual */}
          {activeReport === 'bva' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                  <th className="py-3 px-4">Kategori Biaya</th>
                  <th className="py-3 px-4 text-right">Budget</th>
                  <th className="py-3 px-4 text-right">Actual</th>
                  <th className="py-3 px-4 text-right">Selisih</th>
                  <th className="py-3 px-4 text-right">% Deviasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.budgetVsActual.map(r => (
                  <tr key={r.category} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-slate-800">{r.category}</td>
                    <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.budget)}</td>
                    <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.actual)}</td>
                    <td className={`py-3 px-4 text-right font-mono font-bold ${r.variance <= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {formatRupiah(r.variance)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold">{r.deviationPercent.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* 3. Ranking Profit Tour */}
          {activeReport === 'ranking' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                  <th className="py-3 px-4 text-center w-20">Peringkat</th>
                  <th className="py-3 px-4">Tour</th>
                  <th className="py-3 px-4 text-right">Profit</th>
                  <th className="py-3 px-4 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.profitRanking.map((r, i) => (
                  <tr key={r.tourCode} className="hover:bg-slate-50">
                    <td className="py-3 px-4 text-center font-extrabold text-emerald-700">#{i + 1}</td>
                    <td className="py-3 px-4 font-bold text-slate-800">{r.name} ({r.tourCode})</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">{formatRupiah(r.profit)}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold">{r.marginPercent.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* 4. Tour yang Rugi */}
          {activeReport === 'loss' && (
            analytics.lossMakingTours.length === 0 ? (
              <div className="p-8 text-center text-xs text-emerald-700 font-semibold">
                Tidak ada tour yang merugi saat ini.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                    <th className="py-3 px-4">Tour</th>
                    <th className="py-3 px-4 text-right">Budget</th>
                    <th className="py-3 px-4 text-right">Revenue</th>
                    <th className="py-3 px-4 text-right">Actual Cost</th>
                    <th className="py-3 px-4 text-right">Rugi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.lossMakingTours.map(r => (
                    <tr key={r.tourCode} className="hover:bg-rose-50/40">
                      <td className="py-3 px-4 font-bold text-slate-800">{r.name} ({r.tourCode})</td>
                      <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.budgetCost)}</td>
                      <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.revenue)}</td>
                      <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.actualCost)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-rose-700">{formatRupiah(r.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {/* 5. Vendor Cost Analysis */}
          {activeReport === 'vendor' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4 text-center">Jumlah Transaksi</th>
                  <th className="py-3 px-4 text-right">Total Biaya</th>
                  <th className="py-3 px-4 text-right">Persentase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.vendorCostAnalysis.length === 0 ? (
                  <tr><td colSpan={4} className="p-8 text-center text-slate-400">Belum ada transaksi Purchase Request dengan Tour Code.</td></tr>
                ) : (
                  analytics.vendorCostAnalysis.map(v => (
                    <tr key={v.vendorName} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-bold text-slate-800">{v.vendorName}</td>
                      <td className="py-3 px-4 text-center font-mono">{v.txCount}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold">{formatRupiah(v.totalCost)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">{v.percentage.toFixed(1)}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* 6. Hotel Cost per Peserta */}
          {activeReport === 'hotel' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                  <th className="py-3 px-4">Tour</th>
                  <th className="py-3 px-4">Hotel</th>
                  <th className="py-3 px-4 text-right">Total Biaya Hotel</th>
                  <th className="py-3 px-4 text-center">Jumlah Peserta</th>
                  <th className="py-3 px-4 text-right">Biaya / Peserta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.hotelCostRows.length === 0 ? (
                  <tr><td colSpan={5} className="p-8 text-center text-slate-400">Belum ada komponen biaya hotel pada Tour.</td></tr>
                ) : (
                  analytics.hotelCostRows.map((h, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-bold text-slate-800">{h.tourName}</td>
                      <td className="py-3 px-4 font-semibold text-slate-700">{h.hotelName}</td>
                      <td className="py-3 px-4 text-right font-mono">{formatRupiah(h.totalHotelCost)}</td>
                      <td className="py-3 px-4 text-center font-mono">{h.paxCount}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">{formatRupiah(h.costPerPax)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* 7. Margin per Seat */}
          {activeReport === 'margin' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                  <th className="py-3 px-4">Tour</th>
                  <th className="py-3 px-4 text-right">Modal / Pax</th>
                  <th className="py-3 px-4 text-right">Harga Jual / Pax</th>
                  <th className="py-3 px-4 text-right">Profit / Pax</th>
                  <th className="py-3 px-4 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.tourMetrics.map(r => (
                  <tr key={r.tourCode} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-slate-800">{r.name} ({r.tourCode})</td>
                    <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.modalPerPax)}</td>
                    <td className="py-3 px-4 text-right font-mono">{formatRupiah(r.sellingPricePerPax)}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">{formatRupiah(r.profitPerPax)}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold">{r.targetMarginPercent.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* 8. Seat Occupancy */}
          {activeReport === 'occupancy' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                  <th className="py-3 px-4">Tour</th>
                  <th className="py-3 px-4 text-center">Kuota</th>
                  <th className="py-3 px-4 text-center">Terjual</th>
                  <th className="py-3 px-4 text-center">Sisa</th>
                  <th className="py-3 px-4 text-right">Occupancy %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.tourMetrics.map(r => (
                  <tr key={r.tourCode} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-slate-800">{r.name} ({r.tourCode})</td>
                    <td className="py-3 px-4 text-center font-mono">{r.quota}</td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-emerald-700">{r.bookedSeats}</td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-amber-600">{r.availableSeats}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold">{r.occupancyPercent.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
