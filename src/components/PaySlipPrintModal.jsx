import React from 'react';
import { X, Printer, Building2, UserCheck, ShieldCheck } from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import { loadInvoiceTemplateSettings } from '../lib/invoiceTemplateService';

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export default function PaySlipPrintModal({ isOpen, onClose, slip, payrollRun, employee }) {
  if (!isOpen || !slip) return null;

  const company = loadInvoiceTemplateSettings().company || {};
  const monthLabel = MONTH_NAMES[(Number(payrollRun?.periodMonth || 1) - 1)] || '';
  const periodText = `${monthLabel} ${payrollRun?.periodYear || new Date().getFullYear()}`;

  const totalAdditions =
    (Number(slip.baseSalary) || 0) +
    (Number(slip.allowances) || 0) +
    (Number(slip.overtimeBonus) || 0) +
    (Number(slip.otherAdditions) || 0) +
    (Number(slip.bpjsAllowance) || 0) +
    (Number(slip.taxAllowance) || 0);

  const pphDeducted = slip.taxMethod === 'Gross' ? (Number(slip.pph21Amount) || 0) : 0;
  const bpjsDeducted = slip.bpjsBorneByCompany
    ? 0
    : (Number(slip.bpjsKesEmp) || 0) + (Number(slip.bpjsJhtEmp) || 0) + (Number(slip.bpjsJpEmp) || 0);
  const totalDeductions =
    bpjsDeducted +
    pphDeducted +
    (Number(slip.loanDeduction) || 0) +
    (Number(slip.otherDeductions) || 0);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200 overflow-hidden my-6">
        {/* Control Bar */}
        <div className="no-print bg-slate-900 px-6 py-3.5 text-white flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-bold uppercase tracking-wider text-emerald-400">Slip Gaji Karyawan</span>
            <span className="text-slate-400">•</span>
            <span className="font-mono">{payrollRun?.payrollNumber || 'DRAFT'}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-slate-700 rounded-lg text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Slip */}
        <div className="p-8 space-y-6 text-xs text-slate-800">
          {/* Header Perusahaan */}
          <div className="flex justify-between items-start border-b-2 border-slate-800 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Building2 className="w-5 h-5 text-emerald-700" />
                <span>{company.name || 'PT Perusahaan Indonesia'}</span>
              </div>
              <p className="text-[11px] text-slate-500 max-w-sm">{company.address || '-'}</p>
              <p className="text-[11px] text-slate-500">{company.phone || ''} {company.email ? `• ${company.email}` : ''}</p>
            </div>
            <div className="text-right">
              <div className="text-lg font-extrabold tracking-tight text-slate-900">SLIP GAJI</div>
              <div className="text-xs font-semibold text-emerald-700">Periode: {periodText}</div>
              <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                {payrollRun?.payrollDate ? formatDateIndo(payrollRun.payrollDate) : ''}
              </div>
            </div>
          </div>

          {/* Info Karyawan */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div>
              <span className="text-[10px] text-slate-500 block">Nama Karyawan</span>
              <span className="font-bold text-slate-900">{slip.employeeName}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block">ID / Kode Karyawan</span>
              <span className="font-mono font-semibold">{slip.employeeCode || '-'}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block">Departemen / Jabatan</span>
              <span className="font-semibold">{slip.department || '-'} {slip.position ? `(${slip.position})` : ''}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block">Status PTKP / Metode PPh 21</span>
              <span className="font-semibold">{slip.ptkpStatus} • {slip.taxMethod}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block">NPWP / NIK</span>
              <span className="font-mono">{employee?.npwp || employee?.nik || '-'}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block">Rekening Transfer</span>
              <span className="font-semibold">
                {employee?.bankName ? `${employee.bankName} ${employee.bankAccount || ''}` : '-'}
              </span>
            </div>
          </div>

          {/* Rincian Penerimaan & Potongan */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Penerimaan */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 font-bold text-emerald-900 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5" /> PENERIMAAN
              </div>
              <div className="p-4 space-y-2">
                <div className="flex justify-between"><span>Gaji Pokok</span><span className="font-mono font-semibold">{formatRupiah(slip.baseSalary)}</span></div>
                <div className="flex justify-between"><span>Tunjangan Tetap</span><span className="font-mono font-semibold">{formatRupiah(slip.allowances)}</span></div>
                <div className="flex justify-between"><span>Lembur &amp; Bonus</span><span className="font-mono font-semibold">{formatRupiah(slip.overtimeBonus)}</span></div>
                <div className="flex justify-between"><span>Penambahan Lainnya</span><span className="font-mono font-semibold">{formatRupiah(slip.otherAdditions)}</span></div>
                {Number(slip.bpjsAllowance) > 0 && (
                  <div className="flex justify-between text-indigo-700"><span>Tunjangan BPJS (Ditanggung Prsh)</span><span className="font-mono font-semibold">{formatRupiah(slip.bpjsAllowance)}</span></div>
                )}
                {Number(slip.taxAllowance) > 0 && (
                  <div className="flex justify-between text-indigo-700"><span>Tunjangan PPh 21 ({slip.taxMethod})</span><span className="font-mono font-semibold">{formatRupiah(slip.taxAllowance)}</span></div>
                )}
                <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                  <span>Total Penerimaan</span>
                  <span className="font-mono">{formatRupiah(totalAdditions)}</span>
                </div>
              </div>
            </div>

            {/* Potongan */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 font-bold text-rose-900 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" /> POTONGAN &amp; PAJAK
              </div>
              <div className="p-4 space-y-2">
                <div className="flex justify-between"><span>BPJS Kesehatan (1%)</span><span className="font-mono text-rose-700">{slip.bpjsBorneByCompany ? `${formatRupiah(slip.bpjsKesEmp)} (Ditanggung)` : formatRupiah(slip.bpjsKesEmp)}</span></div>
                <div className="flex justify-between"><span>BPJS TK - JHT (2%)</span><span className="font-mono text-rose-700">{slip.bpjsBorneByCompany ? `${formatRupiah(slip.bpjsJhtEmp)} (Ditanggung)` : formatRupiah(slip.bpjsJhtEmp)}</span></div>
                <div className="flex justify-between"><span>BPJS TK - JP (1%)</span><span className="font-mono text-rose-700">{slip.bpjsBorneByCompany ? `${formatRupiah(slip.bpjsJpEmp)} (Ditanggung)` : formatRupiah(slip.bpjsJpEmp)}</span></div>
                <div className="flex justify-between">
                  <span>PPh 21 {slip.pph21Category ? `(${slip.pph21Category})` : ''}</span>
                  <span className="font-mono text-rose-700">
                    {slip.taxMethod === 'Gross' ? formatRupiah(slip.pph21Amount) : `${formatRupiah(slip.pph21Amount)} (Ditanggung)`}
                  </span>
                </div>
                <div className="flex justify-between"><span>Cicilan Pinjaman / Kasbon</span><span className="font-mono text-rose-700">{formatRupiah(slip.loanDeduction)}</span></div>
                <div className="flex justify-between"><span>Pengurangan Lainnya</span><span className="font-mono text-rose-700">{formatRupiah(slip.otherDeductions)}</span></div>
                <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-rose-900">
                  <span>Total Potongan</span>
                  <span className="font-mono">{formatRupiah(totalDeductions)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Net Pay / Take Home Pay */}
          <div className="p-4 rounded-xl bg-emerald-700 text-white flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-emerald-100 font-semibold">Gaji Bersih Diterima (Take Home Pay)</div>
              <div className="text-[10px] text-emerald-200 mt-0.5">
                Iuran BPJS Perusahaan (tidak memotong gaji): Kes {formatRupiah(slip.bpjsKesCompany)} • JHT {formatRupiah(slip.bpjsJhtCompany)} • JP {formatRupiah(slip.bpjsJpCompany)} • JKK/JKM {formatRupiah((Number(slip.bpjsJkk) || 0) + (Number(slip.bpjsJkm) || 0))}
              </div>
            </div>
            <div className="text-xl font-extrabold font-mono">{formatRupiah(slip.netPay)}</div>
          </div>

          {/* Tanda Tangan */}
          <div className="grid grid-cols-2 gap-8 pt-6 text-center text-xs">
            <div>
              <div className="text-slate-500 mb-14">Disetujui Oleh (HR / Finance),</div>
              <div className="font-bold border-t border-slate-300 pt-1 mx-8">Finance &amp; HRD</div>
            </div>
            <div>
              <div className="text-slate-500 mb-14">Diterima Oleh (Karyawan),</div>
              <div className="font-bold border-t border-slate-300 pt-1 mx-8">{slip.employeeName}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

