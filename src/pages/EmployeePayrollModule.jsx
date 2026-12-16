import React, { useState, useMemo, useEffect } from 'react';
import {
  Users,
  Plus,
  Edit2,
  Trash2,
  Calculator,
  FileText,
  CreditCard,
  ShieldCheck,
  Settings,
  CheckCircle2,
  Ban,
  Printer,
  X
} from 'lucide-react';
import { formatRupiah, formatDateIndo } from '../lib/taxRules';
import { useAuth } from '../lib/authContext';
import {
  PTKP_MAP,
  DEFAULT_PAYROLL_SETTINGS,
  calculateEmployeePayrollSlip,
  calculateEmployeeTenure,
  isEmployeeEligibleForPayrollPeriod,
  buildSeparatedPayrollJournals
} from '../lib/payrollService';
import { filterCashBankAccounts } from '../lib/paymentService';
import {
  saveEmployee,
  deleteEmployee,
  createAndDisburseEmployeeLoan,
  postPayrollRun,
  voidPayrollRun,
  savePayrollSettings
} from '../lib/databaseService';
import PaySlipPrintModal from '../components/PaySlipPrintModal';

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export default function EmployeePayrollModule({
  employees = [],
  employeeLoans = [],
  payrollRuns = [],
  payrollSettings = DEFAULT_PAYROLL_SETTINGS,
  coaList = [],
  onRefresh,
  onNavigateTab,
  showToast
}) {
  const { currentUser } = useAuth();
  const [subTab, setSubTab] = useState('employees'); // 'employees' | 'payroll' | 'loans' | 'bpjs-pph21' | 'settings'
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Employee Modal State
  const [isEmpModalOpen, setIsEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState(null);
  const [empForm, setEmpForm] = useState({
    employeeCode: '',
    fullName: '',
    nik: '',
    npwp: '',
    ptkpStatus: 'TK/0',
    department: 'Operations',
    position: '',
    joinDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    employmentStatus: 'Tetap',
    bankName: '',
    bankAccount: '',
    bankAccountHolder: '',
    baseSalary: 0,
    fixedAllowances: [{ name: 'Tunjangan Transport & Makan', amount: 0 }],
    taxMethod: 'Gross',
    bpjsBorneByCompany: false,
    ikutBpjsKes: true,
    ikutBpjsTk: true,
    ikutJp: true,
    isActive: true
  });

  // Payroll Period & Adjustments State
  const now = new Date();
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [payrollDate, setPayrollDate] = useState(() => now.toISOString().slice(0, 10));
  const [payrollNotes, setPayrollNotes] = useState('');
  const [adjustments, setAdjustments] = useState({}); // { [empId]: { overtimeBonus, otherAdditions, otherDeductions, loanOverride } }
  const [excludedEmpIds, setExcludedEmpIds] = useState([]); // ID karyawan yang di-uncheck pada periode berjalan
  const [selectedRunDetail, setSelectedRunDetail] = useState(null);
  const [slipModal, setSlipModal] = useState(null); // { slip, run }

  // Saat bulan/tahun periode berubah, reset uncheck agar semua karyawan layak kembali tercentang otomatis
  useEffect(() => {
    setExcludedEmpIds([]);
  }, [periodMonth, periodYear]);

  // Loan Modal State
  const [isLoanModalOpen, setIsLoanModalOpen] = useState(false);
  const [loanForm, setLoanForm] = useState({
    employeeId: '',
    loanDate: now.toISOString().slice(0, 10),
    principalAmount: 0,
    tenorMonths: 3,
    cashAccountCode: '1-1002',
    notes: ''
  });

  // Settings State
  const [cfgForm, setCfgForm] = useState(payrollSettings || DEFAULT_PAYROLL_SETTINGS);
  useEffect(() => {
    if (payrollSettings) setCfgForm(payrollSettings);
  }, [payrollSettings]);

  const cashBankAccounts = useMemo(
    () => filterCashBankAccounts(coaList),
    [coaList]
  );

  const activeEmployees = useMemo(() => (employees || []).filter(e => e.isActive !== false), [employees]);
  const eligibleEmployees = useMemo(
    () => (employees || []).filter(e => isEmployeeEligibleForPayrollPeriod(e, periodMonth, periodYear)),
    [employees, periodMonth, periodYear]
  );
  const activeLoans = useMemo(() => (employeeLoans || []).filter(l => l.status === 'Active' && Number(l.remainingAmount) > 0), [employeeLoans]);

  // Hitung akumulasi YTD Jan-Nov jika periode = Desember (12)
  const getYtdSummary = (empId) => {
    if (Number(periodMonth) !== 12) return null;
    const janNovRuns = (payrollRuns || []).filter(
      r => r.status === 'Posted' && Number(r.periodYear) === Number(periodYear) && Number(r.periodMonth) < 12
    );
    let grossJanNov = 0;
    let bpjsEmpRetJanNov = 0;
    let pph21JanNov = 0;
    let monthsWorked = 1;
    janNovRuns.forEach(r => {
      const it = (r.items || []).find(i => i.employeeId === empId);
      if (it) {
        monthsWorked += 1;
        grossJanNov += Number(it.grossIncome) || 0;
        bpjsEmpRetJanNov += (Number(it.bpjsJhtEmp) || 0) + (Number(it.bpjsJpEmp) || 0);
        pph21JanNov += Number(it.pph21Amount) || 0;
      }
    });
    return { grossJanNov, bpjsEmpRetJanNov, pph21JanNov, monthsWorked };
  };

  // Hitung draft slip gaji semua karyawan yang layak berdasarkan masa kerja pada periode terpilih
  const draftPayrollSlips = useMemo(() => {
    return eligibleEmployees.map(emp => {
      const adj = adjustments[emp.id] || {};
      const empLoans = activeLoans.filter(l => l.employeeId === emp.id);
      const defaultLoanDed = empLoans.reduce(
        (s, l) => s + Math.min(Number(l.remainingAmount) || 0, Number(l.monthlyInstallment) || 0),
        0
      );
      const loanDed = adj.loanOverride !== undefined ? Number(adj.loanOverride) : defaultLoanDed;

      return calculateEmployeePayrollSlip({
        employee: emp,
        periodMonth,
        overtimeBonus: adj.overtimeBonus || 0,
        otherAdditions: adj.otherAdditions || 0,
        otherDeductions: adj.otherDeductions || 0,
        loanDeduction: Math.min(loanDed, empLoans.reduce((s, l) => s + (Number(l.remainingAmount) || 0), 0) || loanDed),
        ytdSummary: getYtdSummary(emp.id),
        settings: cfgForm
      });
    });
  }, [eligibleEmployees, adjustments, activeLoans, periodMonth, periodYear, payrollRuns, cfgForm]);

  const selectedPayrollSlips = useMemo(
    () => draftPayrollSlips.filter(s => !excludedEmpIds.includes(s.employeeId)),
    [draftPayrollSlips, excludedEmpIds]
  );

  const allEligibleSelected = draftPayrollSlips.length > 0 && selectedPayrollSlips.length === draftPayrollSlips.length;

  const toggleSelectAllPayroll = () => {
    if (allEligibleSelected) {
      setExcludedEmpIds(draftPayrollSlips.map(s => s.employeeId));
    } else {
      setExcludedEmpIds([]);
    }
  };

  const toggleSelectEmployeePayroll = (empId) => {
    setExcludedEmpIds(prev =>
      prev.includes(empId) ? prev.filter(id => id !== empId) : [...prev, empId]
    );
  };

  const draftTotals = useMemo(() => ({
    gross: selectedPayrollSlips.reduce((s, x) => s + x.grossIncome, 0),
    bpjsCo: selectedPayrollSlips.reduce((s, x) => s + x.totalBpjsCompany, 0),
    bpjsEmp: selectedPayrollSlips.reduce((s, x) => s + x.totalBpjsEmp, 0),
    pph21: selectedPayrollSlips.reduce((s, x) => s + x.pph21Amount, 0),
    loan: selectedPayrollSlips.reduce((s, x) => s + x.loanDeduction, 0),
    net: selectedPayrollSlips.reduce((s, x) => s + x.netPay, 0)
  }), [selectedPayrollSlips]);

  const plannedJournalsPreview = useMemo(() => {
    if (selectedPayrollSlips.length === 0) return [];
    const periodLabel = `${String(periodMonth).padStart(2, '0')}/${periodYear}`;
    return buildSeparatedPayrollJournals({
      payrollNumber: `PAYROLL-${periodYear}${String(periodMonth).padStart(2, '0')}`,
      periodLabel,
      items: selectedPayrollSlips,
      coaList,
      settings: cfgForm
    });
  }, [selectedPayrollSlips, periodMonth, periodYear, coaList, cfgForm]);

  // Handlers Karyawan
  const handleOpenNewEmp = () => {
    setEditingEmp(null);
    setEmpForm({
      employeeCode: `EMP-${String((employees?.length || 0) + 1).padStart(3, '0')}`,
      fullName: '',
      nik: '',
      npwp: '',
      ptkpStatus: 'TK/0',
      department: 'Operations',
      position: '',
      joinDate: new Date().toISOString().slice(0, 10),
      endDate: '',
      employmentStatus: 'Tetap',
      bankName: '',
      bankAccount: '',
      bankAccountHolder: '',
      baseSalary: 0,
      fixedAllowances: [{ name: 'Tunjangan Transport & Makan', amount: 0 }],
      taxMethod: cfgForm?.defaultTaxMethod || 'Gross',
      bpjsBorneByCompany: Boolean(cfgForm?.bpjsBorneByCompany),
      ikutBpjsKes: true,
      ikutBpjsTk: true,
      ikutJp: true,
      isActive: true
    });
    setIsEmpModalOpen(true);
  };

  const handleOpenEditEmp = (emp) => {
    setEditingEmp(emp);
    setEmpForm({
      ...emp,
      joinDate: emp.joinDate || '',
      endDate: emp.endDate || '',
      employmentStatus: emp.employmentStatus || 'Tetap',
      fixedAllowances: Array.isArray(emp.fixedAllowances) && emp.fixedAllowances.length > 0
        ? emp.fixedAllowances
        : [{ name: 'Tunjangan Tetap', amount: 0 }]
    });
    setIsEmpModalOpen(true);
  };

  const handleSaveEmployee = async (e) => {
    e.preventDefault();
    if (!empForm.fullName.trim() || !empForm.employeeCode.trim()) {
      alert('Kode dan Nama Karyawan wajib diisi.');
      return;
    }
    const dup = (employees || []).find(
      x => x.employeeCode.toLowerCase() === empForm.employeeCode.trim().toLowerCase() && x.id !== editingEmp?.id
    );
    if (dup) {
      alert(`Kode karyawan "${empForm.employeeCode}" sudah digunakan.`);
      return;
    }
    setIsSubmitting(true);
    try {
      await saveEmployee({
        ...empForm,
        id: editingEmp?.id,
        employeeCode: empForm.employeeCode.trim(),
        fullName: empForm.fullName.trim()
      });
      showToast?.(`Data karyawan ${empForm.fullName} berhasil disimpan.`, 'success');
      setIsEmpModalOpen(false);
      await onRefresh?.();
    } catch (err) {
      showToast?.(err.message || 'Gagal menyimpan karyawan', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteEmp = async (emp) => {
    if (!window.confirm(`Hapus data karyawan ${emp.fullName} (${emp.employeeCode})?`)) return;
    await deleteEmployee(emp.id);
    showToast?.(`Karyawan ${emp.fullName} dihapus.`, 'success');
    await onRefresh?.();
  };

  // Handler Posting Payroll
  const handlePostPayroll = async () => {
    if (selectedPayrollSlips.length === 0) {
      alert('Pilih minimal 1 karyawan yang dicentang untuk diposting pada periode ini.');
      return;
    }
    const periodLabel = `${MONTH_NAMES[periodMonth - 1]} ${periodYear}`;
    const journalSummaryText = plannedJournalsPreview
      .map((j, i) => `   ${i + 1}. ${j.title}`)
      .join('\n');

    if (!window.confirm(`Posting Penggajian Periode ${periodLabel} untuk ${selectedPayrollSlips.length} karyawan terpilih?\n\nTotal Gaji Bersih (Take Home Pay): ${formatRupiah(draftTotals.net)}\nTotal BPJS (Prsh + Kry): ${formatRupiah(draftTotals.bpjsCo + draftTotals.bpjsEmp)}\nTotal PPh 21: ${formatRupiah(draftTotals.pph21)}\n\nSistem otomatis akan:\n• Membentuk ${plannedJournalsPreview.length} Jurnal terpisah di Jurnal Umum:\n${journalSummaryText}\n• Membuat Pengajuan Pembelian (Disetujui - Belum Dibayar) sebesar ${formatRupiah(draftTotals.net)}\n• Memotong saldo pinjaman karyawan aktif.`)) {
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await postPayrollRun({
        periodMonth,
        periodYear,
        payrollDate,
        items: selectedPayrollSlips,
        notes: payrollNotes,
        currentUser,
        coaList,
        settings: cfgForm
      });
      const jNums = (res.journals || [res.journal]).filter(Boolean).map(j => j.entryNumber).join(', ');
      showToast?.(
        `Payroll ${res.payrollRun.payrollNumber} berhasil diposting! ${res.journals?.length || 1} Jurnal (${jNums}) & Pengajuan ${res.purchaseRequest.requestNumber} otomatis dibuat.`,
        'success'
      );
      setAdjustments({});
      setExcludedEmpIds([]);
      setPayrollNotes('');
      await onRefresh?.();
    } catch (err) {
      showToast?.(err.message || 'Gagal memposting payroll', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVoidPayroll = async (run) => {
    const reason = window.prompt(`Masukkan alasan pembatalan (Void) Payroll ${run.payrollNumber}:`);
    if (!reason || !reason.trim()) return;
    setIsSubmitting(true);
    try {
      await voidPayrollRun(run, reason.trim(), currentUser);
      showToast?.(`Payroll ${run.payrollNumber} dibatalkan (Void) & Jurnal Pembalik dibuat.`, 'success');
      await onRefresh?.();
    } catch (err) {
      showToast?.(err.message || 'Gagal membatalkan payroll', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handler Pinjaman
  const handleCreateLoan = async (e) => {
    e.preventDefault();
    const emp = employees.find(x => x.id === loanForm.employeeId);
    if (!emp) {
      alert('Pilih karyawan terlebih dahulu.');
      return;
    }
    setIsSubmitting(true);
    try {
      const cashAcc = cashBankAccounts.find(c => c.code === loanForm.cashAccountCode);
      const res = await createAndDisburseEmployeeLoan({
        employee: emp,
        loanDate: loanForm.loanDate,
        principalAmount: loanForm.principalAmount,
        tenorMonths: loanForm.tenorMonths,
        cashAccountCode: loanForm.cashAccountCode,
        cashAccountName: cashAcc?.name || '',
        notes: loanForm.notes,
        currentUser,
        coaList,
        settings: cfgForm
      });
      showToast?.(`Pinjaman ${res.loan.loanNumber} dicairkan & dijurnal (${res.journal.entryNumber}).`, 'success');
      setIsLoanModalOpen(false);
      await onRefresh?.();
    } catch (err) {
      showToast?.(err.message || 'Gagal mencairkan pinjaman', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    await savePayrollSettings(cfgForm, currentUser);
    showToast?.('Pengaturan tarif BPJS & COA Penggajian berhasil disimpan & disinkronkan ke Supabase.', 'success');
    await onRefresh?.();
  };

  const postedRuns = useMemo(() => (payrollRuns || []).filter(r => r.status === 'Posted'), [payrollRuns]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-50 text-indigo-700 rounded-xl">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Karyawan, BPJS, PPh 21 &amp; Penggajian</h2>
            <p className="text-xs text-slate-500">
              Terintegrasi otomatis: BPJS Terbaru • PPh 21 TER PP 58/2023 &amp; Pasal 17 • Pinjaman • Slip Gaji • Jurnal &amp; Pengajuan Pembelian
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleOpenNewEmp}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Tambah Karyawan
          </button>
          <button
            type="button"
            onClick={() => {
              setLoanForm({
                employeeId: activeEmployees[0]?.id || '',
                loanDate: new Date().toISOString().slice(0, 10),
                principalAmount: 0,
                tenorMonths: 3,
                cashAccountCode: cashBankAccounts[0]?.code || '1-1002',
                notes: ''
              });
              setIsLoanModalOpen(true);
            }}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <CreditCard className="w-4 h-4" /> Cairkan Pinjaman
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-xl border border-slate-200">
        {[
          { id: 'employees', label: `Data Karyawan (${activeEmployees.length})`, icon: Users },
          { id: 'payroll', label: 'Proses Gaji & Slip Gaji', icon: Calculator },
          { id: 'loans', label: `Pinjaman Karyawan (${activeLoans.length})`, icon: CreditCard },
          { id: 'bpjs-pph21', label: 'Rekap BPJS & PPh 21', icon: ShieldCheck },
          { id: 'settings', label: 'Pengaturan BPJS & COA', icon: Settings }
        ].map(t => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                active ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DATA KARYAWAN */}
      {subTab === 'employees' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-3">Nama &amp; Jabatan</th>
                  <th className="py-3 px-3">Masa Kerja (Masuk – Berakhir)</th>
                  <th className="py-3 px-3">Lama Kerja</th>
                  <th className="py-3 px-3">PTKP / PPh 21</th>
                  <th className="py-3 px-3 text-right">Gaji Pokok</th>
                  <th className="py-3 px-3 text-right">Tunjangan Tetap</th>
                  <th className="py-3 px-3 text-center">BPJS</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map(emp => {
                  const allowSum = (emp.fixedAllowances || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
                  const tenure = calculateEmployeeTenure(emp.joinDate, emp.endDate);
                  const isEnded = emp.employmentStatus === 'Resign' || emp.employmentStatus === 'Berakhir' || emp.isActive === false;
                  return (
                    <tr key={emp.id} className={`hover:bg-slate-50 ${isEnded ? 'bg-rose-50/30 opacity-80' : ''}`}>
                      <td className="py-3 px-4 font-mono font-bold text-slate-800">{emp.employeeCode}</td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <span>{emp.fullName}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            isEnded ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                          }`}>
                            {emp.employmentStatus || 'Tetap'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">{emp.department} • {emp.position || '-'}</div>
                      </td>
                      <td className="py-3 px-3 text-[11px] whitespace-nowrap">
                        <div className="text-slate-700 font-semibold">
                          Masuk: {emp.joinDate ? formatDateIndo(emp.joinDate) : '-'}
                        </div>
                        {emp.endDate ? (
                          <div className="text-rose-600 font-semibold">
                            Berakhir: {formatDateIndo(emp.endDate)}
                          </div>
                        ) : (
                          <div className="text-[10px] text-emerald-600">Aktif bekerja</div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                          tenure.isFuture ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {tenure.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">{emp.ptkpStatus}</span>
                        <span className="ml-1.5 text-slate-600">{emp.taxMethod}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold">{formatRupiah(emp.baseSalary)}</td>
                      <td className="py-3 px-3 text-right font-mono">{formatRupiah(allowSum)}</td>
                      <td className="py-3 px-3 text-center text-[10px]">
                        <span className={`px-1.5 py-0.5 rounded mr-1 ${emp.ikutBpjsKes !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-400'}`}>Kes</span>
                        <span className={`px-1.5 py-0.5 rounded mr-1 ${emp.ikutBpjsTk !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-400'}`}>TK</span>
                        <span className={`px-1.5 py-0.5 rounded ${emp.ikutJp !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-400'}`}>JP</span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1">
                        <button type="button" onClick={() => handleOpenEditEmp(emp)} className="p-1.5 text-amber-600 hover:bg-amber-50 rounded"><Edit2 className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => handleDeleteEmp(emp)} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                      </td>
                    </tr>
                  );
                })}
                {employees.length === 0 && (
                  <tr><td colSpan={9} className="py-8 text-center text-slate-400">Belum ada data karyawan. Klik "Tambah Karyawan" untuk memulai.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: PROSES GAJI & SLIP GAJI */}
      {subTab === 'payroll' && (
        <div className="space-y-5">
          {/* Form Filter Periode */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Bulan</label>
                  <select value={periodMonth} onChange={e => setPeriodMonth(Number(e.target.value))} className="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold">
                    {MONTH_NAMES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Tahun</label>
                  <input type="number" value={periodYear} onChange={e => setPeriodYear(Number(e.target.value))} className="w-24 px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal Posting</label>
                  <input type="date" value={payrollDate} onChange={e => setPayrollDate(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Catatan</label>
                  <input type="text" value={payrollNotes} onChange={e => setPayrollNotes(e.target.value)} placeholder="Contoh: Gaji bulanan reguler" className="w-56 px-3 py-2 border border-slate-300 rounded-lg text-xs" />
                </div>
              </div>
              <button
                type="button"
                disabled={isSubmitting || selectedPayrollSlips.length === 0}
                onClick={handlePostPayroll}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isSubmitting ? 'Memproses...' : `Posting Gaji (${selectedPayrollSlips.length} Kry) → Jurnal & Pengajuan`}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600">
              <div>
                Menampilkan <strong>{draftPayrollSlips.length}</strong> karyawan layak digaji pada periode{' '}
                <strong>{MONTH_NAMES[periodMonth - 1]} {periodYear}</strong> (terpilih: <strong className="text-emerald-700">{selectedPayrollSlips.length}</strong>). Hilangkan centang pada karyawan yang tidak ingin dihitung di periode ini.
              </div>
              {plannedJournalsPreview.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-500 font-semibold">Jurnal terbentuk:</span>
                  {plannedJournalsPreview.map((jp) => (
                    <span key={jp.key} className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-[10px]">
                      {jp.suffix}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {Number(periodMonth) === 12 && (
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-800">
                <strong>Mode Desember (PMK 168/2023):</strong> PPh 21 dihitung otomatis menggunakan rekonsiliasi tarif progresif <strong>Pasal 17</strong> dikurangi potongan TER Jan–Nov.
              </div>
            )}

            {/* Tabel Kalkulasi Draft */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allEligibleSelected}
                        onChange={toggleSelectAllPayroll}
                        title="Centang / hapus centang semua karyawan layak periode ini"
                        className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">Karyawan</th>
                    <th className="py-2.5 px-2 text-right">Gaji + Tunj</th>
                    <th className="py-2.5 px-2 text-right">Lembur/Bonus</th>
                    <th className="py-2.5 px-2 text-right">Tambahan</th>
                    <th className="py-2.5 px-2 text-right">BPJS Kry</th>
                    <th className="py-2.5 px-2 text-right">PPh 21</th>
                    <th className="py-2.5 px-2 text-right">Pinjaman</th>
                    <th className="py-2.5 px-2 text-right">Potongan</th>
                    <th className="py-2.5 px-3 text-right">Take Home Pay</th>
                    <th className="py-2.5 px-3 text-center">Slip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftPayrollSlips.map(slip => {
                    const adj = adjustments[slip.employeeId] || {};
                    const isChecked = !excludedEmpIds.includes(slip.employeeId);
                    return (
                      <tr key={slip.employeeId} className={`hover:bg-slate-50 ${!isChecked ? 'opacity-45 bg-slate-50/80' : ''}`}>
                        <td className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectEmployeePayroll(slip.employeeId)}
                            title={isChecked ? 'Hilangkan centang agar tidak dihitung pada periode ini' : 'Centang agar ikut dihitung pada periode ini'}
                            className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{slip.employeeName}</span>
                            {!isChecked && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[9px] font-bold">
                                Tidak dihitung
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {slip.ptkpStatus} • {slip.pph21Category}
                            {slip.joinDate ? ` • Masuk: ${formatDateIndo(slip.joinDate)}` : ''}
                            {slip.endDate ? ` • Berakhir: ${formatDateIndo(slip.endDate)}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono">{formatRupiah(slip.baseSalary + slip.allowances)}</td>
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            disabled={!isChecked}
                            value={adj.overtimeBonus ?? ''}
                            placeholder="0"
                            onChange={e => setAdjustments(prev => ({ ...prev, [slip.employeeId]: { ...prev[slip.employeeId], overtimeBonus: Number(e.target.value) || 0 } }))}
                            className="w-20 px-1.5 py-1 border border-slate-300 rounded text-right font-mono text-xs disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            disabled={!isChecked}
                            value={adj.otherAdditions ?? ''}
                            placeholder="0"
                            onChange={e => setAdjustments(prev => ({ ...prev, [slip.employeeId]: { ...prev[slip.employeeId], otherAdditions: Number(e.target.value) || 0 } }))}
                            className="w-20 px-1.5 py-1 border border-slate-300 rounded text-right font-mono text-xs disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-rose-600">{formatRupiah(slip.totalBpjsEmp)}</td>
                        <td className="py-2 px-2 text-right font-mono text-rose-600">{formatRupiah(slip.pph21Amount)}</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-700">{formatRupiah(slip.loanDeduction)}</td>
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            disabled={!isChecked}
                            value={adj.otherDeductions ?? ''}
                            placeholder="0"
                            onChange={e => setAdjustments(prev => ({ ...prev, [slip.employeeId]: { ...prev[slip.employeeId], otherDeductions: Number(e.target.value) || 0 } }))}
                            className="w-20 px-1.5 py-1 border border-slate-300 rounded text-right font-mono text-xs disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-extrabold text-emerald-700">{formatRupiah(slip.netPay)}</td>
                        <td className="py-2 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => setSlipModal({ slip, run: { periodMonth, periodYear, payrollDate, payrollNumber: 'PREVIEW' } })}
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded"
                            title="Preview Slip Gaji"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {draftPayrollSlips.length === 0 && (
                    <tr><td colSpan={11} className="py-6 text-center text-slate-400">Tidak ada karyawan yang aktif/terdaftar bekerja pada periode {MONTH_NAMES[periodMonth - 1]} {periodYear}.</td></tr>
                  )}
                </tbody>
                {draftPayrollSlips.length > 0 && (
                  <tfoot className="bg-slate-100 font-bold text-slate-900">
                    <tr>
                      <td></td>
                      <td className="py-2.5 px-3">TOTAL ({selectedPayrollSlips.length}/{draftPayrollSlips.length} Karyawan Dipilih)</td>
                      <td colSpan={3} className="py-2.5 px-2 text-right font-mono">BPJS Prsh: {formatRupiah(draftTotals.bpjsCo)}</td>
                      <td className="py-2.5 px-2 text-right font-mono text-rose-700">{formatRupiah(draftTotals.bpjsEmp)}</td>
                      <td className="py-2.5 px-2 text-right font-mono text-rose-700">{formatRupiah(draftTotals.pph21)}</td>
                      <td className="py-2.5 px-2 text-right font-mono text-amber-800">{formatRupiah(draftTotals.loan)}</td>
                      <td></td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-800">{formatRupiah(draftTotals.net)}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Riwayat Payroll Terposting */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
            <h3 className="text-sm font-bold text-slate-800">Riwayat Penggajian Terposting</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">No. Payroll</th>
                    <th className="py-2.5 px-3">Periode</th>
                    <th className="py-2.5 px-3">Jurnal &amp; Pengajuan</th>
                    <th className="py-2.5 px-3 text-right">Total PPh 21</th>
                    <th className="py-2.5 px-3 text-right">Take Home Pay</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(payrollRuns || []).map(run => (
                    <tr key={run.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono font-bold">{run.payrollNumber}</td>
                      <td className="py-2.5 px-3">{MONTH_NAMES[(run.periodMonth || 1) - 1]} {run.periodYear}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono text-[11px] text-indigo-700">Jurnal: {run.journalEntryNumber || '-'}</div>
                        <button
                          type="button"
                          onClick={() => onNavigateTab && onNavigateTab('purchases')}
                          className="font-mono text-[11px] text-emerald-700 hover:underline"
                        >
                          PR: {run.purchaseRequestNumber || '-'}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(run.totalPph21)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">{formatRupiah(run.totalNetPay)}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${run.status === 'Void' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {run.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => setSelectedRunDetail(selectedRunDetail?.id === run.id ? null : run)}
                          className="text-indigo-600 hover:underline font-semibold"
                        >
                          Slip ({run.items?.length || 0})
                        </button>
                        {run.status === 'Posted' && (
                          <button
                            type="button"
                            onClick={() => handleVoidPayroll(run)}
                            className="text-rose-600 hover:underline font-semibold inline-flex items-center gap-0.5"
                          >
                            <Ban className="w-3 h-3" /> Void
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {payrollRuns.length === 0 && (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-400">Belum ada riwayat penggajian.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            {selectedRunDetail && (
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="font-bold text-xs text-slate-700">Daftar Slip Gaji — {selectedRunDetail.payrollNumber}</div>
                <div className="flex flex-wrap gap-2">
                  {(selectedRunDetail.items || []).map(it => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setSlipModal({ slip: it, run: selectedRunDetail })}
                      className="px-3 py-1.5 bg-white border border-slate-300 hover:border-indigo-400 rounded-lg text-xs flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-600" />
                      <span>{it.employeeName} ({formatRupiah(it.netPay)})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PINJAMAN KARYAWAN */}
      {subTab === 'loans' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">No. Pinjaman</th>
                  <th className="py-3 px-3">Tanggal</th>
                  <th className="py-3 px-3">Karyawan</th>
                  <th className="py-3 px-3 text-right">Pokok</th>
                  <th className="py-3 px-3 text-right">Cicilan/Bln</th>
                  <th className="py-3 px-3 text-right">Sisa Piutang</th>
                  <th className="py-3 px-3">Jurnal</th>
                  <th className="py-3 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(employeeLoans || []).map(l => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-bold">{l.loanNumber}</td>
                    <td className="py-3 px-3">{formatDateIndo(l.loanDate)}</td>
                    <td className="py-3 px-3 font-semibold">{l.employeeName}</td>
                    <td className="py-3 px-3 text-right font-mono">{formatRupiah(l.principalAmount)}</td>
                    <td className="py-3 px-3 text-right font-mono">{formatRupiah(l.monthlyInstallment)} ({l.tenorMonths}x)</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-amber-700">{formatRupiah(l.remainingAmount)}</td>
                    <td className="py-3 px-3 font-mono text-indigo-600">{l.journalEntryNumber || '-'}</td>
                    <td className="py-3 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${l.status === 'Lunas' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                        {l.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {employeeLoans.length === 0 && (
                  <tr><td colSpan={8} className="py-8 text-center text-slate-400">Belum ada data pinjaman karyawan.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: REKAP BPJS & PPh 21 */}
      {subTab === 'bpjs-pph21' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
          <h3 className="text-sm font-bold text-slate-800">Rekap Setoran BPJS &amp; PPh 21 Karyawan (Payroll Terposting)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3">Periode</th>
                  <th className="py-2.5 px-3 text-right">BPJS Perusahaan</th>
                  <th className="py-2.5 px-3 text-right">BPJS Karyawan</th>
                  <th className="py-2.5 px-3 text-right">Total Setoran BPJS</th>
                  <th className="py-2.5 px-3 text-right">Total PPh 21 (TER/Ps 17)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {postedRuns.map(r => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-3 font-semibold">{MONTH_NAMES[(r.periodMonth || 1) - 1]} {r.periodYear} ({r.payrollNumber})</td>
                    <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(r.totalBpjsCompany)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{formatRupiah(r.totalBpjsEmployee)}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-700">{formatRupiah((r.totalBpjsCompany || 0) + (r.totalBpjsEmployee || 0))}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700">{formatRupiah(r.totalPph21)}</td>
                  </tr>
                ))}
                {postedRuns.length === 0 && (
                  <tr><td colSpan={5} className="py-6 text-center text-slate-400">Belum ada payroll yang diposting.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: PENGATURAN BPJS & COA */}
      {subTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-white p-6 rounded-2xl border border-slate-200 space-y-5">
          <h3 className="text-sm font-bold text-slate-800">Pengaturan Tarif &amp; Batas Upah BPJS + Mapping COA Gaji</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-bold mb-1">Batas Upah BPJS Kesehatan (Rp)</label>
              <input type="number" value={cfgForm.bpjsKesCap} onChange={e => setCfgForm({ ...cfgForm, bpjsKesCap: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-bold mb-1">Batas Upah BPJS JP (Rp)</label>
              <input type="number" value={cfgForm.bpjsJpCap} onChange={e => setCfgForm({ ...cfgForm, bpjsJpCap: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-bold mb-1">Tarif JKK Perusahaan (%)</label>
              <select value={cfgForm.bpjsJkkRate} onChange={e => setCfgForm({ ...cfgForm, bpjsJkkRate: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg">
                <option value={0.24}>0.24% (Sangat Rendah)</option>
                <option value={0.54}>0.54% (Rendah)</option>
                <option value={0.89}>0.89% (Sedang)</option>
                <option value={1.27}>1.27% (Tinggi)</option>
                <option value={1.74}>1.74% (Sangat Tinggi)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">BPJS Bagian Karyawan (1% Kes, 2% JHT, 1% JP)</label>
              <select
                value={cfgForm.bpjsBorneByCompany ? 'company' : 'employee'}
                onChange={e => setCfgForm({ ...cfgForm, bpjsBorneByCompany: e.target.value === 'company' })}
                className="w-full px-3 py-2 border rounded-lg bg-white"
              >
                <option value="employee">Dipotong dari Gaji Karyawan (Standar)</option>
                <option value="company">Ditanggung Perusahaan (Gross-Up BPJS)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">Default Metode PPh 21 Karyawan Baru</label>
              <select
                value={cfgForm.defaultTaxMethod || 'Gross'}
                onChange={e => setCfgForm({ ...cfgForm, defaultTaxMethod: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg bg-white"
              >
                <option value="Gross">Gross (Dipotong dari gaji)</option>
                <option value="Gross-Up">Gross-Up (Tunjangan PPh 21)</option>
                <option value="Nett">Nett (Ditanggung Perusahaan)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-3 border-t">
            {[
              ['salaryExpenseCode', 'COA Beban Gaji & Tunjangan'],
              ['bpjsExpenseCode', 'COA Beban BPJS Perusahaan'],
              ['pph21ExpenseCode', 'COA Beban / Tunjangan PPh 21'],
              ['salaryPayableCode', 'COA Hutang Gaji (Take Home Pay)'],
              ['pph21PayableCode', 'COA Hutang Pajak PPh 21'],
              ['bpjsKesPayableCode', 'COA Hutang BPJS Kesehatan'],
              ['bpjsTkPayableCode', 'COA Hutang BPJS Ketenagakerjaan'],
              ['employeeLoanReceivableCode', 'COA Piutang Pinjaman Karyawan']
            ].map(([key, label]) => (
              <div key={key}>
                <label className="block font-bold mb-1">{label}</label>
                <select
                  value={cfgForm.coa?.[key] || ''}
                  onChange={e => setCfgForm({ ...cfgForm, coa: { ...cfgForm.coa, [key]: e.target.value } })}
                  className="w-full px-3 py-2 border rounded-lg bg-white"
                >
                  {coaList.filter(c => c.isActive !== false).map(c => (
                    <option key={c.code} value={c.code}>{c.code} - {c.name}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold">
              Simpan Pengaturan
            </button>
          </div>
        </form>
      )}

      {/* MODAL TAMBAH / EDIT KARYAWAN */}
      {isEmpModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
          <form onSubmit={handleSaveEmployee} className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-6 space-y-4 text-xs my-6">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold">{editingEmp ? `Edit Karyawan: ${editingEmp.fullName}` : 'Tambah Karyawan Baru'}</h3>
              <button type="button" onClick={() => setIsEmpModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div><label className="block font-bold mb-1">Kode Karyawan *</label><input required value={empForm.employeeCode} onChange={e => setEmpForm({ ...empForm, employeeCode: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              <div><label className="block font-bold mb-1">Nama Lengkap *</label><input required value={empForm.fullName} onChange={e => setEmpForm({ ...empForm, fullName: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div><label className="block font-bold mb-1">NIK</label><input value={empForm.nik} onChange={e => setEmpForm({ ...empForm, nik: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              <div><label className="block font-bold mb-1">NPWP</label><input value={empForm.npwp} onChange={e => setEmpForm({ ...empForm, npwp: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              <div>
                <label className="block font-bold mb-1">Status PTKP</label>
                <select value={empForm.ptkpStatus} onChange={e => setEmpForm({ ...empForm, ptkpStatus: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                  {Object.entries(PTKP_MAP).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Metode PPh 21</label>
                <select value={empForm.taxMethod} onChange={e => setEmpForm({ ...empForm, taxMethod: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                  <option value="Gross">Gross (Dipotong dari gaji)</option>
                  <option value="Gross-Up">Gross-Up (Tunjangan PPh 21)</option>
                  <option value="Nett">Nett (Ditanggung Perusahaan)</option>
                </select>
              </div>
              <div><label className="block font-bold mb-1">Departemen</label><input value={empForm.department} onChange={e => setEmpForm({ ...empForm, department: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div><label className="block font-bold mb-1">Jabatan</label><input value={empForm.position} onChange={e => setEmpForm({ ...empForm, position: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div>
                <label className="block font-bold mb-1">Tanggal Mulai Kerja *</label>
                <input
                  required
                  type="date"
                  value={empForm.joinDate || ''}
                  onChange={e => setEmpForm({ ...empForm, joinDate: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                />
                <span className="text-[10px] text-slate-400">Menentukan bulan awal karyawan muncul di Proses Gaji</span>
              </div>
              <div>
                <label className="block font-bold mb-1">Status Kerja</label>
                <select
                  value={empForm.employmentStatus || 'Tetap'}
                  onChange={e => {
                    const nextStatus = e.target.value;
                    const needsEnd = nextStatus === 'Resign' || nextStatus === 'Berakhir';
                    setEmpForm({
                      ...empForm,
                      employmentStatus: nextStatus,
                      endDate: needsEnd && !empForm.endDate ? new Date().toISOString().slice(0, 10) : (needsEnd ? empForm.endDate : empForm.endDate)
                    });
                  }}
                  className="w-full px-3 py-2 border rounded-lg bg-white"
                >
                  <option value="Tetap">Tetap (Aktif)</option>
                  <option value="Kontrak">Kontrak (Aktif)</option>
                  <option value="Probation">Probation (Aktif)</option>
                  <option value="Resign">Resign (Mengundurkan Diri)</option>
                  <option value="Berakhir">Masa Kerja Berakhir</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Tanggal Berakhir Kerja / Resign (Opsional)</label>
                <input
                  type="date"
                  value={empForm.endDate || ''}
                  onChange={e => setEmpForm({ ...empForm, endDate: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                />
                <span className="text-[10px] text-slate-400">Kosongkan jika masih aktif; otomatis tidak muncul di gaji bulan berikutnya</span>
              </div>
              <div>
                <label className="block font-bold mb-1">Lama Kerja (Otomatis)</label>
                <div className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-bold text-indigo-800">
                  {calculateEmployeeTenure(empForm.joinDate, empForm.endDate).label}
                </div>
              </div>
              <div><label className="block font-bold mb-1">Gaji Pokok (Rp) *</label><input type="number" value={empForm.baseSalary} onChange={e => setEmpForm({ ...empForm, baseSalary: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg font-mono font-bold" /></div>
              <div><label className="block font-bold mb-1">Tunjangan Tetap (Rp)</label><input type="number" value={empForm.fixedAllowances?.[0]?.amount || 0} onChange={e => setEmpForm({ ...empForm, fixedAllowances: [{ name: 'Tunjangan Tetap', amount: Number(e.target.value) || 0 }] })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              <div><label className="block font-bold mb-1">Nama Bank</label><input value={empForm.bankName} onChange={e => setEmpForm({ ...empForm, bankName: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div><label className="block font-bold mb-1">No. Rekening</label><input value={empForm.bankAccount} onChange={e => setEmpForm({ ...empForm, bankAccount: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
            </div>
            <div className="flex flex-wrap gap-4 pt-2 border-t">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={empForm.ikutBpjsKes} onChange={e => setEmpForm({ ...empForm, ikutBpjsKes: e.target.checked })} /> Ikut BPJS Kesehatan</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={empForm.ikutBpjsTk} onChange={e => setEmpForm({ ...empForm, ikutBpjsTk: e.target.checked })} /> Ikut BPJS TK (JHT, JKK, JKM)</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={empForm.ikutJp} onChange={e => setEmpForm({ ...empForm, ikutJp: e.target.checked })} /> Ikut Jaminan Pensiun (JP)</label>
              <label className="flex items-center gap-1.5 font-semibold text-indigo-700"><input type="checkbox" checked={Boolean(empForm.bpjsBorneByCompany)} onChange={e => setEmpForm({ ...empForm, bpjsBorneByCompany: e.target.checked })} /> BPJS Karyawan Ditanggung Perusahaan (Gross-Up BPJS)</label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setIsEmpModalOpen(false)} className="px-4 py-2 border rounded-lg">Batal</button>
              <button type="submit" disabled={isSubmitting} className="px-5 py-2 bg-indigo-600 text-white rounded-lg font-bold">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL CAIRKAN PINJAMAN */}
      {isLoanModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 p-4">
          <form onSubmit={handleCreateLoan} className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold">Cairkan Pinjaman / Kasbon Karyawan</h3>
              <button type="button" onClick={() => setIsLoanModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-bold mb-1">Karyawan *</label>
              <select required value={loanForm.employeeId} onChange={e => setLoanForm({ ...loanForm, employeeId: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                <option value="">-- Pilih Karyawan --</option>
                {activeEmployees.map(e => <option key={e.id} value={e.id}>{e.employeeCode} - {e.fullName}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-bold mb-1">Tanggal</label><input type="date" value={loanForm.loanDate} onChange={e => setLoanForm({ ...loanForm, loanDate: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              <div><label className="block font-bold mb-1">Tenor (Bulan)</label><input type="number" min="1" value={loanForm.tenorMonths} onChange={e => setLoanForm({ ...loanForm, tenorMonths: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg" /></div>
            </div>
            <div><label className="block font-bold mb-1">Nominal Pinjaman (Rp) *</label><input required type="number" min="1" value={loanForm.principalAmount} onChange={e => setLoanForm({ ...loanForm, principalAmount: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg font-mono font-bold" /></div>
            <div>
              <label className="block font-bold mb-1">Akun Kas / Bank Pencairan *</label>
              <select required value={loanForm.cashAccountCode} onChange={e => setLoanForm({ ...loanForm, cashAccountCode: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                {cashBankAccounts.map(c => <option key={c.code} value={c.code}>{c.code} - {c.name}</option>)}
              </select>
            </div>
            <div><label className="block font-bold mb-1">Catatan</label><input value={loanForm.notes} onChange={e => setLoanForm({ ...loanForm, notes: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setIsLoanModalOpen(false)} className="px-4 py-2 border rounded-lg">Batal</button>
              <button type="submit" disabled={isSubmitting} className="px-5 py-2 bg-amber-600 text-white rounded-lg font-bold">Cairkan &amp; Posting Jurnal</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL SLIP GAJI */}
      <PaySlipPrintModal
        isOpen={Boolean(slipModal)}
        onClose={() => setSlipModal(null)}
        slip={slipModal?.slip}
        payrollRun={slipModal?.run}
        employee={employees.find(e => e.id === slipModal?.slip?.employeeId)}
      />
    </div>
  );
}

