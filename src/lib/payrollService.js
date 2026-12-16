/**
 * HR, BPJS, PPh 21 (TER PP 58/2023 & PMK 168/2023), Pinjaman & Payroll Engine
 * - Tidak ada hardcode COA: menggunakan DEFAULT_PAYROLL_SETTINGS / pengaturan tersimpan.
 */

export const PTKP_MAP = {
  'TK/0': { label: 'TK/0 — Tidak Kawin, 0 Tanggungan', amount: 54000000, category: 'A' },
  'TK/1': { label: 'TK/1 — Tidak Kawin, 1 Tanggungan', amount: 58500000, category: 'A' },
  'TK/2': { label: 'TK/2 — Tidak Kawin, 2 Tanggungan', amount: 63000000, category: 'B' },
  'TK/3': { label: 'TK/3 — Tidak Kawin, 3 Tanggungan', amount: 67500000, category: 'B' },
  'K/0': { label: 'K/0 — Kawin, 0 Tanggungan', amount: 58500000, category: 'A' },
  'K/1': { label: 'K/1 — Kawin, 1 Tanggungan', amount: 63000000, category: 'B' },
  'K/2': { label: 'K/2 — Kawin, 2 Tanggungan', amount: 67500000, category: 'B' },
  'K/3': { label: 'K/3 — Kawin, 3 Tanggungan', amount: 72000000, category: 'C' }
};

export const DEFAULT_PAYROLL_SETTINGS = {
  bpjsKesCap: 12000000,
  bpjsKesCompanyRate: 4.0,
  bpjsKesEmpRate: 1.0,
  bpjsJhtCompanyRate: 3.7,
  bpjsJhtEmpRate: 2.0,
  bpjsJpCap: 10547400,
  bpjsJpCompanyRate: 2.0,
  bpjsJpEmpRate: 1.0,
  bpjsJkkRate: 0.24,
  bpjsJkmRate: 0.30,
  bpjsBorneByCompany: false,
  defaultTaxMethod: 'Gross',
  coa: {
    salaryExpenseCode: '6-1001',
    bpjsExpenseCode: '6-1001',
    pph21ExpenseCode: '6-1001',
    salaryPayableCode: '2-1004',
    pph21PayableCode: '2-1010',
    bpjsKesPayableCode: '2-1005',
    bpjsTkPayableCode: '2-1005',
    employeeLoanReceivableCode: '1-1004'
  }
};

// Tabel Tarif Efektif Rata-rata (TER) PP 58 Tahun 2023 [maxBruto, ratePercent]
const TER_TABLE_A = [
  [5400000, 0], [5650000, 0.25], [5950000, 0.5], [6300000, 0.75], [6750000, 1],
  [7500000, 1.25], [8550000, 1.5], [9650000, 1.75], [10050000, 2], [10350000, 2.25],
  [10700000, 2.5], [11050000, 3], [11600000, 3.5], [12500000, 4], [13750000, 5],
  [15100000, 6], [16950000, 7], [19750000, 8], [24150000, 9], [26450000, 10],
  [28000000, 11], [30050000, 12], [32400000, 13], [35400000, 14], [39100000, 15],
  [43850000, 16], [47800000, 17], [51400000, 18], [56300000, 19], [62200000, 20],
  [68600000, 21], [77500000, 22], [89000000, 23], [103000000, 24], [125000000, 25],
  [157000000, 26], [206000000, 27], [337000000, 28], [454000000, 29], [550000000, 30],
  [695000000, 31], [910000000, 32], [1400000000, 33], [Infinity, 34]
];

const TER_TABLE_B = [
  [6200000, 0], [6500000, 0.25], [6850000, 0.5], [7300000, 0.75], [9200000, 1],
  [10750000, 1.5], [11250000, 2], [11600000, 2.5], [12600000, 3], [13600000, 4],
  [14950000, 5], [16400000, 6], [18450000, 7], [21850000, 8], [26000000, 9],
  [27700000, 10], [29350000, 11], [31450000, 12], [33950000, 13], [37100000, 14],
  [41100000, 15], [45800000, 16], [49500000, 17], [53800000, 18], [58500000, 19],
  [64000000, 20], [71000000, 21], [80000000, 22], [93000000, 23], [109000000, 24],
  [129000000, 25], [163000000, 26], [211000000, 27], [374000000, 28], [459000000, 29],
  [555000000, 30], [704000000, 31], [957000000, 32], [1405000000, 33], [Infinity, 34]
];

const TER_TABLE_C = [
  [6600000, 0], [6950000, 0.25], [7350000, 0.5], [7800000, 0.75], [8850000, 1],
  [9800000, 1.25], [10950000, 1.5], [11200000, 1.75], [12050000, 2], [12950000, 3],
  [14150000, 4], [15550000, 5], [17050000, 6], [19500000, 7], [22700000, 8],
  [26600000, 9], [28100000, 10], [30100000, 11], [32600000, 12], [35400000, 13],
  [38900000, 14], [43000000, 15], [47400000, 16], [51200000, 17], [55800000, 18],
  [60400000, 19], [66700000, 20], [74500000, 21], [83200000, 22], [95600000, 23],
  [110000000, 24], [134000000, 25], [169000000, 26], [221000000, 27], [390000000, 28],
  [463000000, 29], [561000000, 30], [709000000, 31], [965000000, 32], [1419000000, 33],
  [Infinity, 34]
];

export function getTerCategory(ptkpStatus = 'TK/0') {
  return PTKP_MAP[ptkpStatus]?.category || 'A';
}

export function getTerRate(grossIncome, ptkpStatus = 'TK/0') {
  const gross = Math.max(0, Number(grossIncome) || 0);
  const cat = getTerCategory(ptkpStatus);
  const table = cat === 'C' ? TER_TABLE_C : cat === 'B' ? TER_TABLE_B : TER_TABLE_A;
  const bracket = table.find(([max]) => gross <= max) || table[table.length - 1];
  return { category: cat, rate: bracket[1] };
}

/**
 * Hitung PPh 21 Masa Pajak Januari–November menggunakan Tarif Efektif Rata-rata (TER).
 */
export function calculateTerPph21(grossIncome, ptkpStatus = 'TK/0') {
  const gross = Math.max(0, Number(grossIncome) || 0);
  const { category, rate } = getTerRate(gross, ptkpStatus);
  const tax = Math.round((gross * rate) / 100);
  return {
    category,
    rate,
    tax,
    label: `TER ${category} (${rate}%)`
  };
}

/**
 * Hitung PPh 21 Tahunan Pasal 17 UU HPP (untuk Rekonsiliasi Desember / Masa Terakhir).
 */
export function calculatePasal17AnnualTax(pkpInput) {
  const pkp = Math.floor(Math.max(0, Number(pkpInput) || 0) / 1000) * 1000;
  let remaining = pkp;
  let tax = 0;

  const layers = [
    [60000000, 0.05],
    [190000000, 0.15], // 60jt - 250jt
    [250000000, 0.25], // 250jt - 500jt
    [4500000000, 0.30], // 500jt - 5M
    [Infinity, 0.35] // > 5M
  ];

  for (const [cap, rate] of layers) {
    if (remaining <= 0) break;
    const slice = Math.min(remaining, cap);
    tax += slice * rate;
    remaining -= slice;
  }
  return Math.round(tax);
}

/**
 * Hitung PPh 21 Desember (Rekonsiliasi Akhir Tahun PMK 168/2023).
 */
export function calculateDecemberReconciliationPph21({
  annualGrossIncome = 0,
  annualBpjsEmpRetirement = 0, // JHT + JP karyawan setahun
  monthsWorked = 12,
  ptkpStatus = 'TK/0',
  pph21PaidJanNov = 0
}) {
  const grossYear = Math.max(0, Number(annualGrossIncome) || 0);
  const jobExpense = Math.min(grossYear * 0.05, Math.min(12, Math.max(1, monthsWorked)) * 500000);
  const netIncome = Math.max(0, grossYear - jobExpense - Math.max(0, Number(annualBpjsEmpRetirement) || 0));
  const ptkp = PTKP_MAP[ptkpStatus]?.amount || 54000000;
  const pkp = Math.floor(Math.max(0, netIncome - ptkp) / 1000) * 1000;
  const annualTax = calculatePasal17AnnualTax(pkp);
  const decTax = Math.round(annualTax - (Number(pph21PaidJanNov) || 0));

  return {
    annualGross: grossYear,
    jobExpense,
    netIncome,
    ptkp,
    pkp,
    annualTax,
    pph21PaidJanNov: Number(pph21PaidJanNov) || 0,
    decemberTax: decTax,
    label: 'Pasal 17 (Rekonsiliasi Des)'
  };
}

/**
 * Hitung BPJS Kesehatan & BPJS Ketenagakerjaan (JHT, JP, JKK, JKM) sesuai aturan terbaru.
 */
export function calculateEmployeeBpjs({
  baseSalary = 0,
  fixedAllowances = 0,
  ikutBpjsKes = true,
  ikutBpjsTk = true,
  ikutJp = true,
  settings = DEFAULT_PAYROLL_SETTINGS
}) {
  const cfg = { ...DEFAULT_PAYROLL_SETTINGS, ...(settings || {}) };
  const wageBase = Math.max(0, (Number(baseSalary) || 0) + (Number(fixedAllowances) || 0));

  const kesBase = ikutBpjsKes ? Math.min(wageBase, Number(cfg.bpjsKesCap) || 12000000) : 0;
  const bpjsKesCompany = Math.round((kesBase * (Number(cfg.bpjsKesCompanyRate) || 4)) / 100);
  const bpjsKesEmp = Math.round((kesBase * (Number(cfg.bpjsKesEmpRate) || 1)) / 100);

  const tkBase = ikutBpjsTk ? wageBase : 0;
  const bpjsJhtCompany = Math.round((tkBase * (Number(cfg.bpjsJhtCompanyRate) || 3.7)) / 100);
  const bpjsJhtEmp = Math.round((tkBase * (Number(cfg.bpjsJhtEmpRate) || 2)) / 100);
  const bpjsJkk = Math.round((tkBase * (Number(cfg.bpjsJkkRate) || 0.24)) / 100);
  const bpjsJkm = Math.round((tkBase * (Number(cfg.bpjsJkmRate) || 0.30)) / 100);

  const jpBase = ikutBpjsTk && ikutJp ? Math.min(wageBase, Number(cfg.bpjsJpCap) || 10547400) : 0;
  const bpjsJpCompany = Math.round((jpBase * (Number(cfg.bpjsJpCompanyRate) || 2)) / 100);
  const bpjsJpEmp = Math.round((jpBase * (Number(cfg.bpjsJpEmpRate) || 1)) / 100);

  const totalBpjsCompany = bpjsKesCompany + bpjsJhtCompany + bpjsJpCompany + bpjsJkk + bpjsJkm;
  const totalBpjsEmp = bpjsKesEmp + bpjsJhtEmp + bpjsJpEmp;

  return {
    wageBase,
    bpjsKesCompany,
    bpjsKesEmp,
    bpjsJhtCompany,
    bpjsJhtEmp,
    bpjsJpCompany,
    bpjsJpEmp,
    bpjsJkk,
    bpjsJkm,
    totalBpjsCompany,
    totalBpjsEmp
  };
}

/**
 * Hitung Slip Gaji lengkap per karyawan (Gross, BPJS, PPh 21, Pinjaman, Penambahan/Pengurangan, Net Pay).
 */
export function calculateEmployeePayrollSlip({
  employee,
  periodMonth = 1,
  overtimeBonus = 0,
  otherAdditions = 0,
  otherDeductions = 0,
  loanDeduction = 0,
  ytdSummary = null, // { grossJanNov, bpjsEmpRetJanNov, pph21JanNov, monthsWorked } untuk Desember
  settings = DEFAULT_PAYROLL_SETTINGS
}) {
  const baseSalary = Number(employee?.baseSalary) || 0;
  const fixedAllowancesList = Array.isArray(employee?.fixedAllowances) ? employee.fixedAllowances : [];
  const allowances = fixedAllowancesList.reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const overtime = Math.max(0, Number(overtimeBonus) || 0);
  const additions = Math.max(0, Number(otherAdditions) || 0);
  const deductions = Math.max(0, Number(otherDeductions) || 0);
  const loanDed = Math.max(0, Number(loanDeduction) || 0);

  const bpjs = calculateEmployeeBpjs({
    baseSalary,
    fixedAllowances: allowances,
    ikutBpjsKes: employee?.ikutBpjsKes !== false,
    ikutBpjsTk: employee?.ikutBpjsTk !== false,
    ikutJp: employee?.ikutJp !== false,
    settings
  });

  // Objek Bruto PPh 21 menurut PMK 168/2023:
  // Gaji + Tunjangan + Lembur/Bonus + Penambahan Lain + Premi JKK + Premi JKM + BPJS Kesehatan Perusahaan
  // Jika BPJS bagian karyawan ditanggung perusahaan (Gross-Up BPJS), tunjangan BPJS ikut menambah bruto pajak & tidak memotong Take Home Pay
  const bpjsBorneByCompany = employee?.bpjsBorneByCompany !== undefined
    ? Boolean(employee.bpjsBorneByCompany)
    : Boolean(settings?.bpjsBorneByCompany);
  const bpjsAllowance = bpjsBorneByCompany ? bpjs.totalBpjsEmp : 0;

  const companyTaxablePremium = bpjs.bpjsJkk + bpjs.bpjsJkm + bpjs.bpjsKesCompany;
  const cashEarnings = baseSalary + allowances + overtime + additions;
  const baseGrossTaxable = cashEarnings + bpjsAllowance + companyTaxablePremium;

  const ptkpStatus = employee?.ptkpStatus || 'TK/0';
  const taxMethod = employee?.taxMethod || 'Gross';
  const isDecember = Number(periodMonth) === 12 && ytdSummary;

  let pph21Amount = 0;
  let taxAllowance = 0;
  let pph21Category = '';

  const computeTaxForGross = (g) => {
    if (isDecember) {
      const dec = calculateDecemberReconciliationPph21({
        annualGrossIncome: (Number(ytdSummary.grossJanNov) || 0) + g,
        annualBpjsEmpRetirement: (Number(ytdSummary.bpjsEmpRetJanNov) || 0) + bpjs.bpjsJhtEmp + bpjs.bpjsJpEmp,
        monthsWorked: ytdSummary.monthsWorked || 12,
        ptkpStatus,
        pph21PaidJanNov: ytdSummary.pph21JanNov || 0
      });
      return { tax: Math.max(0, dec.decemberTax), category: dec.label };
    }
    const ter = calculateTerPph21(g, ptkpStatus);
    return { tax: ter.tax, category: ter.label };
  };

  if (taxMethod === 'Gross-Up') {
    let guess = 0;
    for (let i = 0; i < 30; i += 1) {
      const res = computeTaxForGross(baseGrossTaxable + guess);
      if (Math.abs(res.tax - guess) <= 1) {
        guess = res.tax;
        pph21Category = `${res.category} [Gross-Up]`;
        break;
      }
      guess = res.tax;
      pph21Category = `${res.category} [Gross-Up]`;
    }
    pph21Amount = Math.round(guess);
    taxAllowance = pph21Amount;
  } else {
    const res = computeTaxForGross(baseGrossTaxable);
    pph21Amount = res.tax;
    pph21Category = taxMethod === 'Nett' ? `${res.category} [Nett]` : res.category;
    taxAllowance = taxMethod === 'Nett' ? pph21Amount : 0;
  }

  const grossIncome = baseGrossTaxable + taxAllowance;
  // Take Home Pay:
  // Pada metode Gross: karyawan menerima (cashEarnings) - BPJS Karyawan - PPh 21 - Pinjaman - Potongan Lain
  // Pada metode Gross-Up / Nett: tunjangan pajak menutup PPh 21 sehingga Take Home Pay = cashEarnings - BPJS Karyawan - Pinjaman - Potongan Lain
  const pphEmployeeDeducted = taxMethod === 'Gross' ? pph21Amount : 0;
  const bpjsEmployeeDeducted = bpjsBorneByCompany ? 0 : bpjs.totalBpjsEmp;
  const netPay = Math.max(
    0,
    cashEarnings - bpjsEmployeeDeducted - pphEmployeeDeducted - loanDed - deductions
  );

  return {
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    employeeName: employee.fullName,
    department: employee.department || 'Operations',
    position: employee.position || '',
    joinDate: employee.joinDate || '',
    endDate: employee.endDate || '',
    employmentStatus: employee.employmentStatus || 'Tetap',
    ptkpStatus,
    taxMethod,
    bpjsBorneByCompany,
    bpjsAllowance,
    bpjsEmployeeDeducted,
    pphEmployeeDeducted,
    baseSalary,
    allowances,
    overtimeBonus: overtime,
    otherAdditions: additions,
    taxAllowance,
    ...bpjs,
    grossIncome,
    pph21Amount,
    pph21Category,
    loanDeduction: loanDed,
    otherDeductions: deductions,
    netPay
  };
}

/**
 * Parsing string tanggal YYYY-MM-DD ke { year, month, day } secara aman tanpa bias timezone.
 */
function parseIsoDateParts(dateStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/**
 * Hitung masa kerja (lama kerja) karyawan dari Tanggal Masuk s/d Tanggal Berakhir (atau hari ini).
 */
export function calculateEmployeeTenure(joinDate, endDate = '', referenceDate = '') {
  const start = parseIsoDateParts(joinDate);
  if (!start) {
    return { years: 0, months: 0, days: 0, totalMonths: 0, label: '-', isFuture: false };
  }
  const refStr = endDate || referenceDate || new Date().toISOString().slice(0, 10);
  const end = parseIsoDateParts(refStr);
  if (!end) {
    return { years: 0, months: 0, days: 0, totalMonths: 0, label: '-', isFuture: false };
  }

  const startUtc = Date.UTC(start.year, start.month - 1, start.day);
  const endUtc = Date.UTC(end.year, end.month - 1, end.day);
  if (endUtc < startUtc) {
    return { years: 0, months: 0, days: 0, totalMonths: 0, label: 'Belum mulai kerja', isFuture: true };
  }

  let years = end.year - start.year;
  let months = end.month - start.month;
  let days = end.day - start.day;

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(Date.UTC(end.year, end.month - 1, 0)).getUTCDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalMonths = years * 12 + months;
  const parts = [];
  if (years > 0) parts.push(`${years} Thn`);
  if (months > 0) parts.push(`${months} Bln`);
  if (years === 0 && months === 0) parts.push(`${Math.max(1, days)} Hr`);
  else if (years === 0 && days > 0) parts.push(`${days} Hr`);

  return {
    years,
    months,
    days,
    totalMonths,
    label: parts.join(' '),
    isFuture: false
  };
}

/**
 * Tentukan apakah seorang karyawan layak muncul di Proses Gaji pada periode (periodMonth, periodYear).
 * Aturan:
 * 1. Karyawan non-aktif (isActive === false) tidak muncul.
 * 2. Jika employmentStatus === 'Resign' / 'Berakhir' tanpa endDate -> tidak muncul.
 * 3. Jika memiliki joinDate -> hanya muncul mulai bulan & tahun joinDate ke atas (mis. join Nov -> tidak muncul di Okt).
 * 4. Jika memiliki endDate -> tidak muncul pada periode bulan setelah endDate (mis. berakhir Okt -> tidak muncul di Nov).
 */
export function isEmployeeEligibleForPayrollPeriod(employee, periodMonth, periodYear) {
  if (!employee || employee.isActive === false) return false;

  const targetYm = Number(periodYear) * 12 + (Number(periodMonth) - 1);
  const statusLower = String(employee.employmentStatus || 'Tetap').trim().toLowerCase();
  const isResignedStatus = statusLower === 'resign' || statusLower === 'berakhir' || statusLower === 'nonaktif';

  const joinParts = parseIsoDateParts(employee.joinDate);
  if (joinParts) {
    const joinYm = joinParts.year * 12 + (joinParts.month - 1);
    if (targetYm < joinYm) return false;
  }

  const endParts = parseIsoDateParts(employee.endDate);
  if (endParts) {
    const endYm = endParts.year * 12 + (endParts.month - 1);
    if (targetYm > endYm) return false;
  } else if (isResignedStatus) {
    return false;
  }

  return true;
}

/**
 * Bangun 3 paket Jurnal Penggajian terpisah (masing-masing 100% seimbang Debit === Kredit)
 * sesuai pengaturan BPJS & COA. Jurnal yang nilainya Rp 0 TIDAK akan dibuat:
 * 1. Jurnal Pengakuan Hutang Gaji, Beban Gaji & Potongan Piutang Karyawan
 * 2. Jurnal Pengakuan Hutang BPJS (Kesehatan & TK) & Beban BPJS
 * 3. Jurnal Pengakuan Hutang PPh 21 & Beban/Potongan PPh 21
 */
export function buildSeparatedPayrollJournals({
  payrollNumber,
  periodLabel,
  items = [],
  coaList = [],
  settings = DEFAULT_PAYROLL_SETTINGS
}) {
  const coaCfg = { ...DEFAULT_PAYROLL_SETTINGS.coa, ...(settings?.coa || {}) };
  const findName = (code, fb) => coaList.find(c => c.code === code)?.name || fb;
  const pph21ExpCode = coaCfg.pph21ExpenseCode || coaCfg.salaryExpenseCode;

  // Hitung komponen dari seluruh slip terpilih
  const totalBaseCashSalary = items.reduce(
    (s, it) =>
      s +
      (Number(it.baseSalary) || 0) +
      (Number(it.allowances) || 0) +
      (Number(it.overtimeBonus) || 0) +
      (Number(it.otherAdditions) || 0) -
      (Number(it.otherDeductions) || 0),
    0
  );
  const totalLoanDed = items.reduce((s, it) => s + (Number(it.loanDeduction) || 0), 0);

  const totalBpjsCompany = items.reduce((s, it) => s + (Number(it.totalBpjsCompany) || 0), 0);
  const totalBpjsAllowance = items.reduce((s, it) => s + (Number(it.bpjsAllowance) || 0), 0);
  const totalBpjsEmpDeducted = items.reduce((s, it) => {
    const ded = it.bpjsEmployeeDeducted !== undefined
      ? Number(it.bpjsEmployeeDeducted)
      : (it.bpjsBorneByCompany ? 0 : (Number(it.totalBpjsEmp) || 0));
    return s + ded;
  }, 0);
  const totalBpjsKes = items.reduce((s, it) => s + (Number(it.bpjsKesCompany) || 0) + (Number(it.bpjsKesEmp) || 0), 0);
  const totalBpjsTk = items.reduce(
    (s, it) =>
      s +
      (Number(it.bpjsJhtCompany) || 0) +
      (Number(it.bpjsJhtEmp) || 0) +
      (Number(it.bpjsJpCompany) || 0) +
      (Number(it.bpjsJpEmp) || 0) +
      (Number(it.bpjsJkk) || 0) +
      (Number(it.bpjsJkm) || 0),
    0
  );

  const totalPph21 = items.reduce((s, it) => s + (Number(it.pph21Amount) || 0), 0);
  const totalTaxAllowance = items.reduce((s, it) => s + (Number(it.taxAllowance) || 0), 0);
  const totalPphEmpDeducted = items.reduce((s, it) => {
    const ded = it.pphEmployeeDeducted !== undefined
      ? Number(it.pphEmployeeDeducted)
      : (it.taxMethod === 'Gross' ? (Number(it.pph21Amount) || 0) : 0);
    return s + ded;
  }, 0);

  const journals = [];

  // ---------------------------------------------------------------------------
  // JURNAL 1: Pengakuan Hutang Gaji, Beban Gaji & Potongan Piutang Karyawan
  // ---------------------------------------------------------------------------
  const salaryPayableBeforeTaxBpjs = Math.max(0, totalBaseCashSalary - totalLoanDed);
  if (totalBaseCashSalary > 0) {
    const lines1 = [
      {
        accountCode: coaCfg.salaryExpenseCode,
        accountName: findName(coaCfg.salaryExpenseCode, 'Beban Gaji & Tunjangan'),
        description: `Beban Gaji & Tunjangan ${periodLabel} (${payrollNumber})`,
        debit: totalBaseCashSalary,
        credit: 0
      }
    ];
    if (salaryPayableBeforeTaxBpjs > 0) {
      lines1.push({
        accountCode: coaCfg.salaryPayableCode,
        accountName: findName(coaCfg.salaryPayableCode, 'Hutang Gaji'),
        description: `Pengakuan Hutang Gaji Karyawan ${periodLabel} (${payrollNumber})`,
        debit: 0,
        credit: salaryPayableBeforeTaxBpjs
      });
    }
    if (totalLoanDed > 0) {
      lines1.push({
        accountCode: coaCfg.employeeLoanReceivableCode,
        accountName: findName(coaCfg.employeeLoanReceivableCode, 'Piutang Karyawan'),
        description: `Potongan Cicilan Piutang / Pinjaman Karyawan ${periodLabel}`,
        debit: 0,
        credit: totalLoanDed
      });
    }
    journals.push({
      key: 'salary',
      suffix: 'GAJI',
      title: `Pengakuan Hutang Gaji & Beban Gaji Periode ${periodLabel} (${payrollNumber})`,
      referenceNo: `${payrollNumber}-GAJI`,
      lines: lines1
    });
  }

  // ---------------------------------------------------------------------------
  // JURNAL 2: Pengakuan Hutang BPJS (Kesehatan & TK) & Beban BPJS (hanya jika > 0)
  // ---------------------------------------------------------------------------
  const totalBpjsAll = totalBpjsKes + totalBpjsTk;
  if (totalBpjsAll > 0) {
    const lines2 = [];
    const totalBpjsExpense = totalBpjsCompany + totalBpjsAllowance;
    if (totalBpjsExpense > 0) {
      lines2.push({
        accountCode: coaCfg.bpjsExpenseCode,
        accountName: findName(coaCfg.bpjsExpenseCode, 'Beban BPJS Perusahaan'),
        description: `Beban BPJS Ditanggung Perusahaan ${periodLabel} (${payrollNumber})`,
        debit: totalBpjsExpense,
        credit: 0
      });
    }
    if (totalBpjsEmpDeducted > 0) {
      lines2.push({
        accountCode: coaCfg.salaryPayableCode,
        accountName: findName(coaCfg.salaryPayableCode, 'Hutang Gaji'),
        description: `Potongan Iuran BPJS Karyawan dari Hutang Gaji ${periodLabel}`,
        debit: totalBpjsEmpDeducted,
        credit: 0
      });
    }
    if (totalBpjsKes > 0) {
      lines2.push({
        accountCode: coaCfg.bpjsKesPayableCode,
        accountName: findName(coaCfg.bpjsKesPayableCode, 'Hutang BPJS Kesehatan'),
        description: `Hutang Iuran BPJS Kesehatan (Perusahaan & Karyawan) ${periodLabel}`,
        debit: 0,
        credit: totalBpjsKes
      });
    }
    if (totalBpjsTk > 0) {
      lines2.push({
        accountCode: coaCfg.bpjsTkPayableCode,
        accountName: findName(coaCfg.bpjsTkPayableCode, 'Hutang BPJS Ketenagakerjaan'),
        description: `Hutang Iuran BPJS Ketenagakerjaan (JHT, JP, JKK, JKM) ${periodLabel}`,
        debit: 0,
        credit: totalBpjsTk
      });
    }
    journals.push({
      key: 'bpjs',
      suffix: 'BPJS',
      title: `Pengakuan Hutang BPJS & Beban BPJS Periode ${periodLabel} (${payrollNumber})`,
      referenceNo: `${payrollNumber}-BPJS`,
      lines: lines2
    });
  }

  // ---------------------------------------------------------------------------
  // JURNAL 3: Pengakuan Hutang PPh 21 & Beban/Potongan PPh 21 (hanya jika > 0)
  // ---------------------------------------------------------------------------
  if (totalPph21 > 0) {
    const lines3 = [];
    if (totalTaxAllowance > 0) {
      lines3.push({
        accountCode: pph21ExpCode,
        accountName: findName(pph21ExpCode, 'Beban Tunjangan PPh 21'),
        description: `Beban / Tunjangan PPh 21 Ditanggung Perusahaan ${periodLabel} (${payrollNumber})`,
        debit: totalTaxAllowance,
        credit: 0
      });
    }
    if (totalPphEmpDeducted > 0) {
      lines3.push({
        accountCode: coaCfg.salaryPayableCode,
        accountName: findName(coaCfg.salaryPayableCode, 'Hutang Gaji'),
        description: `Potongan PPh 21 Karyawan dari Hutang Gaji ${periodLabel}`,
        debit: totalPphEmpDeducted,
        credit: 0
      });
    }
    lines3.push({
      accountCode: coaCfg.pph21PayableCode,
      accountName: findName(coaCfg.pph21PayableCode, 'Hutang Pajak PPh 21'),
      description: `Hutang Pajak PPh 21 Karyawan ${periodLabel} (${payrollNumber})`,
      debit: 0,
      credit: totalPph21
    });
    journals.push({
      key: 'pph21',
      suffix: 'PPH21',
      title: `Pengakuan Hutang PPh 21 & Biaya PPh 21 Periode ${periodLabel} (${payrollNumber})`,
      referenceNo: `${payrollNumber}-PPH21`,
      lines: lines3
    });
  }

  return journals;
}

/**
 * Bangun baris Jurnal Penggajian yang 100% seimbang (Total Debit === Total Credit).
 */
export function buildPayrollJournalLines({
  payrollNumber,
  periodLabel,
  items = [],
  coaList = [],
  settings = DEFAULT_PAYROLL_SETTINGS
}) {
  const coaCfg = { ...DEFAULT_PAYROLL_SETTINGS.coa, ...(settings?.coa || {}) };
  const findName = (code, fb) => coaList.find(c => c.code === code)?.name || fb;

  const totalCashSalaryGross = items.reduce(
    (s, it) => s + (Number(it.baseSalary) || 0) + (Number(it.allowances) || 0) + (Number(it.overtimeBonus) || 0) + (Number(it.otherAdditions) || 0) + (Number(it.bpjsAllowance) || 0) + (Number(it.taxAllowance) || 0) - (Number(it.otherDeductions) || 0),
    0
  );
  const totalBpjsCompany = items.reduce((s, it) => s + (Number(it.totalBpjsCompany) || 0), 0);
  const totalNetPay = items.reduce((s, it) => s + (Number(it.netPay) || 0), 0);
  const totalPph21 = items.reduce((s, it) => s + (Number(it.pph21Amount) || 0), 0);
  const totalBpjsKes = items.reduce((s, it) => s + (Number(it.bpjsKesCompany) || 0) + (Number(it.bpjsKesEmp) || 0), 0);
  const totalBpjsTk = items.reduce(
    (s, it) =>
      s +
      (Number(it.bpjsJhtCompany) || 0) +
      (Number(it.bpjsJhtEmp) || 0) +
      (Number(it.bpjsJpCompany) || 0) +
      (Number(it.bpjsJpEmp) || 0) +
      (Number(it.bpjsJkk) || 0) +
      (Number(it.bpjsJkm) || 0),
    0
  );
  const totalLoanDed = items.reduce((s, it) => s + (Number(it.loanDeduction) || 0), 0);

  const lines = [];

  if (totalCashSalaryGross > 0) {
    lines.push({
      accountCode: coaCfg.salaryExpenseCode,
      accountName: findName(coaCfg.salaryExpenseCode, 'Beban Gaji & Tunjangan'),
      description: `Beban Gaji & Tunjangan ${periodLabel} (${payrollNumber})`,
      debit: totalCashSalaryGross,
      credit: 0
    });
  }

  if (totalBpjsCompany > 0) {
    lines.push({
      accountCode: coaCfg.bpjsExpenseCode,
      accountName: findName(coaCfg.bpjsExpenseCode, 'Beban Tunjangan BPJS Perusahaan'),
      description: `Beban BPJS Perusahaan ${periodLabel} (${payrollNumber})`,
      debit: totalBpjsCompany,
      credit: 0
    });
  }

  if (totalNetPay > 0) {
    lines.push({
      accountCode: coaCfg.salaryPayableCode,
      accountName: findName(coaCfg.salaryPayableCode, 'Hutang Gaji'),
      description: `Hutang Gaji Bersih (Take Home Pay) ${periodLabel}`,
      debit: 0,
      credit: totalNetPay
    });
  }

  if (totalPph21 > 0) {
    lines.push({
      accountCode: coaCfg.pph21PayableCode,
      accountName: findName(coaCfg.pph21PayableCode, 'Hutang Pajak PPh 21'),
      description: `Hutang PPh 21 Karyawan ${periodLabel}`,
      debit: 0,
      credit: totalPph21
    });
  }

  if (totalBpjsKes > 0) {
    lines.push({
      accountCode: coaCfg.bpjsKesPayableCode,
      accountName: findName(coaCfg.bpjsKesPayableCode, 'Hutang BPJS Kesehatan'),
      description: `Titipan & Iuran BPJS Kesehatan ${periodLabel}`,
      debit: 0,
      credit: totalBpjsKes
    });
  }

  if (totalBpjsTk > 0) {
    lines.push({
      accountCode: coaCfg.bpjsTkPayableCode,
      accountName: findName(coaCfg.bpjsTkPayableCode, 'Hutang BPJS Ketenagakerjaan'),
      description: `Titipan & Iuran BPJS Ketenagakerjaan ${periodLabel}`,
      debit: 0,
      credit: totalBpjsTk
    });
  }

  if (totalLoanDed > 0) {
    lines.push({
      accountCode: coaCfg.employeeLoanReceivableCode,
      accountName: findName(coaCfg.employeeLoanReceivableCode, 'Piutang Karyawan'),
      description: `Potongan Cicilan Pinjaman Karyawan ${periodLabel}`,
      debit: 0,
      credit: totalLoanDed
    });
  }

  return lines;
}

