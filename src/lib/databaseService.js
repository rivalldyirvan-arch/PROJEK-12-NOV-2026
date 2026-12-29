import { getSupabase } from './supabase.js';
import { INITIAL_USERS, INITIAL_ROLES } from './initialUsers.js';
import { INITIAL_COA, INITIAL_PRODUCTS } from './initialData.js';
import {
  normalizeTaxConfig,
  validateTaxConfiguration,
  resolveSalesTaxAccounts
} from './taxConfigService.js';
import { INITIAL_ASSET_CATEGORIES, calculateCommercialDepreciationSchedule, calculateTaxDepreciationSchedule } from './assetCalculator.js';
import {
  DEFAULT_COA_MAPPINGS,
  DEFAULT_JOURNAL_SEQUENCES,
  getDefaultPeriods,
  getPeriodCodeFromDate,
  validateJournalEntry,
  buildReversalLines,
  generateJournalNumber,
  isEffectivePostedStatus,
  canEditManualJournal
} from './accountingService.js';
import {
  generatePaymentNumber,
  validatePeriodNotLocked,
  validatePaymentCreation,
  validateInvoiceCanBeDeletedOrVoided,
  calculateInvoiceStatusFromAllocations,
  buildTwoStepPaymentJournalLines
} from './paymentService.js';
import {
  DEFAULT_PAYROLL_SETTINGS,
  buildPayrollJournalLines,
  buildSeparatedPayrollJournals
} from './payrollService.js';
import {
  loadInvoiceTemplateSettings,
  saveInvoiceTemplateSettings
} from './invoiceTemplateService.js';

/**
 * OPS-02: Penanganan error tulis Supabase secara eksplisit.
 * Selalu melempar Error untuk tabel keuangan.
 * Fallback ke localStorage HANYA diizinkan jika non-produksi DAN VITE_DEMO_MODE=true.
 */
const isExplicitDemoFallbackAllowed = () =>
  !import.meta.env?.PROD && String(import.meta.env?.VITE_DEMO_MODE || '').toLowerCase() === 'true';

function handleFinancialWriteError(context, err) {
  const msg = err?.message || String(err || 'Kesalahan database tidak diketahui');
  console.error(`[OPS-02 Supabase Write Error] ${context}:`, msg);
  if (!isExplicitDemoFallbackAllowed()) {
    throw new Error(`Gagal menyimpan ${context} ke server Supabase: ${msg}`);
  }
}

const STORAGE_KEYS = {
  COA: 'app_coa_data',
  VENDORS: 'app_vendors_data',
  PURCHASES: 'app_purchases_data',
  PRODUCTS: 'app_products_data',
  TAX: 'app_tax_data',
  USERS: 'app_users_data',
  ROLES: 'app_roles_data',
  VENDOR_DEPOSITS: 'app_vendor_deposits_data',
  PAYMENT_TRANSACTIONS: 'app_payment_transactions_data',
  PURCHASES_PAYMENTS: 'app_purchases_payments_data',
  FIXED_ASSETS: 'app_fixed_assets_data',
  ASSET_CATEGORIES: 'app_asset_categories_data',
  JOURNAL_ENTRIES: 'app_journal_entries_data',
  ASSET_MOVEMENTS: 'app_asset_movements_data',
  ASSET_DISPOSALS: 'app_asset_disposals_data',
  ASSET_POSTINGS: 'app_asset_postings_data',
  ASSET_AUDIT_LOGS: 'app_asset_audit_logs_data',
  ACCOUNTING_PERIODS: 'app_accounting_periods_data',
  JOURNAL_SEQUENCES: 'app_journal_sequences_data',
  COA_MAPPINGS: 'app_coa_mappings_data',
  AUDIT_LOGS: 'app_audit_logs_data',
  DOCUMENTS: 'app_documents_data',
  CUSTOMERS: 'app_customers_data',
  SALES_INVOICES: 'app_sales_invoices_data',
  OPERATIONAL_EXPENSES: 'app_operational_expenses_data',
  CASH_BANK_TX: 'app_cash_bank_tx_data',
  TOURS: 'app_tours_data',
  TOUR_ITINERARIES: 'app_tour_itineraries_data',
  TOUR_BUDGETS: 'app_tour_budgets_data',
  TOUR_BOOKINGS: 'app_tour_bookings_data',
  TAX_SETTINGS: 'app_tax_settings_data',
  PAYMENTS: 'app_payments_data',
  PAYMENT_ALLOCATIONS: 'app_payment_allocations_data',
  EMPLOYEES: 'app_employees_data',
  EMPLOYEE_LOANS: 'app_employee_loans_data',
  PAYROLL_RUNS: 'app_payroll_runs_data',
  PAYROLL_SETTINGS: 'app_payroll_settings_data'
};

export const DEFAULT_TAX_SETTINGS = normalizeTaxConfig({});

export async function fetchTaxSettings(coaList = []) {
  const saved = getLocal(STORAGE_KEYS.TAX_SETTINGS, null);
  if (saved && typeof saved === 'object') {
    return normalizeTaxConfig(saved, coaList);
  }
  const mappings = await fetchCoaMappings();
  const ppnIn = mappings.find(m => m.mappingKey === 'default_ppn_masukan')?.accountCode;
  const ppnOut = mappings.find(m => m.mappingKey === 'default_ppn_keluaran')?.accountCode;
  const pph23 = mappings.find(m => m.mappingKey === 'default_pph23_payable')?.accountCode;
  return normalizeTaxConfig({
    ppnMasukanAccountCode: ppnIn && ppnIn !== '1-1007' ? ppnIn : '',
    ppnKeluaranAccountCode: ppnOut || '2-1006',
    pph23AccountCode: pph23 || '2-1011'
  }, coaList);
}

export async function saveTaxSettings(settings, currentUser = null, coaList = []) {
  const prev = getLocal(STORAGE_KEYS.TAX_SETTINGS, null);
  const normalized = normalizeTaxConfig(settings, coaList);

  if (Array.isArray(coaList) && coaList.length > 0) {
    const check = validateTaxConfiguration(normalized, coaList);
    if (!check.isValid) {
      throw new Error(check.errors.join(' '));
    }
  }

  const nowIso = new Date().toISOString();
  const actor = currentUser?.fullName || 'Admin';
  const prevHistory = Array.isArray(prev?.changeHistory) ? prev.changeHistory : (normalized.changeHistory || []);
  const historyEntry = {
    id: `txh-${Date.now()}`,
    timestamp: nowIso,
    actor,
    summary: `PPN Masukan: ${normalized.ppnMasukanAccountCode || '-'}, PPN Keluaran: ${normalized.ppnKeluaranAccountCode || '-'}, AP: ${normalized.purchaseMapping?.apAccountCode || '-'}, AR: ${normalized.salesMapping?.arAccountCode || '-'}`
  };

  const merged = {
    ...normalized,
    updatedAt: nowIso,
    updatedBy: actor,
    changeHistory: [historyEntry, ...prevHistory].slice(0, 50)
  };
  setLocal(STORAGE_KEYS.TAX_SETTINGS, merged);

  // Sinkronkan juga ke coa_default_mappings agar konsisten di Supabase & modul akuntansi
  try {
    const mappings = await fetchCoaMappings();
    const syncList = [
      { key: 'default_ppn_masukan', code: merged.ppnMasukanAccountCode },
      { key: 'default_ppn_keluaran', code: merged.ppnKeluaranAccountCode },
      { key: 'default_pph23_payable', code: merged.pph23AccountCode }
    ];
    for (const item of syncList) {
      const existing = mappings.find(m => m.mappingKey === item.key);
      if (existing && item.code && existing.accountCode !== item.code) {
        await saveCoaMapping({ ...existing, accountCode: item.code }, currentUser);
      }
    }
  } catch (err) {
    console.warn('Sinkronisasi taxSettings ke coa_default_mappings gagal:', err);
  }

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: actor,
    action: 'UPDATE_TAX_SETTINGS',
    entityType: 'tax_settings',
    entityId: 'global-tax-config',
    referenceNo: 'TAX-CFG',
    beforeData: prev ? { ppnMasukan: prev.ppnMasukanAccountCode, ppnKeluaran: prev.ppnKeluaranAccountCode } : null,
    afterData: { ppnMasukan: merged.ppnMasukanAccountCode, ppnKeluaran: merged.ppnKeluaranAccountCode },
    reason: historyEntry.summary
  });

  return merged;
}

// Local storage helpers (only for offline / demo mode)
const getLocal = (key, fallback = []) => {
  try {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : fallback;
  } catch (e) {
    console.error('Error reading localStorage', e);
    return fallback;
  }
};

const setLocal = (key, data) => {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.error('Error writing localStorage', e);
  }
};

// Clear any dummy cache in local storage when Supabase is active
export function clearLocalDummyCache() {
  localStorage.removeItem(STORAGE_KEYS.PURCHASES);
  localStorage.removeItem(STORAGE_KEYS.TAX);
  localStorage.removeItem(STORAGE_KEYS.VENDORS);
  localStorage.removeItem(STORAGE_KEYS.COA);
}

// Test Supabase Connection
export async function testSupabaseConnection() {
  const supabase = getSupabase();
  if (!supabase) {
    return { connected: false, message: 'Supabase URL & Anon Key belum dikonfigurasi.' };
  }

  try {
    const { error } = await supabase.from('coa').select('code').limit(1);
    if (error) {
      return { connected: false, message: `Error Supabase: ${error.message}` };
    }
    // Clear dummy cache when Supabase is active!
    clearLocalDummyCache();
    return { connected: true, message: 'Koneksi ke Supabase aktif dan berhasil!' };
  } catch (err) {
    return { connected: false, message: `Gagal terhubung: ${err.message}` };
  }
}

// ==============================================================================
// 1. MODUL CHART OF ACCOUNTS (COA)
// ==============================================================================
export async function fetchCOA() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('coa').select('*').order('code', { ascending: true });
      if (!error && data) {
        return data.map(item => ({
          id: item.id,
          code: item.code,
          name: item.name,
          category: item.category,
          subCategory: item.sub_category,
          normalBalance: item.normal_balance,
          level: item.level,
          parentCode: item.parent_code,
          balance: Number(item.balance || 0),
          isActive: item.is_active
        }));
      }
      if (error) {
        console.error('Supabase fetch COA error:', error.message);
      }
    } catch (err) {
      console.warn('Error reading COA from Supabase:', err);
    }
  }

  const localCoa = getLocal(STORAGE_KEYS.COA, []);
  const hasLegacyCoa = Array.isArray(localCoa) && localCoa.some(c => c.code === '1101' || c.code === '2101') && !localCoa.some(c => c.code === '1-1001');
  if (!localCoa || localCoa.length === 0 || hasLegacyCoa) {
    setLocal(STORAGE_KEYS.COA, INITIAL_COA);
    return INITIAL_COA;
  }
  return localCoa;
}

export async function saveCOAAccount(account) {
  const supabase = getSupabase();
  const id = account.id || account.code;
  const newAccount = { ...account, id };

  if (supabase) {
    try {
      const dbPayload = {
        id: newAccount.id,
        code: newAccount.code,
        name: newAccount.name,
        category: newAccount.category,
        sub_category: newAccount.subCategory,
        normal_balance: newAccount.normalBalance,
        level: newAccount.level || 3,
        parent_code: newAccount.parentCode || null,
        balance: Number(newAccount.balance || 0),
        is_active: newAccount.isActive !== false
      };
      const { error } = await supabase.from('coa').upsert(dbPayload);
      if (error) console.error('Supabase upsert COA error:', error);
      return newAccount;
    } catch (err) {
      console.error('Error saving COA to Supabase:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.COA, []);
  const index = localList.findIndex(a => a.id === id || a.code === account.code);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newAccount;
  } else {
    updated = [newAccount, ...localList];
  }
  setLocal(STORAGE_KEYS.COA, updated);
  return newAccount;
}

export async function deleteCOAAccount(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('coa').delete().eq('id', id);
      return true;
    } catch (err) {
      console.error('Supabase delete COA error:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.COA, []);
  const filtered = localList.filter(a => a.id !== id && a.code !== id);
  setLocal(STORAGE_KEYS.COA, filtered);
  return true;
}

// ==============================================================================
// 2. MODUL MASTER SUPPLIER / VENDOR
// ==============================================================================
export async function fetchVendors() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('vendors').select('*').order('code', { ascending: true });
      if (!error && data) {
        return data.map(item => ({
          id: item.id,
          code: item.code,
          name: item.name,
          type: item.type,
          category: item.category,
          npwp: item.npwp,
          hasNpwp: item.has_npwp,
          address: item.address,
          city: item.city,
          picName: item.pic_name,
          picEmail: item.pic_email,
          picPhone: item.pic_phone,
          bankName: item.bank_name,
          bankAccount: item.bank_account,
          bankAccountHolder: item.bank_account_holder,
          paymentTerm: item.payment_term,
          status: item.status,
          notes: item.notes
        }));
      }
      if (error) console.error('Supabase fetch vendors error:', error.message);
    } catch (err) {
      console.warn('Error reading vendors from Supabase:', err);
    }
  }

  return getLocal(STORAGE_KEYS.VENDORS, []);
}

export async function saveVendor(vendor) {
  const supabase = getSupabase();
  const id = vendor.id || `vnd-${Date.now()}`;
  const newVendor = { ...vendor, id };

  if (supabase) {
    try {
      const dbPayload = {
        id: newVendor.id,
        code: newVendor.code,
        name: newVendor.name,
        type: newVendor.type,
        category: newVendor.category,
        npwp: newVendor.npwp || '',
        has_npwp: !!newVendor.hasNpwp,
        address: newVendor.address || '',
        city: newVendor.city || '',
        pic_name: newVendor.picName || '',
        pic_email: newVendor.picEmail || '',
        pic_phone: newVendor.picPhone || '',
        bank_name: newVendor.bankName || '',
        bank_account: newVendor.bankAccount || '',
        bank_account_holder: newVendor.bankAccountHolder || '',
        payment_term: newVendor.paymentTerm || 'Net 30',
        status: newVendor.status || 'Aktif',
        notes: newVendor.notes || ''
      };
      const { error } = await supabase.from('vendors').upsert(dbPayload);
      if (error) console.error('Supabase upsert vendor error:', error);
      return newVendor;
    } catch (err) {
      console.error('Error saving vendor to Supabase:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.VENDORS, []);
  const index = localList.findIndex(v => v.id === id);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newVendor;
  } else {
    updated = [newVendor, ...localList];
  }
  setLocal(STORAGE_KEYS.VENDORS, updated);
  return newVendor;
}

export async function deleteVendor(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('vendors').delete().eq('id', id);
      return true;
    } catch (err) {
      console.error('Supabase delete vendor error:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.VENDORS, []);
  const filtered = localList.filter(v => v.id !== id);
  setLocal(STORAGE_KEYS.VENDORS, filtered);
  return true;
}

// ==============================================================================
// 3. MODUL PEMBELIAN & PENGAJUAN (PURCHASE REQUESTS)
// ==============================================================================
export async function fetchPurchaseRequests() {
  const supabase = getSupabase();
  const paymentMeta = getLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, {});

  if (supabase) {
    try {
      const { data, error } = await supabase.from('purchase_requests').select('*').order('request_date', { ascending: false });
      if (!error && data) {
        return data.map(item => {
          const meta = paymentMeta[item.id] || paymentMeta[item.request_number] || {};
          const origPayable = Number(item.total_payable || 0);
          return {
            id: item.id,
            requestNumber: item.request_number,
            requestDate: item.request_date,
            dueDate: item.due_date,
            requesterName: item.requester_name,
            department: item.department,
            vendorId: item.vendor_id,
            vendorName: item.vendor_name,
            title: item.title,
            description: item.description,
            subtotal: Number(item.subtotal || 0),
            discount: Number(item.discount || 0),
            dpp: Number(item.dpp || 0),
            ppnRate: Number(item.ppn_rate || 0),
            ppnAmount: Number(item.ppn_amount || 0),
            hasPph: item.has_pph !== undefined ? Boolean(item.has_pph) : (item.pph_type && item.pph_type !== 'Non-PPh' && Number(item.pph_amount || 0) > 0),
            pphType: item.pph_type,
            pphRate: Number(item.pph_rate || 0),
            pphAmount: Number(item.pph_amount || 0),
            pphCoaAccount: item.pph_coa_account || '',
            totalPayable: origPayable,
            remainingPayable: meta.remainingPayable !== undefined ? Number(meta.remainingPayable) : (item.status === 'Lunas' ? 0 : origPayable),
            paidAmount: meta.paidAmount !== undefined ? Number(meta.paidAmount) : (item.status === 'Lunas' ? origPayable : 0),
            paymentHistory: meta.paymentHistory || [],
            grandTotal: Number(item.grand_total || 0),
            status: item.status,
            approvalDate: item.approval_date,
            approvedBy: item.approved_by,
            coaDebitAccount: item.coa_debit_account,
            coaCreditAccount: item.coa_credit_account,
            tourCode: item.tour_code || '',
            salesInvoiceId: item.sales_invoice_id || '',
            salesInvoiceNumber: item.sales_invoice_number || '',
            items: (item.items || []).map(it => ({
              ...it,
              taxRate: it.taxRate !== undefined ? Number(it.taxRate) : (Number(item.ppn_rate) || 0)
            }))
          };
        });
      }
      if (error) console.error('Supabase fetch purchase requests error:', error.message);
    } catch (err) {
      console.warn('Error reading purchase requests from Supabase:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.PURCHASES, []);
  return localList.map(item => {
    const meta = paymentMeta[item.id] || paymentMeta[item.requestNumber] || {};
    const origPayable = Number(item.totalPayable || 0);
    return {
      ...item,
      hasPph: item.hasPph !== undefined ? Boolean(item.hasPph) : (item.pphType && item.pphType !== 'Non-PPh' && Number(item.pphAmount || 0) > 0),
      remainingPayable: meta.remainingPayable !== undefined ? Number(meta.remainingPayable) : (item.status === 'Lunas' ? 0 : origPayable),
      paidAmount: meta.paidAmount !== undefined ? Number(meta.paidAmount) : (item.status === 'Lunas' ? origPayable : 0),
      paymentHistory: meta.paymentHistory || item.paymentHistory || [],
      items: (item.items || []).map(it => ({
        ...it,
        taxRate: it.taxRate !== undefined ? Number(it.taxRate) : (Number(item.ppnRate) || 0)
      }))
    };
  });
}

export async function savePurchaseRequest(pr) {
  const supabase = getSupabase();
  const id = pr.id || `pr-${Date.now()}`;
  const newPR = { ...pr, id };

  // Save payment metadata if present
  if (newPR.remainingPayable !== undefined || newPR.paymentHistory) {
    const paymentMeta = getLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, {});
    paymentMeta[newPR.id] = {
      remainingPayable: newPR.remainingPayable,
      paidAmount: newPR.paidAmount,
      paymentHistory: newPR.paymentHistory || []
    };
    if (newPR.requestNumber) {
      paymentMeta[newPR.requestNumber] = paymentMeta[newPR.id];
    }
    setLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, paymentMeta);
  }

  if (supabase) {
    try {
      const dbPayload = {
        id: newPR.id,
        request_number: newPR.requestNumber,
        request_date: newPR.requestDate,
        due_date: newPR.dueDate || null,
        requester_name: newPR.requesterName,
        department: newPR.department,
        vendor_id: newPR.vendorId || null,
        vendor_name: newPR.vendorName,
        title: newPR.title,
        description: newPR.description || '',
        subtotal: Number(newPR.subtotal || 0),
        discount: Number(newPR.discount || 0),
        dpp: Number(newPR.dpp || 0),
        ppn_rate: Number(newPR.ppnRate || 0),
        ppn_amount: Number(newPR.ppnAmount || 0),
        pph_type: newPR.pphType || 'Non-PPh',
        pph_rate: Number(newPR.pphRate || 0),
        pph_amount: Number(newPR.pphAmount || 0),
        total_payable: Number(newPR.totalPayable || 0),
        grand_total: Number(newPR.grandTotal || 0),
        status: newPR.status || 'Draft',
        approval_date: newPR.approvalDate || null,
        approved_by: newPR.approvedBy || null,
        coa_debit_account: newPR.coaDebitAccount || null,
        coa_credit_account: newPR.coaCreditAccount || null,
        tour_code: newPR.tourCode || null,
        sales_invoice_id: newPR.salesInvoiceId || null,
        sales_invoice_number: newPR.salesInvoiceNumber || null,
        items: newPR.items || []
      };
      let { error } = await supabase.from('purchase_requests').upsert(dbPayload);

      // Fallback otomatis jika kolom sales_invoice_* / tour_code belum ditambahkan di Supabase
      if (error && (error.message?.includes('sales_invoice') || error.message?.includes('tour_code') || error.code === 'PGRST204')) {
        const { sales_invoice_id: _sId, sales_invoice_number: _sNo, ...withoutSales } = dbPayload;
        let retryRes = await supabase.from('purchase_requests').upsert(withoutSales);
        if (retryRes.error && (retryRes.error.message?.includes('tour_code') || retryRes.error.code === 'PGRST204')) {
          const { tour_code: _omitted, ...legacyPayload } = withoutSales;
          retryRes = await supabase.from('purchase_requests').upsert(legacyPayload);
        }
        error = retryRes.error;
      }

      if (error) {
        console.error('Supabase upsert purchase request error:', error.message);
        const isMissingTable =
          error.code === '42P01' ||
          error.code === 'PGRST205' ||
          error.message?.toLowerCase().includes('does not exist');
        if (!isMissingTable) {
          if (error.code === '23505' || error.message?.includes('request_number')) {
            throw new Error(`Nomor Pengajuan "${newPR.requestNumber}" sudah terdaftar. Silakan gunakan nomor baru.`);
          }
          throw new Error(`Gagal menyimpan pengajuan ke Supabase: ${error.message}`);
        }
      } else {
        // Auto-sync tax record if PR has PPh and is approved or marked paid
        if (newPR.pphType && newPR.pphType !== 'Non-PPh' && newPR.pphAmount > 0) {
          await autoSyncTaxRecordFromPurchase(newPR);
        }
        return newPR;
      }
    } catch (err) {
      if (err?.message?.includes('Nomor Pengajuan') || err?.message?.includes('Gagal menyimpan pengajuan')) {
        throw err;
      }
      handleFinancialWriteError('purchase_requests (upsert)', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.PURCHASES, []);
  const index = localList.findIndex(p => p.id === id);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newPR;
  } else {
    updated = [newPR, ...localList];
  }
  setLocal(STORAGE_KEYS.PURCHASES, updated);

  if (newPR.pphType && newPR.pphType !== 'Non-PPh' && newPR.pphAmount > 0) {
    await autoSyncTaxRecordFromPurchase(newPR);
  }

  return newPR;
}

export async function deletePurchaseRequest(id, options = {}) {
  const {
    reverseJournal = false,
    pr: passedPR = null,
    reason = '',
    currentUser = null
  } = options;
  const supabase = getSupabase();

  // ---- Aturan Tahap 3.1: Tolak hapus/batal jika PR masih punya pembayaran aktif ----
  const [existingPayments, existingAllocations] = await Promise.all([
    fetchPayments(),
    fetchPaymentAllocations()
  ]);
  const delCheck = validateInvoiceCanBeDeletedOrVoided({ id }, 'purchase', existingPayments, existingAllocations);
  if (!delCheck.ok) {
    throw new Error(delCheck.message);
  }

  // ---- Ambil data PR sebelum diubah menjadi Ditolak (dari argumen, localStorage, atau Supabase) ----
  let prToCancel = passedPR;
  if (!prToCancel) {
    try {
      const allPR = getLocal(STORAGE_KEYS.PURCHASES, []);
      prToCancel = allPR.find(p => p.id === id) || null;
    } catch (e) {
      console.warn('Tidak bisa baca data PR lokal sebelum pembatalan:', e);
    }
  }
  if (!prToCancel && supabase) {
    try {
      const { data } = await supabase.from('purchase_requests').select('*').eq('id', id).maybeSingle();
      if (data) {
        prToCancel = {
          id: data.id,
          requestNumber: data.request_number,
          requestDate: data.request_date,
          dueDate: data.due_date,
          requesterName: data.requester_name,
          department: data.department,
          vendorId: data.vendor_id,
          vendorName: data.vendor_name,
          title: data.title,
          description: data.description || '',
          subtotal: Number(data.subtotal || 0),
          discount: Number(data.discount || 0),
          dpp: Number(data.dpp || 0),
          ppnRate: Number(data.ppn_rate || 0),
          ppnAmount: Number(data.ppn_amount || 0),
          pphType: data.pph_type || 'Non-PPh',
          pphRate: Number(data.pph_rate || 0),
          pphAmount: Number(data.pph_amount || 0),
          totalPayable: Number(data.total_payable || 0),
          grandTotal: Number(data.grand_total || 0),
          status: data.status,
          coaDebitAccount: data.coa_debit_account,
          coaCreditAccount: data.coa_credit_account,
          items: data.items || [],
          paidAmount: Number(data.paid_amount || 0),
          paymentHistory: data.payment_history || []
        };
      }
    } catch (e) {
      console.warn('Tidak bisa baca data PR Supabase sebelum pembatalan:', e);
    }
  }

  const reqNo = prToCancel?.requestNumber || '';
  const prevStatus = prToCancel?.status || 'Unknown';
  const cancelReason = reason || `Pengajuan pembelian ${reqNo || id} dibatalkan (Hapus Pengajuan -> Status Ditolak)`;

  // ---- Jika PR Lunas: Reversal saldo Kas/Bank jika ada paymentHistory ----
  if (reverseJournal && prToCancel) {
    try {
      const coaAll = await fetchCOA();
      const lastPayment = Array.isArray(prToCancel.paymentHistory) && prToCancel.paymentHistory.length > 0
        ? prToCancel.paymentHistory.find(h => Number(h.allocatedAmount) > 0)
        : null;
      if (lastPayment && lastPayment.accountCode) {
        const cashBankAcc = coaAll.find(a => a.code === lastPayment.accountCode);
        if (cashBankAcc && Number(cashBankAcc.balance || 0) > 0) {
          await saveCOAAccount({
            ...cashBankAcc,
            balance: Number(cashBankAcc.balance || 0) + Number(lastPayment.allocatedAmount || 0)
          });
        }
      }
    } catch (err) {
      console.warn('Gagal reversal saldo Kas/Bank saat pembatalan PR Lunas:', err);
    }
  }

  // ---- OTOMATIS REVERSAL SELURUH JURNAL UMUM TERKAIT (Audit Trail Utuh, Netral ke Semua Laporan) ----
  const journalResult = await voidOrReverseSourceJournals({
    sourceId: id,
    referenceNo: reqNo,
    reason: cancelReason,
    currentUser,
    forceReversal: true
  });

  // ---- OTOMATIS HAPUS TAX RECORD TERKAIT (PPh batal diakui jika PR ditolak) ----
  if (reqNo) {
    try {
      const taxList = await fetchTaxRecords();
      const relatedTaxes = taxList.filter(t => t.referenceNo === reqNo && t.sourceModule === 'Pembelian');
      for (const taxItem of relatedTaxes) {
        await deleteTaxRecord(taxItem.id);
      }
    } catch (err) {
      console.warn('Gagal hapus tax record saat pembatalan PR:', err);
    }
  }

  // ---- TIDAK ADA PENGHILANGAN DATA: Ubah status PR menjadi 'Ditolak' di Supabase & localStorage ----
  const totalPayable = Number(prToCancel?.totalPayable || prToCancel?.grandTotal || 0);
  const nowIso = new Date().toISOString();
  const rejectedPR = prToCancel
    ? {
        ...prToCancel,
        status: 'Ditolak',
        paidAmount: 0,
        remainingPayable: totalPayable,
        updatedAt: nowIso
      }
    : { id, status: 'Ditolak', paidAmount: 0, remainingPayable: 0, updatedAt: nowIso };

  if (supabase) {
    try {
      await supabase
        .from('purchase_requests')
        .update({
          status: 'Ditolak',
          paid_amount: 0,
          remaining_payable: totalPayable,
          updated_at: nowIso
        })
        .eq('id', id);
    } catch (err) {
      console.error('Supabase update purchase status to Ditolak error:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.PURCHASES, []);
  const existsLocal = localList.some(p => p.id === id);
  const updatedLocal = existsLocal
    ? localList.map(p => (p.id === id ? rejectedPR : p))
    : [rejectedPR, ...localList];
  setLocal(STORAGE_KEYS.PURCHASES, updatedLocal);

  const paymentMeta = getLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, {});
  paymentMeta[id] = {
    ...(paymentMeta[id] || {}),
    paidAmount: 0,
    remainingPayable: totalPayable
  };
  setLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, paymentMeta);

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Sistem',
    action: 'REJECT_PURCHASE_REQUEST',
    entityType: 'purchase_requests',
    entityId: id,
    referenceNo: reqNo || id,
    beforeData: { status: prevStatus },
    afterData: { status: 'Ditolak', reversedJournals: journalResult.affectedCount },
    reason: cancelReason
  });

  return rejectedPR;
}

// Auto sync tax record when PR has PPh (Hutang PPh diakui saat status Lunas berdasarkan tanggal pembayaran)
async function autoSyncTaxRecordFromPurchase(pr) {
  const taxList = await fetchTaxRecords();
  const existing = taxList.find(t => t.referenceNo === pr.requestNumber);
  
  // Jika pengajuan belum Lunas, jangan akui hutang PPh dulu (hapus jika pernah tersimpan)
  if (pr.status !== 'Lunas') {
    if (existing && existing.sourceModule === 'Pembelian') {
      await deleteTaxRecord(existing.id);
    }
    return;
  }

  // Jika Lunas: Tentukan masa/bulan pajak berdasarkan tanggal pembayaran pelunasan
  const lastPayment = Array.isArray(pr.paymentHistory) && pr.paymentHistory.length > 0 ? pr.paymentHistory[0] : null;
  const payDate = lastPayment?.paymentDate || pr.paymentDate || new Date().toISOString().slice(0, 10);
  const d = new Date(payDate);
  const month = d.getMonth() + 1;
  const year = d.getFullYear();

  const taxRecord = {
    id: existing ? existing.id : `tax-auto-${pr.id}`,
    taxType: pr.pphType,
    taxPeriodMonth: month,
    taxPeriodYear: year,
    transactionDate: payDate,
    referenceNo: pr.requestNumber,
    sourceModule: 'Pembelian',
    vendorId: pr.vendorId || null,
    taxpayerName: pr.vendorName,
    taxpayerNpwp: '',
    hasNpwp: true,
    taxObjectCode: pr.pphType === 'PPh 23' ? '24-104-01' : (pr.pphType === 'PPh 4(2)' ? '28-401-01' : '21-100-02'),
    taxObjectDescription: `Pemotongan ${pr.pphType} atas pelunasan ${pr.title}`,
    grossAmount: Number(pr.subtotal || pr.dpp || 0),
    dppAmount: Number(pr.dpp || 0),
    taxRate: Number(pr.pphRate || 0),
    taxAmount: Number(pr.pphAmount || 0),
    billingId: existing?.billingId || '',
    ntpn: existing?.ntpn || '',
    paymentDate: payDate,
    status: existing?.status || 'Lunas / Disetor (NTPN)',
    notes: `Otomatis dibukukan pada masa ${month}/${year} dari Pelunasan PR ${pr.requestNumber} (Tgl Bayar: ${payDate})`
  };

  await saveTaxRecord(taxRecord);
}

// ==============================================================================
// 4. MODUL PAJAK PPH 21/22/23/25/4(2)
// ==============================================================================
export async function fetchTaxRecords() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('tax_records').select('*').order('transaction_date', { ascending: false });
      if (!error && data) {
        return data.map(item => ({
          id: item.id,
          taxType: item.tax_type,
          taxPeriodMonth: item.tax_period_month,
          taxPeriodYear: item.tax_period_year,
          transactionDate: item.transaction_date,
          referenceNo: item.reference_no,
          sourceModule: item.source_module,
          vendorId: item.vendor_id,
          taxpayerName: item.taxpayer_name,
          taxpayerNpwp: item.taxpayer_npwp,
          hasNpwp: item.has_npwp,
          taxObjectCode: item.tax_object_code,
          taxObjectDescription: item.tax_object_description,
          grossAmount: Number(item.gross_amount || 0),
          dppAmount: Number(item.dpp_amount || 0),
          taxRate: Number(item.tax_rate || 0),
          taxAmount: Number(item.tax_amount || 0),
          billingId: item.billing_id,
          ntpn: item.ntpn,
          paymentDate: item.payment_date,
          status: item.status,
          notes: item.notes
        }));
      }
      if (error) console.error('Supabase fetch tax records error:', error.message);
    } catch (err) {
      console.warn('Error reading tax records from Supabase:', err);
    }
  }

  return getLocal(STORAGE_KEYS.TAX, []);
}

export async function saveTaxRecord(record) {
  const supabase = getSupabase();
  const id = record.id || `tax-${Date.now()}`;
  const newRecord = { ...record, id };

  if (supabase) {
    try {
      const dbPayload = {
        id: newRecord.id,
        tax_type: newRecord.taxType,
        tax_period_month: Number(newRecord.taxPeriodMonth),
        tax_period_year: Number(newRecord.taxPeriodYear),
        transaction_date: newRecord.transactionDate,
        reference_no: newRecord.referenceNo || '',
        source_module: newRecord.sourceModule || 'Manual',
        vendor_id: newRecord.vendorId || null,
        taxpayer_name: newRecord.taxpayerName,
        taxpayer_npwp: newRecord.taxpayerNpwp || '',
        has_npwp: !!newRecord.hasNpwp,
        tax_object_code: newRecord.taxObjectCode || '',
        tax_object_description: newRecord.taxObjectDescription || '',
        gross_amount: Number(newRecord.grossAmount || 0),
        dpp_amount: Number(newRecord.dppAmount || 0),
        tax_rate: Number(newRecord.taxRate || 0),
        tax_amount: Number(newRecord.taxAmount || 0),
        billing_id: newRecord.billingId || '',
        ntpn: newRecord.ntpn || '',
        payment_date: newRecord.paymentDate || null,
        status: newRecord.status || 'Draft / Belum Disetor',
        notes: newRecord.notes || ''
      };
      const { error } = await supabase.from('tax_records').upsert(dbPayload);
      if (error) handleFinancialWriteError('tax_records (upsert)', error);
      return newRecord;
    } catch (err) {
      handleFinancialWriteError('tax_records (upsert)', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.TAX, []);
  const index = localList.findIndex(t => t.id === id);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newRecord;
  } else {
    updated = [newRecord, ...localList];
  }
  setLocal(STORAGE_KEYS.TAX, updated);
  return newRecord;
}

export async function deleteTaxRecord(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase.from('tax_records').delete().eq('id', id);
      if (error) handleFinancialWriteError('tax_records (delete)', error);
      return true;
    } catch (err) {
      handleFinancialWriteError('tax_records (delete)', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.TAX, []);
  const filtered = localList.filter(t => t.id !== id);
  setLocal(STORAGE_KEYS.TAX, filtered);
  return true;
}


// ==============================================================================
// 5. MODUL MASTER USER & ROLES (AUTHENTICATION & RBAC)
// ==============================================================================
export async function fetchUsers() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('app_users')
        .select('id, auth_user_id, email, full_name, role, department, phone, is_active, last_login')
        .order('created_at', { ascending: true });
      if (!error && data && data.length > 0) {
        return data.map(u => ({
          id: u.id,
          authUserId: u.auth_user_id || null,
          email: u.email,
          fullName: u.full_name,
          role: u.role,
          department: u.department,
          phone: u.phone,
          isActive: u.is_active !== false,
          lastLogin: u.last_login
        }));
      }
      if (error && error.code !== 'PGRST116') {
        console.warn('Note: app_users table in Supabase:', error.message);
      }
    } catch (err) {
      console.warn('Error reading app_users from Supabase:', err);
    }
  }

  let local = getLocal(STORAGE_KEYS.USERS, null);
  if (!local || local.length === 0) {
    local = INITIAL_USERS;
    setLocal(STORAGE_KEYS.USERS, local);
  }
  return local;
}

export async function saveUser(user) {
  const supabase = getSupabase();
  const id = user.id || `usr-${Date.now()}`;
  const newUser = { ...user, id };

  if (supabase) {
    try {
      const dbPayload = {
        id: newUser.id,
        auth_user_id: newUser.authUserId || null,
        email: newUser.email,
        full_name: newUser.fullName,
        role: newUser.role,
        department: newUser.department || '',
        phone: newUser.phone || '',
        is_active: newUser.isActive !== false,
        last_login: newUser.lastLogin || null
      };
      await supabase.from('app_users').upsert(dbPayload);
    } catch (err) {
      console.warn('Supabase upsert app_users error:', err);
    }
  }

  const localList = await fetchUsers();
  const index = localList.findIndex(u => u.id === id || u.email === user.email);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newUser;
  } else {
    updated = [...localList, newUser];
  }
  setLocal(STORAGE_KEYS.USERS, updated);
  return newUser;
}

export async function deleteUser(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('app_users').delete().eq('id', id);
    } catch (err) {
      console.warn('Supabase delete app_users error:', err);
    }
  }

  const localList = await fetchUsers();
  const filtered = localList.filter(u => u.id !== id);
  setLocal(STORAGE_KEYS.USERS, filtered);
  return true;
}

// ROLES
export async function fetchRoles() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('app_roles').select('*').order('name', { ascending: true });
      if (!error && data && data.length > 0) {
        return data.map(r => ({
          id: r.id,
          name: r.name,
          description: r.description,
          permissions: r.permissions || [],
          isSystem: r.is_system
        }));
      }
    } catch (err) {
      console.warn('Error reading app_roles from Supabase:', err);
    }
  }

  let local = getLocal(STORAGE_KEYS.ROLES, null);
  if (!local || local.length === 0) {
    local = INITIAL_ROLES;
    setLocal(STORAGE_KEYS.ROLES, local);
  }
  return local;
}

export async function saveRole(role) {
  const supabase = getSupabase();
  const id = role.id || `role-${Date.now()}`;
  const newRole = { ...role, id };

  if (supabase) {
    try {
      const dbPayload = {
        id: newRole.id,
        name: newRole.name,
        description: newRole.description || '',
        permissions: newRole.permissions || [],
        is_system: !!newRole.isSystem
      };
      await supabase.from('app_roles').upsert(dbPayload);
    } catch (err) {
      console.warn('Supabase upsert app_roles error:', err);
    }
  }

  const localList = await fetchRoles();
  const index = localList.findIndex(r => r.id === id || r.name === role.name);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newRole;
  } else {
    updated = [...localList, newRole];
  }
  setLocal(STORAGE_KEYS.ROLES, updated);
  return newRole;
}

export async function deleteRole(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('app_roles').delete().eq('id', id);
    } catch (err) {
      console.warn('Supabase delete app_roles error:', err);
    }
  }

  const localList = await fetchRoles();
  const filtered = localList.filter(r => r.id !== id);
  setLocal(STORAGE_KEYS.ROLES, filtered);
  return true;
}

// ==============================================================================
// 7. MODUL DEPOSIT VENDOR & AUDIT TRAIL PEMBAYARAN (LUNAS)
// ==============================================================================

export function fetchVendorDeposits() {
  return getLocal(STORAGE_KEYS.VENDOR_DEPOSITS, {});
}

export function getVendorDeposit(vendorId) {
  if (!vendorId) return { balance: 0, history: [] };
  const deposits = fetchVendorDeposits();
  return deposits[vendorId] || { balance: 0, history: [] };
}

export function updateVendorDeposit(vendorId, amountDelta, { referenceNo = '', memo = '', type = '' } = {}) {
  if (!vendorId) return null;
  const deposits = fetchVendorDeposits();
  const current = deposits[vendorId] || { balance: 0, history: [] };
  const newBalance = Math.max(0, (Number(current.balance) || 0) + Number(amountDelta || 0));
  const newEntry = {
    id: `dep-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    date: new Date().toISOString().slice(0, 10),
    amount: Math.abs(Number(amountDelta || 0)),
    type: type || (amountDelta >= 0 ? 'IN' : 'OUT'),
    referenceNo: referenceNo || '',
    memo: memo || '',
    createdAt: new Date().toISOString(),
    balanceAfter: newBalance
  };
  const updated = {
    ...deposits,
    [vendorId]: {
      balance: newBalance,
      history: [newEntry, ...(current.history || [])]
    }
  };
  setLocal(STORAGE_KEYS.VENDOR_DEPOSITS, updated);
  return updated[vendorId];
}

export function fetchPaymentTransactions() {
  return getLocal(STORAGE_KEYS.PAYMENT_TRANSACTIONS, []);
}

export function recordPaymentTransaction(tx) {
  const list = fetchPaymentTransactions();
  const newTx = {
    id: tx.id || `paytx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    createdAt: new Date().toISOString(),
    ...tx
  };
  setLocal(STORAGE_KEYS.PAYMENT_TRANSACTIONS, [newTx, ...list]);
  return newTx;
}

/**
 * Eksekusi Pembayaran Pengajuan (Single atau Batch Kelompok)
 */
export async function executePurchasePayment({
  prList = [],
  vendorId,
  vendorName,
  paymentDate,
  referenceNo,
  paymentMethod, // 'Kas' | 'Bank' | 'Deposit'
  accountCode,   // COA code (e.g. '1101', '1102')
  accountName = '',
  paidAmount = 0,
  depositUsed = 0,
  excessAmount = 0,
  approvedExcessAsDeposit = false,
  notes = '',
  currentUser
}) {
  if (!prList || prList.length === 0) {
    throw new Error('Tidak ada pengajuan yang dipilih untuk dibayar.');
  }

  // 1. Potong Saldo Akun COA jika Kas atau Bank
  let updatedCOA = null;
  if (paymentMethod === 'Kas' || paymentMethod === 'Bank') {
    if (accountCode && paidAmount > 0) {
      const coaAll = await fetchCOA();
      const targetAccount = coaAll.find(a => a.code === accountCode);
      if (targetAccount) {
        const curBal = Number(targetAccount.balance || 0);
        const newBal = Math.max(0, curBal - paidAmount);
        updatedCOA = await saveCOAAccount({
          ...targetAccount,
          balance: newBal
        });
      }
    }
  }

  // 2. Potong Deposit jika metode DEPOSIT
  if (paymentMethod === 'Deposit' && depositUsed > 0 && vendorId) {
    updateVendorDeposit(vendorId, -depositUsed, {
      referenceNo,
      memo: `Pembayaran ${prList.length} PR via Saldo Deposit (${prList.map(p => p.requestNumber).join(', ')})`,
      type: 'OUT'
    });
  }

  // 3. Tambah Deposit jika ada kelebihan pembayaran dan disetujui
  if (excessAmount > 0 && approvedExcessAsDeposit && vendorId) {
    updateVendorDeposit(vendorId, excessAmount, {
      referenceNo,
      memo: `Kelebihan pembayaran pelunasan PR ref ${referenceNo} dialokasikan ke Deposit Rekanan`,
      type: 'IN'
    });
  }

  // 4. Distribusikan Pembayaran ke masing-masing PR
  let fundAvailable = paymentMethod === 'Deposit' ? depositUsed : paidAmount;
  const updatedPRs = [];

  for (const pr of prList) {
    const curDue = Number(pr.remainingPayable !== undefined ? pr.remainingPayable : pr.totalPayable) || 0;
    const allocation = Math.min(fundAvailable, curDue);
    const newRemaining = Math.max(0, curDue - allocation);
    fundAvailable = Math.max(0, fundAvailable - allocation);

    const isFullyPaid = newRemaining === 0;
    const newStatus = isFullyPaid ? 'Lunas' : 'Sebagian Dibayar';

    const paymentRecord = {
      id: `pay-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      paymentDate,
      referenceNo,
      paymentMethod,
      accountCode: accountCode || (paymentMethod === 'Deposit' ? 'DEPOSIT' : ''),
      accountName: accountName || (paymentMethod === 'Deposit' ? 'Deposit Vendor' : ''),
      allocatedAmount: allocation,
      remainingPayable: newRemaining,
      status: newStatus,
      paidBy: currentUser?.fullName || 'Staff Keuangan',
      paidAt: new Date().toISOString(),
      notes: notes || ''
    };

    const existingHistory = Array.isArray(pr.paymentHistory) ? pr.paymentHistory : [];
    const updatedPRData = {
      ...pr,
      status: newStatus,
      remainingPayable: newRemaining,
      paidAmount: (Number(pr.paidAmount || 0)) + allocation,
      paymentHistory: [paymentRecord, ...existingHistory]
    };

    const saved = await savePurchaseRequest(updatedPRData);
    updatedPRs.push(saved);

    // Jika Lunas: Bukukan Jurnal Pelunasan Kas & Pengakuan Hutang PPh ke Buku Besar
    if (isFullyPaid) {
      try {
        const dpp = Number(pr.dpp) || Number(pr.subtotal) || 0;
        const ppn = Number(pr.ppnAmount) || 0;
        const pph = Number(pr.pphAmount) || 0;
        const grossPayable = dpp + ppn;
        const netPayable = Number(pr.totalPayable) || (grossPayable - pph);
        const taxSettings = await fetchTaxSettings();
        const pphMap = {
          'PPh 21': taxSettings.pph21AccountCode || '2-1010',
          'PPh 22': taxSettings.pph22AccountCode || '2-1006',
          'PPh 23': taxSettings.pph23AccountCode || '2-1011',
          'PPh 25': taxSettings.pph25AccountCode || '2-1006',
          'PPh 4(2)': taxSettings.pph42AccountCode || '2-1006'
        };
        const pphCoa = pr.pphCoaAccount || pphMap[pr.pphType] || '2-1006';
        const pphName = pr.pphType || 'PPh Withholding';

        const lines = [
          {
            accountCode: pr.coaCreditAccount || '2-1001',
            accountName: 'Hutang Usaha (Vendor)',
            description: `Pelunasan Hutang Usaha atas ${pr.requestNumber} (${pr.vendorName})`,
            debit: grossPayable,
            credit: 0
          }
        ];

        if (pph > 0) {
          lines.push({
            accountCode: pphCoa,
            accountName: `Hutang Pajak - ${pphName}`,
            description: `Pemotongan ${pphName} (${pr.pphRate || 0}%) atas ${pr.title}`,
            debit: 0,
            credit: pph
          });
        }

        lines.push({
          accountCode: accountCode || (paymentMethod === 'Kas' ? '1-1001' : '1-1002'),
          accountName: accountName || (paymentMethod === 'Kas' ? 'Kas' : 'Bank'),
          description: `Pembayaran Net via ${paymentMethod} kepada ${pr.vendorName}`,
          debit: 0,
          credit: netPayable
        });

        await saveJournalEntry({
          sourceModule: 'Pembelian (Pelunasan)',
          referenceId: pr.id,
          referenceNo: referenceNo || `PAY-${pr.requestNumber}`,
          entryDate: paymentDate,
          description: `Pelunasan Kas & Pemotongan PPh: ${pr.requestNumber} (${pr.vendorName})`,
          totalDebit: grossPayable,
          totalCredit: grossPayable,
          postedBy: currentUser?.fullName || 'Staff Keuangan',
          lines
        });
      } catch (err) {
        console.warn('Gagal memposting jurnal pelunasan:', err);
      }
    }
  }

  // 5. Simpan Audit Trail Transaksi Pembayaran
  const totalDue = prList.reduce((sum, p) => sum + (Number(p.remainingPayable !== undefined ? p.remainingPayable : p.totalPayable) || 0), 0);
  const auditTx = {
    referenceNo,
    paymentDate,
    vendorId,
    vendorName: vendorName || prList[0]?.vendorName || 'Rekanan',
    prNumbers: prList.map(p => p.requestNumber),
    prTitles: prList.map(p => p.title),
    paymentMethod,
    accountCode: accountCode || (paymentMethod === 'Deposit' ? 'DEPOSIT' : ''),
    accountName: accountName || (paymentMethod === 'Deposit' ? 'Deposit Vendor' : ''),
    nominalPengajuan: totalDue,
    nominalPembayaranAktual: paymentMethod === 'Deposit' ? depositUsed : paidAmount,
    depositUsed,
    excessAmount,
    approvedExcessAsDeposit: !!approvedExcessAsDeposit,
    selisih: totalDue - (paymentMethod === 'Deposit' ? depositUsed : paidAmount),
    finalStatus: updatedPRs.every(p => p.status === 'Lunas') ? 'Lunas' : 'Sebagian Dibayar',
    paidBy: currentUser?.fullName || 'Staff Keuangan',
    notes: notes || ''
  };

  recordPaymentTransaction(auditTx);

  return {
    success: true,
    updatedPRs,
    updatedCOA,
    auditTx
  };
}

/**
 * Batalkan Pelunasan Pengajuan (Cancel Payment / Reversal)
 * Mengembalikan status PR menjadi 'Disetujui', paidAmount = 0, remainingPayable = totalPayable.
 * Melakukan pembalikan saldo Kas/Bank atau Deposit jika tercatat dalam histori pembayaran.
 * Mencatat reversal audit trail di buku transaksi dan paymentHistory.
 */
export async function cancelPurchasePayment({
  pr,
  cancellationReason = '',
  currentUser
}) {
  if (!pr || !pr.id) {
    throw new Error('Data pengajuan tidak valid untuk dibatalkan.');
  }
  if (pr.status !== 'Lunas') {
    throw new Error('Hanya pengajuan dengan status Lunas yang dapat dibatalkan pelunasannya.');
  }

  const netPayable = Number(pr.totalPayable || 0);
  const existingHistory = Array.isArray(pr.paymentHistory) ? pr.paymentHistory : [];
  
  // Cari transaksi pembayaran terakhir atau yang relevan untuk reversal
  const lastPayment = existingHistory[0] || null;
  const paidToReverse = Number(pr.paidAmount || (lastPayment?.allocatedAmount ?? netPayable)) || 0;
  const reversalDate = new Date().toISOString().slice(0, 10);
  const reversalRef = `REV-${lastPayment?.referenceNo || pr.requestNumber || Date.now()}`;

  // 1. Reversal Saldo Kas/Bank di COA jika pembayaran sebelumnya menggunakan Kas/Bank
  let reversedCOA = null;
  if (lastPayment && (lastPayment.paymentMethod === 'Kas' || lastPayment.paymentMethod === 'Bank') && lastPayment.accountCode && paidToReverse > 0) {
    try {
      const coaAll = await fetchCOA();
      const targetAccount = coaAll.find(a => a.code === lastPayment.accountCode);
      if (targetAccount) {
        const curBal = Number(targetAccount.balance || 0);
        const newBal = curBal + paidToReverse; // Kembalikan dana ke kas/bank
        reversedCOA = await saveCOAAccount({
          ...targetAccount,
          balance: newBal
        });
      }
    } catch (err) {
      console.warn('Gagal membalik saldo COA saat pembatalan:', err);
    }
  }

  // 2. Reversal Saldo Deposit Vendor jika pembayaran sebelumnya menggunakan Deposit
  if (lastPayment && lastPayment.paymentMethod === 'Deposit' && pr.vendorId && paidToReverse > 0) {
    try {
      updateVendorDeposit(pr.vendorId, paidToReverse, {
        referenceNo: reversalRef,
        memo: `Pembalikan penggunaan deposit atas pembatalan pelunasan PR ${pr.requestNumber}`,
        type: 'IN'
      });
    } catch (err) {
      console.warn('Gagal membalik saldo deposit saat pembatalan:', err);
    }
  }

  // 3. Catat Entri Reversal ke Payment History PR (Jangan hapus histori, buat entri pembatalan)
  const reversalRecord = {
    id: `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    paymentDate: reversalDate,
    referenceNo: reversalRef,
    paymentMethod: lastPayment?.paymentMethod || 'Reversal',
    accountCode: lastPayment?.accountCode || '',
    accountName: lastPayment?.accountName || '',
    allocatedAmount: -paidToReverse,
    remainingPayable: netPayable,
    status: 'Disetujui',
    cancelledBy: currentUser?.fullName || 'Staff Keuangan',
    cancelledAt: new Date().toISOString(),
    cancellationReason: cancellationReason || 'Pembatalan Pelunasan oleh Pengguna',
    notes: `Pelunasan dibatalkan. Status dikembalikan ke Disetujui.`
  };

  // 4. Update Data Pengajuan Pembelian:
  // Status kembali ke 'Disetujui', paidAmount = 0, remainingPayable = netPayable
  // DPP, PPh, Vendor, dan data pengadaan tidak berubah!
  const updatedPRData = {
    ...pr,
    status: 'Disetujui',
    paidAmount: 0,
    remainingPayable: netPayable,
    paymentHistory: [reversalRecord, ...existingHistory]
  };

  const savedPR = await savePurchaseRequest(updatedPRData);

  // 5. Catat ke Audit Trail Transaksi Pembayaran (payment_transactions)
  const cancelTx = {
    referenceNo: reversalRef,
    paymentDate: reversalDate,
    vendorId: pr.vendorId || null,
    vendorName: pr.vendorName || 'Rekanan',
    prNumbers: [pr.requestNumber],
    prTitles: [pr.title],
    paymentMethod: `BATAL (${lastPayment?.paymentMethod || 'Pelunasan'})`,
    accountCode: lastPayment?.accountCode || '',
    accountName: lastPayment?.accountName || '',
    nominalPengajuan: netPayable,
    nominalPembayaranAktual: -paidToReverse,
    depositUsed: 0,
    excessAmount: 0,
    approvedExcessAsDeposit: false,
    selisih: netPayable,
    finalStatus: 'Disetujui (Pelunasan Dibatalkan)',
    paidBy: currentUser?.fullName || 'Staff Keuangan',
    notes: `PEMBATALAN PELUNASAN: ${cancellationReason || 'Koreksi transaksi pelunasan'}`
  };

  recordPaymentTransaction(cancelTx);

  // 6. Sinkronisasi status pajak jika ada
  if (pr.pphType && pr.pphType !== 'Non-PPh' && pr.pphAmount > 0) {
    try {
      const taxList = await fetchTaxRecords();
      const taxItem = taxList.find(t => t.referenceNo === pr.requestNumber);
      if (taxItem && taxItem.status !== 'Lunas / Disetor (NTPN)') {
        await saveTaxRecord({
          ...taxItem,
          status: 'Draft / Belum Disetor',
          paymentDate: null
        });
      }
    } catch (err) {
      console.warn('Gagal memperbarui status pajak saat pembatalan:', err);
    }
  }

  return {
    success: true,
    updatedPR: savedPR,
    reversedCOA,
    cancelTx
  };
}

// ==============================================================================
// 8. MODUL JURNAL UMUM, PERIODE AKUNTANSI, PEMETAAN COA & AUDIT TRAIL
// ==============================================================================

export async function fetchAuditLogs() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200);
      if (!error && data) {
        return data.map(item => ({
          id: item.id,
          userId: item.user_id,
          userName: item.user_name,
          action: item.action,
          entityType: item.entity_type,
          entityId: item.entity_id,
          referenceNo: item.reference_no,
          beforeData: item.before_data,
          afterData: item.after_data,
          reason: item.reason,
          createdAt: item.created_at
        }));
      }
    } catch (err) {
      console.warn('Error reading audit_logs from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.AUDIT_LOGS, []);
}

export async function recordAuditLog({
  userId = null,
  userName = 'Sistem',
  action,
  entityType,
  entityId = null,
  referenceNo = null,
  beforeData = null,
  afterData = null,
  reason = ''
}) {
  const logItem = {
    id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    userId,
    userName,
    action,
    entityType,
    entityId,
    referenceNo,
    beforeData,
    afterData,
    reason,
    createdAt: new Date().toISOString()
  };

  const supabase = getSupabase();
  if (supabase) {
    const { error: auditErr } = await supabase.rpc('log_audit_event', {
      p_action: logItem.action,
      p_entity_type: logItem.entityType,
      p_entity_id: logItem.entityId,
      p_reference_no: logItem.referenceNo,
      p_before_data: logItem.beforeData,
      p_after_data: logItem.afterData,
      p_reason: logItem.reason
    });
    if (auditErr) {
      console.warn('Supabase RPC log_audit_event gagal:', auditErr.message);
      throw new Error(`Gagal mencatat audit log ke Supabase: ${auditErr.message}`);
    }
  }

  const localLogs = getLocal(STORAGE_KEYS.AUDIT_LOGS, []);
  setLocal(STORAGE_KEYS.AUDIT_LOGS, [logItem, ...localLogs].slice(0, 500));
  return logItem;
}

export async function fetchAccountingPeriods() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('accounting_periods').select('*').order('period_code', { ascending: false });
      if (!error && data && data.length > 0) {
        return data.map(item => ({
          id: item.id,
          periodCode: item.period_code,
          fiscalYear: item.fiscal_year,
          periodMonth: item.period_month,
          periodName: item.period_name,
          quarter: item.quarter,
          status: item.status,
          openedAt: item.opened_at,
          openedBy: item.opened_by,
          closedAt: item.closed_at,
          closedBy: item.closed_by,
          lockedAt: item.locked_at,
          lockedBy: item.locked_by,
          reopenReason: item.reopen_reason,
          notes: item.notes
        }));
      }
    } catch (err) {
      console.warn('Error reading accounting_periods from Supabase:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.ACCOUNTING_PERIODS, null);
  if (!local || local.length === 0) {
    const defaults = getDefaultPeriods();
    setLocal(STORAGE_KEYS.ACCOUNTING_PERIODS, defaults);
    return defaults;
  }
  return local;
}

export async function saveAccountingPeriod(period, currentUser = null, reason = '') {
  const id = period.id || `per-${period.periodCode}`;
  const newPeriod = {
    ...period,
    id,
    updatedAt: new Date().toISOString()
  };

  const localList = getLocal(STORAGE_KEYS.ACCOUNTING_PERIODS, getDefaultPeriods());
  const prev = localList.find(p => p.id === id || p.periodCode === period.periodCode) || null;

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('accounting_periods').upsert({
        id: newPeriod.id,
        period_code: newPeriod.periodCode,
        fiscal_year: newPeriod.fiscalYear,
        period_month: newPeriod.periodMonth,
        period_name: newPeriod.periodName,
        quarter: newPeriod.quarter,
        status: newPeriod.status,
        opened_at: newPeriod.openedAt || null,
        opened_by: newPeriod.openedBy || null,
        closed_at: newPeriod.closedAt || null,
        closed_by: newPeriod.closedBy || null,
        locked_at: newPeriod.lockedAt || null,
        locked_by: newPeriod.lockedBy || null,
        reopen_reason: newPeriod.reopenReason || null,
        notes: newPeriod.notes || null,
        updated_at: newPeriod.updatedAt
      });
    } catch (err) {
      handleFinancialWriteError('accounting_periods (upsert)', err);
    }
  }

  const idx = localList.findIndex(p => p.id === id || p.periodCode === period.periodCode);
  let updated;
  if (idx >= 0) {
    updated = [...localList];
    updated[idx] = newPeriod;
  } else {
    updated = [newPeriod, ...localList];
  }
  setLocal(STORAGE_KEYS.ACCOUNTING_PERIODS, updated);

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Sistem',
    action: `PERIOD_${(newPeriod.status || 'UPDATE').toUpperCase()}`,
    entityType: 'accounting_periods',
    entityId: id,
    referenceNo: newPeriod.periodCode,
    beforeData: prev ? { status: prev.status } : null,
    afterData: { status: newPeriod.status },
    reason: reason || `Perubahan status periode ${newPeriod.periodCode} menjadi ${newPeriod.status}`
  });

  return newPeriod;
}

export async function fetchJournalSequences() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('journal_number_sequences').select('*');
      if (!error && data && data.length > 0) {
        return data.map(item => ({
          id: item.id,
          journalType: item.journal_type,
          prefix: item.prefix,
          formatPattern: item.format_pattern,
          seqDigits: item.seq_digits,
          lastNumber: item.last_number,
          resetMonthly: item.reset_monthly !== false
        }));
      }
    } catch (err) {
      console.warn('Error reading journal_number_sequences:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.JOURNAL_SEQUENCES, null);
  if (!local || local.length === 0) {
    setLocal(STORAGE_KEYS.JOURNAL_SEQUENCES, DEFAULT_JOURNAL_SEQUENCES);
    return DEFAULT_JOURNAL_SEQUENCES;
  }
  return local;
}

export async function saveJournalSequence(seq) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('journal_number_sequences').upsert({
        id: seq.id,
        journal_type: seq.journalType,
        prefix: seq.prefix,
        format_pattern: seq.formatPattern,
        seq_digits: Number(seq.seqDigits) || 4,
        last_number: Number(seq.lastNumber) || 0,
        reset_monthly: seq.resetMonthly !== false,
        updated_at: new Date().toISOString()
      });
    } catch (err) {
      console.warn('Supabase upsert journal_number_sequences error:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.JOURNAL_SEQUENCES, DEFAULT_JOURNAL_SEQUENCES);
  const idx = local.findIndex(s => s.id === seq.id || s.journalType === seq.journalType);
  const updated = idx >= 0 ? local.map((s, i) => (i === idx ? seq : s)) : [...local, seq];
  setLocal(STORAGE_KEYS.JOURNAL_SEQUENCES, updated);
  return seq;
}

export async function fetchCoaMappings() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('coa_default_mappings').select('*');
      if (!error && data && data.length > 0) {
        return data.map(item => ({
          id: item.id,
          mappingKey: item.mapping_key,
          label: item.label,
          moduleGroup: item.module_group,
          accountCode: item.account_code,
          description: item.description
        }));
      }
    } catch (err) {
      console.warn('Error reading coa_default_mappings:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.COA_MAPPINGS, null);
  const hasLegacyMappings = Array.isArray(local) && local.some(m => m.accountCode === '2101' || m.accountCode === '1101') && !local.some(m => m.accountCode === '2-1001');
  if (!local || local.length === 0 || hasLegacyMappings) {
    setLocal(STORAGE_KEYS.COA_MAPPINGS, DEFAULT_COA_MAPPINGS);
    return DEFAULT_COA_MAPPINGS;
  }
  return local;
}

export async function saveCoaMapping(mapping, currentUser = null) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('coa_default_mappings').upsert({
        id: mapping.id,
        mapping_key: mapping.mappingKey,
        label: mapping.label,
        module_group: mapping.moduleGroup,
        account_code: mapping.accountCode,
        description: mapping.description || '',
        updated_at: new Date().toISOString()
      });
    } catch (err) {
      console.warn('Supabase upsert coa_default_mappings error:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.COA_MAPPINGS, DEFAULT_COA_MAPPINGS);
  const prev = local.find(m => m.mappingKey === mapping.mappingKey);
  const idx = local.findIndex(m => m.mappingKey === mapping.mappingKey || m.id === mapping.id);
  const updated = idx >= 0 ? local.map((m, i) => (i === idx ? mapping : m)) : [...local, mapping];
  setLocal(STORAGE_KEYS.COA_MAPPINGS, updated);

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Admin',
    action: 'UPDATE_COA_MAPPING',
    entityType: 'coa_default_mappings',
    entityId: mapping.id,
    referenceNo: mapping.mappingKey,
    beforeData: prev ? { accountCode: prev.accountCode } : null,
    afterData: { accountCode: mapping.accountCode },
    reason: `Pemetaan COA ${mapping.label} diubah ke akun ${mapping.accountCode}`
  });

  return mapping;
}

export async function fetchJournalEntries() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('journal_entries').select('*').order('entry_date', { ascending: false });
      if (!error && data) {
        return data.map(item => ({
          id: item.id,
          entryNumber: item.entry_number,
          entryDate: item.entry_date,
          periodCode: item.period_code || getPeriodCodeFromDate(item.entry_date),
          journalType: item.journal_type || 'Jurnal Umum',
          sourceModule: item.source_module || 'Manual',
          referenceId: item.reference_id,
          referenceNo: item.reference_no,
          description: item.description,
          vendorOrCustomer: item.vendor_or_customer || '',
          department: item.department || '',
          taxInfo: item.tax_info || {},
          documentUrl: item.document_url || '',
          totalDebit: Number(item.total_debit || 0),
          totalCredit: Number(item.total_credit || 0),
          status: item.status || 'Posted',
          createdBy: item.created_by || item.posted_by || 'Sistem',
          approvedBy: item.approved_by || '',
          postedBy: item.posted_by,
          postedAt: item.posted_at,
          reversedFromId: item.reversed_from_id || null,
          lines: item.lines || []
        }));
      }
    } catch (err) {
      console.warn('Error reading journal entries from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.JOURNAL_ENTRIES, []);
}

export async function saveJournalEntry(entry, options = {}) {
  const {
    currentUser = null,
    validate = false,
    idempotent = false,
    syncExisting = false,
    manualEdit = false,
    coaList = null
  } = options;
  const supabase = getSupabase();
  const existingJournals = await fetchJournalEntries();
  const periods = await fetchAccountingPeriods();
  const sequences = await fetchJournalSequences();

  let syncedExistingEntry = null;
  if (entry.referenceId && entry.sourceModule) {
    const existingActive = existingJournals.find(
      j =>
        isEffectivePostedStatus(j.status) &&
        j.sourceModule === entry.sourceModule &&
        (j.referenceId === entry.referenceId || j.sourceId === entry.referenceId) &&
        !j.reversedFromId &&
        !String(j.entryNumber || '').startsWith('REV-')
    );
    // Idempotency guard: cegah jurnal ganda ketika tombol Approve diklik berulang kali
    if (idempotent && !syncExisting && existingActive) {
      return existingActive;
    }
    if (syncExisting && existingActive) {
      syncedExistingEntry = existingActive;
    }
  }

  // Validasi eksistensi COA jika coaList disediakan
  if (Array.isArray(coaList) && coaList.length > 0) {
    const validCodes = new Set(coaList.map(c => c.code));
    const invalidLine = (entry.lines || []).find(l => !validCodes.has(l.accountCode));
    if (invalidLine) {
      throw new Error(`Akun COA "${invalidLine.accountCode}" tidak terdaftar di Master COA.`);
    }
  }

  const id = syncedExistingEntry?.id || entry.id || `je-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const prevEntry = existingJournals.find(j => j.id === id) || null;

  // Guard khusus saat mengedit jurnal yang sudah ada
  if (prevEntry && prevEntry.status === 'Posted') {
    const origPeriodCode = prevEntry.periodCode || getPeriodCodeFromDate(prevEntry.entryDate);
    const origPeriod = periods.find(p => p.periodCode === origPeriodCode);
    if (origPeriod && (origPeriod.status === 'Closed' || origPeriod.status === 'Locked')) {
      throw new Error(`Periode asal jurnal (${origPeriodCode}) sudah berstatus ${origPeriod.status}. Jurnal tidak dapat diubah.`);
    }
    if (manualEdit) {
      const editGuard = canEditManualJournal({ entry: prevEntry, allJournals: existingJournals, periods });
      if (!editGuard.ok) {
        throw new Error(editGuard.reason);
      }
      if ((entry.status || 'Posted') !== 'Posted') {
        throw new Error('Jurnal yang sudah diposting tidak dapat dikembalikan menjadi status Draft.');
      }
    }
  }

  const entryDate = entry.entryDate || new Date().toISOString().slice(0, 10);
  const periodCode = entry.periodCode || getPeriodCodeFromDate(entryDate);
  const journalType = entry.journalType || syncedExistingEntry?.journalType || 'Jurnal Umum';
  const targetStatus = entry.status || 'Posted';
  const entryNumber = syncedExistingEntry?.entryNumber || entry.entryNumber || generateJournalNumber(journalType, entryDate, existingJournals, sequences);

  const lines = (entry.lines || []).map(l => ({
    accountCode: l.accountCode,
    accountName: l.accountName || '',
    description: l.description || entry.description || '',
    debit: Number(l.debit) || 0,
    credit: Number(l.credit) || 0
  }));

  const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);

  if (validate || targetStatus === 'Posted') {
    const check = validateJournalEntry({
      entry: { ...entry, id, entryDate, periodCode, journalType, entryNumber },
      lines,
      periods,
      existingJournals,
      targetStatus
    });
    if (!check.isValid) {
      throw new Error(check.errors.join(' '));
    }
  }

  const newEntry = {
    ...entry,
    id,
    entryNumber,
    entryDate,
    periodCode,
    journalType,
    sourceModule: entry.sourceModule || 'Manual',
    totalDebit,
    totalCredit,
    status: targetStatus,
    createdBy: entry.createdBy || currentUser?.fullName || entry.postedBy || 'Sistem',
    postedBy: targetStatus === 'Posted' ? (entry.postedBy || currentUser?.fullName || 'Sistem') : (entry.postedBy || null),
    postedAt: targetStatus === 'Posted' ? (entry.postedAt || new Date().toISOString()) : null,
    lines
  };

  if (supabase) {
    try {
      if (targetStatus === 'Posted') {
        const { error: rpcError } = await supabase.rpc('post_journal_entry_atomic', {
          p_entry: {
            id: newEntry.id,
            entry_number: newEntry.entryNumber,
            entry_date: newEntry.entryDate,
            period_code: newEntry.periodCode,
            journal_type: newEntry.journalType,
            source_module: newEntry.sourceModule,
            reference_id: newEntry.referenceId || null,
            reference_no: newEntry.referenceNo || null,
            description: newEntry.description,
            vendor_or_customer: newEntry.vendorOrCustomer || null,
            department: newEntry.department || null,
            tax_info: newEntry.taxInfo || {},
            document_url: newEntry.documentUrl || null,
            created_by: newEntry.createdBy,
            approved_by: newEntry.approvedBy || newEntry.postedBy,
            reversed_from_id: newEntry.reversedFromId || null
          },
          p_lines: lines,
          p_user_name: newEntry.postedBy || 'Sistem'
        });

        if (rpcError) {
          throw new Error(`Gagal memposting jurnal ke Supabase (RPC post_journal_entry_atomic): ${rpcError.message}`);
        } else if (prevEntry) {
          // Pastikan kolom header tambahan (entry_number, reference_no, vendor_or_customer, department) ikut ter-update saat edit
          await supabase
            .from('journal_entries')
            .update({
              entry_number: newEntry.entryNumber,
              reference_no: newEntry.referenceNo || null,
              vendor_or_customer: newEntry.vendorOrCustomer || null,
              department: newEntry.department || null
            })
            .eq('id', newEntry.id);
        }
      } else {
        await supabase.from('journal_entries').upsert({
          id: newEntry.id,
          entry_number: newEntry.entryNumber,
          entry_date: newEntry.entryDate,
          period_code: newEntry.periodCode,
          journal_type: newEntry.journalType,
          source_module: newEntry.sourceModule,
          reference_id: newEntry.referenceId || null,
          reference_no: newEntry.referenceNo || null,
          description: newEntry.description,
          vendor_or_customer: newEntry.vendorOrCustomer || null,
          department: newEntry.department || null,
          total_debit: newEntry.totalDebit,
          total_credit: newEntry.totalCredit,
          status: newEntry.status,
          created_by: newEntry.createdBy,
          lines: newEntry.lines
        });
      }
    } catch (err) {
      console.warn('Supabase upsert journal error:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.JOURNAL_ENTRIES, []);
  const index = localList.findIndex(j => j.id === id);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newEntry;
  } else {
    updated = [newEntry, ...localList];
  }
  setLocal(STORAGE_KEYS.JOURNAL_ENTRIES, updated);

  const isUpdatingPosted = Boolean(prevEntry && prevEntry.status === 'Posted');
  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || newEntry.postedBy || 'Sistem',
    action: isUpdatingPosted
      ? 'UPDATE_MANUAL_JOURNAL'
      : targetStatus === 'Posted'
      ? 'POST_JOURNAL'
      : 'SAVE_JOURNAL_DRAFT',
    entityType: 'journal_entries',
    entityId: newEntry.id,
    referenceNo: newEntry.entryNumber,
    beforeData: isUpdatingPosted
      ? {
          entryDate: prevEntry.entryDate,
          description: prevEntry.description,
          referenceNo: prevEntry.referenceNo,
          totalDebit: prevEntry.totalDebit,
          totalCredit: prevEntry.totalCredit,
          lines: prevEntry.lines
        }
      : null,
    afterData: {
      status: newEntry.status,
      entryDate: newEntry.entryDate,
      description: newEntry.description,
      referenceNo: newEntry.referenceNo,
      totalDebit,
      totalCredit,
      periodCode,
      lines: newEntry.lines
    },
    reason: isUpdatingPosted
      ? `Edit Jurnal Manual ${newEntry.entryNumber}: ${newEntry.description}`
      : newEntry.description
  });

  return newEntry;
}

export async function reverseJournalEntry(originalEntry, reason = '', currentUser = null, options = {}) {
  const { skipSourceSync = false } = options;
  if (!originalEntry || originalEntry.status !== 'Posted') {
    throw new Error('Hanya jurnal berstatus Posted yang dapat dibuatkan Jurnal Pembalik.');
  }
  const isAlreadyReversalEntry =
    originalEntry.journalType === 'Jurnal Pembalik' ||
    Boolean(originalEntry.reversedFromId) ||
    String(originalEntry.entryNumber || '').startsWith('REV-') ||
    String(originalEntry.referenceNo || '').startsWith('REV-');
  if (isAlreadyReversalEntry) {
    throw new Error('Jurnal Pembalik tidak dapat dibuatkan Jurnal Pembalik lagi (mencegah double reversal).');
  }
  const existingJournals = await fetchJournalEntries();
  const duplicateRev = existingJournals.find(
    j => j.reversedFromId === originalEntry.id || (originalEntry.entryNumber && j.referenceNo === `REV-${originalEntry.entryNumber}`)
  );
  if (duplicateRev) {
    throw new Error(`Jurnal ${originalEntry.entryNumber} sudah pernah di-reversal (${duplicateRev.entryNumber}). Double reversal tidak diperbolehkan.`);
  }
  if (!reason.trim()) {
    throw new Error('Alasan pembalikan jurnal wajib diisi untuk keperluan Audit Trail.');
  }

  const periods = await fetchAccountingPeriods();
  const today = new Date().toISOString().slice(0, 10);
  const periodCode = getPeriodCodeFromDate(today);
  const periodObj = periods.find(p => p.periodCode === periodCode);
  if (periodObj && (periodObj.status === 'Closed' || periodObj.status === 'Locked')) {
    throw new Error(`Periode ${periodCode} sudah ${periodObj.status}. Tidak dapat membuat jurnal pembalik pada periode terkunci.`);
  }

  const reversalLines = buildReversalLines(originalEntry.lines || []);
  const reversalEntry = await saveJournalEntry({
    entryDate: today,
    periodCode,
    journalType: 'Jurnal Pembalik',
    sourceModule: originalEntry.sourceModule || 'Manual',
    referenceId: originalEntry.id,
    referenceNo: `REV-${originalEntry.entryNumber}`,
    description: `Jurnal Pembalik atas ${originalEntry.entryNumber} — Alasan: ${reason}`,
    vendorOrCustomer: originalEntry.vendorOrCustomer || '',
    department: originalEntry.department || '',
    status: 'Posted',
    reversedFromId: originalEntry.id,
    lines: reversalLines
  }, { currentUser, validate: true });

  // Tandai jurnal asli sebagai Reversed
  const updatedOriginal = { ...originalEntry, status: 'Reversed' };
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('journal_entries').update({ status: 'Reversed', updated_at: new Date().toISOString() }).eq('id', originalEntry.id);
    } catch (err) {
      console.warn('Supabase mark Reversed error:', err);
    }
  }
  const localList = getLocal(STORAGE_KEYS.JOURNAL_ENTRIES, []);
  setLocal(STORAGE_KEYS.JOURNAL_ENTRIES, localList.map(j => (j.id === originalEntry.id ? updatedOriginal : j)));

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Sistem',
    action: 'REVERSE_JOURNAL',
    entityType: 'journal_entries',
    entityId: originalEntry.id,
    referenceNo: originalEntry.entryNumber,
    beforeData: { status: 'Posted' },
    afterData: { status: 'Reversed', reversalEntryNumber: reversalEntry.entryNumber },
    reason
  });

  // ---- SINKRONISASI 2 ARAH: JURNAL UMUM -> DOKUMEN SUMBER (PEMBELIAN) ----
  let syncedPurchaseRequest = null;
  if (!skipSourceSync && originalEntry.sourceModule === 'Pembelian') {
    try {
      const allPRs = await fetchPurchaseRequests();
      const refNo = String(originalEntry.referenceNo || '');
      const isPaymentJournal = refNo.startsWith('PAY-');
      const normalizedRefNo = isPaymentJournal ? refNo.replace(/^PAY-/, '') : refNo;

      // Prioritaskan kecocokan exact by ID agar tidak salah target jika nomor PR pernah dipakai ulang
      const targetPR =
        (originalEntry.referenceId ? allPRs.find(p => p.id === originalEntry.referenceId) : null) ||
        (!originalEntry.referenceId && normalizedRefNo ? allPRs.find(p => p.requestNumber === normalizedRefNo) : null);

      if (targetPR) {
        const beforeStatus = targetPR.status;
        const totalPayable = Number(targetPR.totalPayable || targetPR.grandTotal || 0);

        if (isPaymentJournal) {
          const reversedAmount = Number(originalEntry.totalDebit || 0);
          const nextPaid = Math.max(0, Number(targetPR.paidAmount || 0) - reversedAmount);
          const nextRemaining = Math.max(0, totalPayable - nextPaid);
          const nextStatus = nextPaid > 0 ? 'Sebagian Dibayar' : 'Disetujui';

          const updatedPR = {
            ...targetPR,
            paidAmount: nextPaid,
            remainingPayable: nextRemaining,
            status: nextStatus
          };
          await savePurchaseRequest(updatedPR);
          if (supabase) {
            try {
              await supabase
                .from('purchase_requests')
                .update({
                  status: nextStatus,
                  paid_amount: nextPaid,
                  remaining_payable: nextRemaining,
                  updated_at: new Date().toISOString()
                })
                .eq('id', targetPR.id);
            } catch (err) {
              console.warn('Supabase sync PR payment reversal error:', err);
            }
          }
          const paymentMeta = getLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, {});
          paymentMeta[targetPR.id] = {
            ...(paymentMeta[targetPR.id] || {}),
            paidAmount: nextPaid,
            remainingPayable: nextRemaining
          };
          setLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, paymentMeta);

          syncedPurchaseRequest = { id: targetPR.id, requestNumber: targetPR.requestNumber, fromStatus: beforeStatus, toStatus: nextStatus };
        } else if (['Disetujui', 'Sebagian Dibayar', 'Lunas'].includes(targetPR.status)) {
          const nextStatus = 'Ditolak';
          const updatedPR = {
            ...targetPR,
            status: nextStatus,
            paidAmount: 0,
            remainingPayable: totalPayable
          };
          await savePurchaseRequest(updatedPR);
          if (supabase) {
            try {
              await supabase
                .from('purchase_requests')
                .update({
                  status: nextStatus,
                  paid_amount: 0,
                  remaining_payable: totalPayable,
                  updated_at: new Date().toISOString()
                })
                .eq('id', targetPR.id);
            } catch (err) {
              console.warn('Supabase sync PR approval reversal error:', err);
            }
          }
          syncedPurchaseRequest = { id: targetPR.id, requestNumber: targetPR.requestNumber, fromStatus: beforeStatus, toStatus: nextStatus };
        }

        if (syncedPurchaseRequest) {
          await recordAuditLog({
            userId: currentUser?.id || null,
            userName: currentUser?.fullName || 'Sistem',
            action: 'SYNC_PR_FROM_JOURNAL_REVERSAL',
            entityType: 'purchase_requests',
            entityId: targetPR.id,
            referenceNo: targetPR.requestNumber,
            beforeData: { status: syncedPurchaseRequest.fromStatus },
            afterData: { status: syncedPurchaseRequest.toStatus, reversalEntryNumber: reversalEntry.entryNumber },
            reason: `Sinkronisasi otomatis dari Jurnal Pembalik ${reversalEntry.entryNumber}: ${reason}`
          });
        }
      }
    } catch (syncErr) {
      console.warn('Gagal sinkronisasi balik status Pembelian dari reversal jurnal:', syncErr);
    }
  }

  return syncedPurchaseRequest ? { ...reversalEntry, syncedPurchaseRequest } : reversalEntry;
}

/**
 * Batalkan (Void atau Reversal) seluruh jurnal yang terkait dengan satu transaksi sumber secara idempoten.
 * - Jika periode jurnal masih Open: ubah status jurnal menjadi 'Void' dengan metadata audit (voidedAt, voidedBy, voidReason).
 * - Jika periode jurnal sudah Closed/Locked: buat jurnal pembalik (Reversal) pada periode terbuka tanpa mengubah periode tertutup.
 * - Jika jurnal sudah Void / Reversed: tidak melakukan pembatalan ganda (idempoten).
 */
export async function voidOrReverseSourceJournals({
  sourceId,
  referenceNo = '',
  reason = 'Transaksi sumber dibatalkan / dihapus',
  currentUser = null,
  forceReversal = false
}) {
  const supabase = getSupabase();
  const allJournals = await fetchJournalEntries();
  const periods = await fetchAccountingPeriods();

  const matchingPosted = allJournals.filter(j => {
    if (j.status !== 'Posted') return false;
    const matchId = sourceId && (j.referenceId === sourceId || j.sourceId === sourceId);
    const matchRef = referenceNo && (j.referenceNo === referenceNo || j.referenceNo === `PAY-${referenceNo}`);
    return Boolean(matchId || matchRef);
  });

  if (matchingPosted.length === 0) {
    return { affectedCount: 0, alreadyVoided: true, actions: [] };
  }

  const nowIso = new Date().toISOString();
  const actorName = currentUser?.fullName || 'Sistem';
  const actions = [];

  for (const journal of matchingPosted) {
    const period = periods.find(p => p.periodCode === journal.periodCode);
    const isPeriodLocked = period && (period.status === 'Closed' || period.status === 'Locked');

    if (forceReversal || isPeriodLocked) {
      // Buat jurnal pembalik (Reversal) agar tidak ada data jurnal yang hilang dan saldo COA/Laporan otomatis netral
      const rev = await reverseJournalEntry(journal, reason, currentUser, { skipSourceSync: true });
      actions.push({ journalId: journal.id, action: 'REVERSED', reversalId: rev.id });
    } else {
      // Periode terbuka: tandai Void + simpan audit trail
      const voidedEntry = {
        ...journal,
        status: 'Void',
        voidedAt: nowIso,
        voidedBy: actorName,
        voidReason: reason
      };

      if (supabase) {
        try {
          await supabase
            .from('journal_entries')
            .update({ status: 'Void' })
            .eq('id', journal.id);
        } catch (err) {
          console.warn('Supabase void journal_entries error:', err);
        }
      }

      const localList = getLocal(STORAGE_KEYS.JOURNAL_ENTRIES, []);
      const idx = localList.findIndex(j => j.id === journal.id);
      if (idx >= 0) {
        localList[idx] = voidedEntry;
      } else {
        localList.unshift(voidedEntry);
      }
      setLocal(STORAGE_KEYS.JOURNAL_ENTRIES, localList);

      await recordAuditLog({
        currentUser,
        action: 'VOID_JOURNAL',
        entityType: 'journal_entries',
        entityId: journal.id,
        referenceNo: journal.entryNumber,
        beforeData: { status: 'Posted' },
        afterData: { status: 'Void', voidedAt: nowIso, voidedBy: actorName, voidReason: reason },
        reason
      });

      actions.push({ journalId: journal.id, action: 'VOIDED' });
    }
  }

  return { affectedCount: actions.length, alreadyVoided: false, actions };
}

export async function deleteDraftJournalEntry(entry, currentUser = null) {
  if (!entry || entry.status === 'Posted' || entry.status === 'Reversed') {
    throw new Error('Jurnal yang sudah diposting tidak boleh dihapus langsung! Gunakan Jurnal Pembalik.');
  }

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('journal_entries').delete().eq('id', entry.id);
    } catch (err) {
      console.warn('Supabase delete draft journal error:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.JOURNAL_ENTRIES, []);
  setLocal(STORAGE_KEYS.JOURNAL_ENTRIES, localList.filter(j => j.id !== entry.id));

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Sistem',
    action: 'DELETE_DRAFT_JOURNAL',
    entityType: 'journal_entries',
    entityId: entry.id,
    referenceNo: entry.entryNumber,
    beforeData: { status: entry.status, description: entry.description },
    reason: 'Penghapusan draft jurnal'
  });

  return true;
}

// ==============================================================================
// 9. MODUL MASTER KATEGORI ASET TETAP
// ==============================================================================

export async function fetchAssetCategories() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('asset_categories').select('*').order('code', { ascending: true });
      if (!error && data && data.length > 0) {
        return data.map(item => ({
          id: item.id,
          code: item.code,
          name: item.name,
          assetAccountCode: item.asset_account_code,
          accumDeprecAccountCode: item.accum_deprec_account_code,
          deprecExpenseAccountCode: item.deprec_expense_account_code,
          defaultDeprecMethod: item.default_deprec_method,
          defaultUsefulLifeYears: item.default_useful_life_years,
          defaultSalvageValuePct: Number(item.default_salvage_value_pct || 0),
          taxGroup: item.tax_group,
          isActive: item.is_active
        }));
      }
    } catch (err) {
      console.warn('Error reading asset categories from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.ASSET_CATEGORIES, INITIAL_ASSET_CATEGORIES);
}

export async function saveAssetCategory(category) {
  const supabase = getSupabase();
  const id = category.id || `cat-${Date.now()}`;
  const newCat = { ...category, id };

  if (supabase) {
    try {
      const dbPayload = {
        id: newCat.id,
        code: newCat.code,
        name: newCat.name,
        asset_account_code: newCat.assetAccountCode,
        accum_deprec_account_code: newCat.accumDeprecAccountCode,
        deprec_expense_account_code: newCat.deprecExpenseAccountCode,
        default_deprec_method: newCat.defaultDeprecMethod || 'Garis Lurus',
        default_useful_life_years: Number(newCat.defaultUsefulLifeYears || 4),
        default_salvage_value_pct: Number(newCat.defaultSalvageValuePct || 0),
        tax_group: newCat.taxGroup || 'Kelompok 1',
        is_active: newCat.isActive !== false
      };
      await supabase.from('asset_categories').upsert(dbPayload);
    } catch (err) {
      console.warn('Supabase upsert asset_categories error:', err);
    }
  }

  const localList = await fetchAssetCategories();
  const index = localList.findIndex(c => c.id === id);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newCat;
  } else {
    updated = [...localList, newCat];
  }
  setLocal(STORAGE_KEYS.ASSET_CATEGORIES, updated);
  return newCat;
}

// ==============================================================================
// 10. MODUL ASET TETAP (FIXED ASSETS CRUD & CYCLES)
// ==============================================================================

export async function fetchFixedAssets() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('fixed_assets').select('*').order('created_at', { ascending: false });
      if (!error && data) {
        return data.map(item => ({
          id: item.id,
          assetNumber: item.asset_number,
          name: item.name,
          categoryId: item.category_id,
          categoryName: item.category_name,
          description: item.description,
          acquisitionDate: item.acquisition_date,
          inServiceDate: item.in_service_date,
          location: item.location,
          department: item.department,
          custodian: item.custodian,
          serialNumber: item.serial_number,
          condition: item.condition,
          vendorId: item.vendor_id,
          vendorName: item.vendor_name,
          purchaseInvoiceNo: item.purchase_invoice_no,
          purchaseRequestId: item.purchase_request_id,
          purchasePrice: Number(item.purchase_price || 0),
          deliveryCost: Number(item.delivery_cost || 0),
          installationCost: Number(item.installation_cost || 0),
          otherCapitalizedCost: Number(item.other_capitalized_cost || 0),
          discountAmount: Number(item.discount_amount || 0),
          nonCreditableVat: Number(item.non_creditable_vat || 0),
          acquisitionCost: Number(item.acquisition_cost || 0),
          depreciationMethod: item.depreciation_method,
          usefulLifeYears: Number(item.useful_life_years || 4),
          usefulLifeMonths: Number(item.useful_life_months || 48),
          salvageValue: Number(item.salvage_value || 0),
          depreciationRatePct: Number(item.depreciation_rate_pct || 25),
          monthlyDepreciation: Number(item.monthly_depreciation || 0),
          accumulatedDepreciation: Number(item.accumulated_depreciation || 0),
          bookValue: Number(item.book_value || 0),
          totalEstimatedUnits: Number(item.total_estimated_units || 0),
          unitsProducedToDate: Number(item.units_produced_to_date || 0),
          taxGroup: item.tax_group,
          taxDepreciationMethod: item.tax_depreciation_method,
          taxUsefulLifeYears: Number(item.tax_useful_life_years || 4),
          taxRatePct: Number(item.tax_rate_pct || 25),
          taxMonthlyDepreciation: Number(item.tax_monthly_depreciation || 0),
          taxAccumulatedDepreciation: Number(item.tax_accumulated_depreciation || 0),
          taxBookValue: Number(item.tax_book_value || 0),
          status: item.status,
          lastDepreciationDate: item.last_depreciation_date
        }));
      }
    } catch (err) {
      console.warn('Error reading fixed assets from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.FIXED_ASSETS, []);
}

export async function saveFixedAsset(asset) {
  const supabase = getSupabase();
  const id = asset.id || `ast-${Date.now()}`;
  
  // Hitung ulang schedule komersial & fiskal
  const comm = calculateCommercialDepreciationSchedule({
    acquisitionCost: asset.acquisitionCost,
    salvageValue: asset.salvageValue || 0,
    usefulLifeYears: asset.usefulLifeYears || 4,
    method: asset.depreciationMethod || 'Garis Lurus',
    inServiceDate: asset.inServiceDate || asset.acquisitionDate,
    totalEstimatedUnits: asset.totalEstimatedUnits || 0
  });

  const tax = calculateTaxDepreciationSchedule({
    acquisitionCost: asset.acquisitionCost,
    taxGroup: asset.taxGroup || 'Kelompok 1',
    taxMethod: asset.taxDepreciationMethod || 'Garis Lurus',
    inServiceDate: asset.inServiceDate || asset.acquisitionDate
  });

  const monthlyDep = comm.monthlyDepreciationEstimate;
  const accumDep = asset.accumulatedDepreciation !== undefined ? Number(asset.accumulatedDepreciation) : 0;
  const bookVal = Math.max(Number(asset.salvageValue || 0), Number(asset.acquisitionCost || 0) - accumDep);

  const taxMonthlyDep = tax.monthlyDepreciationEstimate;
  const taxAccumDep = asset.taxAccumulatedDepreciation !== undefined ? Number(asset.taxAccumulatedDepreciation) : 0;
  const taxBookVal = Math.max(0, Number(asset.acquisitionCost || 0) - taxAccumDep);

  const newAsset = {
    ...asset,
    id,
    monthlyDepreciation: monthlyDep,
    accumulatedDepreciation: accumDep,
    bookValue: bookVal,
    taxMonthlyDepreciation: taxMonthlyDep,
    taxAccumulatedDepreciation: taxAccumDep,
    taxBookValue: taxBookVal,
    status: asset.status || 'Active'
  };

  if (supabase) {
    try {
      const dbPayload = {
        id: newAsset.id,
        asset_number: newAsset.assetNumber,
        name: newAsset.name,
        category_id: newAsset.categoryId || null,
        category_name: newAsset.categoryName,
        description: newAsset.description || '',
        acquisition_date: newAsset.acquisitionDate,
        in_service_date: newAsset.inServiceDate || newAsset.acquisitionDate,
        location: newAsset.location || 'Kantor Pusat',
        department: newAsset.department || 'Operasional',
        custodian: newAsset.custodian || '',
        serial_number: newAsset.serialNumber || '',
        condition: newAsset.condition || 'Baik',
        vendor_id: newAsset.vendorId || null,
        vendor_name: newAsset.vendorName || '',
        purchase_invoice_no: newAsset.purchaseInvoiceNo || '',
        purchase_request_id: newAsset.purchaseRequestId || null,
        purchase_price: Number(newAsset.purchasePrice || 0),
        delivery_cost: Number(newAsset.deliveryCost || 0),
        installation_cost: Number(newAsset.installationCost || 0),
        other_capitalized_cost: Number(newAsset.otherCapitalizedCost || 0),
        discount_amount: Number(newAsset.discountAmount || 0),
        non_creditable_vat: Number(newAsset.nonCreditableVat || 0),
        acquisition_cost: Number(newAsset.acquisitionCost || 0),
        depreciation_method: newAsset.depreciationMethod || 'Garis Lurus',
        useful_life_years: Number(newAsset.usefulLifeYears || 4),
        useful_life_months: Math.round(Number(newAsset.usefulLifeYears || 4) * 12),
        salvage_value: Number(newAsset.salvageValue || 0),
        depreciation_rate_pct: Number(newAsset.depreciationRatePct || 25),
        monthly_depreciation: monthlyDep,
        accumulated_depreciation: accumDep,
        book_value: bookVal,
        total_estimated_units: Number(newAsset.totalEstimatedUnits || 0),
        units_produced_to_date: Number(newAsset.unitsProducedToDate || 0),
        tax_group: newAsset.taxGroup || 'Kelompok 1',
        tax_depreciation_method: newAsset.taxDepreciationMethod || 'Garis Lurus',
        tax_useful_life_years: Number(tax.usefulLifeYears || 4),
        tax_rate_pct: Number(tax.annualRate || 25),
        tax_monthly_depreciation: taxMonthlyDep,
        tax_accumulated_depreciation: taxAccumDep,
        tax_book_value: taxBookVal,
        status: newAsset.status,
        last_depreciation_date: newAsset.lastDepreciationDate || null
      };
      const { error } = await supabase.from('fixed_assets').upsert(dbPayload);
      if (error) handleFinancialWriteError('fixed_assets (upsert)', error);
    } catch (err) {
      handleFinancialWriteError('fixed_assets (upsert)', err);
    }
  }

  const localList = await fetchFixedAssets();
  const index = localList.findIndex(a => a.id === id);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = newAsset;
  } else {
    updated = [newAsset, ...localList];
  }
  setLocal(STORAGE_KEYS.FIXED_ASSETS, updated);
  return newAsset;
}

export async function deleteFixedAsset(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase.from('fixed_assets').delete().eq('id', id);
      if (error) handleFinancialWriteError('fixed_assets (delete)', error);
    } catch (err) {
      handleFinancialWriteError('fixed_assets (delete)', err);
    }
  }
  const localList = await fetchFixedAssets();
  const filtered = localList.filter(a => a.id !== id);
  setLocal(STORAGE_KEYS.FIXED_ASSETS, filtered);
  return true;
}

// ==============================================================================
// 11. OTOMATISASI GENERATE & POSTING JURNAL PENYUSUTAN BULANAN
// ==============================================================================

export async function fetchAssetPostings() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('asset_depreciation_postings').select('*').order('posting_date', { ascending: false });
      if (!error && data) {
        return data.map(item => ({
          id: item.id,
          postingNumber: item.posting_number,
          postingDate: item.posting_date,
          periodYear: item.period_year,
          periodMonth: item.period_month,
          totalAssetsProcessed: Number(item.total_assets_processed || 0),
          totalDepreciationAmount: Number(item.total_depreciation_amount || 0),
          journalEntryId: item.journal_entry_id,
          status: item.status,
          postedBy: item.posted_by,
          postedAt: item.posted_at,
          notes: item.notes
        }));
      }
    } catch (err) {
      console.warn('Error reading asset postings from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.ASSET_POSTINGS, []);
}

/**
 * Preview Penyusutan Bulan Berjalan (Komersial) untuk Semua Aset Aktif
 */
export async function previewMonthlyDepreciation({ periodYear, periodMonth }) {
  const assets = await fetchFixedAssets();
  const categories = await fetchAssetCategories();
  const postings = await fetchAssetPostings();

  // Cek apakah periode ini sudah pernah diposting
  const alreadyPosted = postings.some(p => p.periodYear === periodYear && p.periodMonth === periodMonth && p.status === 'Posted');

  const eligibleAssets = assets.filter(a => a.status === 'Active');
  const details = [];
  let totalDep = 0;

  eligibleAssets.forEach(asset => {
    const cat = categories.find(c => c.id === asset.categoryId || c.name === asset.categoryName) || categories[0];
    const sched = calculateCommercialDepreciationSchedule({
      acquisitionCost: asset.acquisitionCost,
      salvageValue: asset.salvageValue || 0,
      usefulLifeYears: asset.usefulLifeYears || 4,
      method: asset.depreciationMethod || 'Garis Lurus',
      inServiceDate: asset.inServiceDate
    });

    // Cari jadwal untuk periode ini
    const targetPeriod = sched.monthlySchedules.find(m => m.periodYear === periodYear && m.periodMonth === periodMonth);
    const amount = targetPeriod ? targetPeriod.depreciationAmount : (asset.monthlyDepreciation || 0);

    // Pastikan tidak menyusutkan jika sudah habis masa manfaat (nilai buku <= residu)
    const maxDepreciable = Math.max(0, (Number(asset.bookValue) || 0) - (Number(asset.salvageValue) || 0));
    const effectiveDep = Math.min(amount, maxDepreciable);

    if (effectiveDep > 0) {
      totalDep += effectiveDep;
      details.push({
        assetId: asset.id,
        assetNumber: asset.assetNumber,
        assetName: asset.name,
        categoryName: asset.categoryName,
        assetAccountCode: cat?.assetAccountCode || '1201',
        accumDeprecAccountCode: cat?.accumDeprecAccountCode || '1281',
        deprecExpenseAccountCode: cat?.deprecExpenseAccountCode || '6201',
        currentBookValue: asset.bookValue,
        depreciationAmount: effectiveDep,
        newBookValue: Math.max(asset.salvageValue || 0, asset.bookValue - effectiveDep)
      });
    }
  });

  return {
    periodYear,
    periodMonth,
    periodLabel: `${periodYear}-${String(periodMonth).padStart(2, '0')}`,
    alreadyPosted,
    totalAssets: eligibleAssets.length,
    assetsToDepreciate: details.length,
    totalDepreciationAmount: totalDep,
    details
  };
}

/**
 * Eksekusi Posting Jurnal Penyusutan Bulanan
 */
export async function executeMonthlyDepreciationPosting({
  periodYear,
  periodMonth,
  currentUser,
  notes = ''
}) {
  const preview = await previewMonthlyDepreciation({ periodYear, periodMonth });
  if (preview.alreadyPosted) {
    throw new Error(`Penyusutan untuk periode ${periodYear}-${String(periodMonth).padStart(2, '0')} sudah pernah diposting. Jurnal tidak boleh dibuat ganda.`);
  }
  if (preview.details.length === 0 || preview.totalDepreciationAmount <= 0) {
    throw new Error(`Tidak ada aset aktif yang memenuhi syarat untuk disusutkan pada periode ini.`);
  }

  const postingNumber = `DEP-${periodYear}${String(periodMonth).padStart(2, '0')}-${String(Math.floor(100 + Math.random() * 900))}`;
  const postingDate = new Date().toISOString().slice(0, 10);

  // Buat Jurnal Lines (Debit Beban Penyusutan, Kredit Akumulasi Penyusutan) dikelompokkan per akun
  const linesMap = {};
  preview.details.forEach(item => {
    // 1. Debit: Beban Penyusutan
    const expCode = item.deprecExpenseAccountCode;
    if (!linesMap[`D-${expCode}`]) {
      linesMap[`D-${expCode}`] = {
        accountCode: expCode,
        accountName: `Beban Penyusutan (${item.categoryName})`,
        debit: 0,
        credit: 0,
        memo: `Penyusutan ${periodYear}-${periodMonth} - ${item.categoryName}`
      };
    }
    linesMap[`D-${expCode}`].debit += item.depreciationAmount;

    // 2. Kredit: Akumulasi Penyusutan
    const accCode = item.accumDeprecAccountCode;
    if (!linesMap[`C-${accCode}`]) {
      linesMap[`C-${accCode}`] = {
        accountCode: accCode,
        accountName: `Akumulasi Penyusutan (${item.categoryName})`,
        debit: 0,
        credit: 0,
        memo: `Akum. Penyusutan ${periodYear}-${periodMonth} - ${item.categoryName}`
      };
    }
    linesMap[`C-${accCode}`].credit += item.depreciationAmount;
  });

  const journalLines = Object.values(linesMap);

  // Simpan Jurnal Umum
  const journalEntry = await saveJournalEntry({
    entryDate: postingDate,
    sourceModule: 'Aset Tetap',
    referenceNo: postingNumber,
    description: `Penyusutan Aset Tetap Periode ${periodYear}-${String(periodMonth).padStart(2, '0')} (${preview.details.length} Aset)`,
    totalDebit: preview.totalDepreciationAmount,
    totalCredit: preview.totalDepreciationAmount,
    status: 'Posted',
    postedBy: currentUser?.fullName || 'Finance Staff',
    lines: journalLines
  });

  // Update nilai akumulasi & buku di data Aset
  const allAssets = await fetchFixedAssets();
  for (const item of preview.details) {
    const target = allAssets.find(a => a.id === item.assetId);
    if (target) {
      const newAccum = (Number(target.accumulatedDepreciation) || 0) + item.depreciationAmount;
      const newBook = Math.max(target.salvageValue || 0, (Number(target.acquisitionCost) || 0) - newAccum);
      const isFinished = newBook <= (target.salvageValue || 0);

      await saveFixedAsset({
        ...target,
        accumulatedDepreciation: newAccum,
        bookValue: newBook,
        status: isFinished ? 'Fully Depreciated' : target.status,
        lastDepreciationDate: postingDate
      });
    }
  }

  // Simpan Record Posting
  const postingRecord = {
    id: `post-${Date.now()}`,
    postingNumber,
    postingDate,
    periodYear,
    periodMonth,
    totalAssetsProcessed: preview.details.length,
    totalDepreciationAmount: preview.totalDepreciationAmount,
    journalEntryId: journalEntry.id,
    status: 'Posted',
    postedBy: currentUser?.fullName || 'Finance Staff',
    postedAt: new Date().toISOString(),
    notes: notes || `Posting otomatis penyusutan bulanan untuk ${preview.details.length} aset.`
  };

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('asset_depreciation_postings').upsert({
        id: postingRecord.id,
        posting_number: postingRecord.postingNumber,
        posting_date: postingRecord.postingDate,
        period_year: postingRecord.periodYear,
        period_month: postingRecord.periodMonth,
        total_assets_processed: postingRecord.totalAssetsProcessed,
        total_depreciation_amount: postingRecord.totalDepreciationAmount,
        journal_entry_id: postingRecord.journalEntryId,
        status: postingRecord.status,
        posted_by: postingRecord.postedBy,
        posted_at: postingRecord.postedAt,
        notes: postingRecord.notes
      });
    } catch (e) {
      console.warn('Supabase upsert posting error:', e);
    }
  }

  const localPostings = getLocal(STORAGE_KEYS.ASSET_POSTINGS, []);
  setLocal(STORAGE_KEYS.ASSET_POSTINGS, [postingRecord, ...localPostings]);

  return {
    success: true,
    postingRecord,
    journalEntry,
    processedCount: preview.details.length,
    totalAmount: preview.totalDepreciationAmount
  };
}

// ==============================================================================
// 12. MUTASI & PERUBAHAN ASET
// ==============================================================================

export async function fetchAssetMovements() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('asset_movements').select('*').order('movement_date', { ascending: false });
      if (!error && data) {
        return data.map(m => ({
          id: m.id,
          movementNumber: m.movement_number,
          assetId: m.asset_id,
          movementDate: m.movement_date,
          movementType: m.movement_type,
          previousLocation: m.previous_location,
          previousDepartment: m.previous_department,
          previousCustodian: m.previous_custodian,
          previousCondition: m.previous_condition,
          newLocation: m.new_location,
          newDepartment: m.new_department,
          newCustodian: m.new_custodian,
          newCondition: m.new_condition,
          reason: m.reason,
          performedBy: m.performed_by
        }));
      }
    } catch (e) {
      console.warn('Supabase fetch asset movements error:', e);
    }
  }
  return getLocal(STORAGE_KEYS.ASSET_MOVEMENTS, []);
}

export async function recordAssetMovement({
  asset,
  movementType,
  newLocation,
  newDepartment,
  newCustodian,
  newCondition,
  reason,
  currentUser
}) {
  const movNumber = `MOV-${Date.now().toString().slice(-6)}`;
  const movDate = new Date().toISOString().slice(0, 10);

  const movRecord = {
    id: `mov-${Date.now()}`,
    movementNumber: movNumber,
    assetId: asset.id,
    movementDate: movDate,
    movementType,
    previousLocation: asset.location,
    previousDepartment: asset.department,
    previousCustodian: asset.custodian,
    previousCondition: asset.condition,
    newLocation: newLocation || asset.location,
    newDepartment: newDepartment || asset.department,
    newCustodian: newCustodian || asset.custodian,
    newCondition: newCondition || asset.condition,
    reason: reason || 'Mutasi internal aset',
    performedBy: currentUser?.fullName || 'Admin'
  };

  const updatedAsset = {
    ...asset,
    location: movRecord.newLocation,
    department: movRecord.newDepartment,
    custodian: movRecord.newCustodian,
    condition: movRecord.newCondition
  };

  await saveFixedAsset(updatedAsset);

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('asset_movements').upsert({
        id: movRecord.id,
        movement_number: movRecord.movementNumber,
        asset_id: movRecord.assetId,
        movement_date: movRecord.movementDate,
        movement_type: movRecord.movementType,
        previous_location: movRecord.previousLocation,
        previous_department: movRecord.previousDepartment,
        previous_custodian: movRecord.previousCustodian,
        previous_condition: movRecord.previousCondition,
        new_location: movRecord.newLocation,
        new_department: movRecord.newDepartment,
        new_custodian: movRecord.newCustodian,
        new_condition: movRecord.newCondition,
        reason: movRecord.reason,
        performed_by: movRecord.performedBy
      });
    } catch (e) {
      console.warn('Supabase record movement error:', e);
    }
  }

  const list = getLocal(STORAGE_KEYS.ASSET_MOVEMENTS, []);
  setLocal(STORAGE_KEYS.ASSET_MOVEMENTS, [movRecord, ...list]);

  return { success: true, movRecord, updatedAsset };
}

// ==============================================================================
// 13. PELEPASAN & PENJUALAN ASET (DISPOSAL)
// ==============================================================================

export async function fetchAssetDisposals() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('asset_disposals').select('*').order('disposal_date', { ascending: false });
      if (!error && data) {
        return data.map(d => ({
          id: d.id,
          disposalNumber: d.disposal_number,
          assetId: d.asset_id,
          assetNumber: d.asset_number,
          assetName: d.asset_name,
          disposalDate: d.disposal_date,
          disposalType: d.disposal_type,
          acquisitionCost: Number(d.acquisition_cost || 0),
          accumulatedDepreciation: Number(d.accumulated_depreciation || 0),
          bookValueAtDisposal: Number(d.book_value_at_disposal || 0),
          sellingPrice: Number(d.selling_price || 0),
          disposalExpenses: Number(d.disposal_expenses || 0),
          netProceeds: Number(d.net_proceeds || 0),
          gainOrLoss: Number(d.gain_or_loss || 0),
          buyerInfo: d.buyer_info,
          paymentAccountCode: d.payment_account_code,
          journalEntryId: d.journal_entry_id,
          notes: d.notes,
          disposedBy: d.disposed_by
        }));
      }
    } catch (e) {
      console.warn('Supabase fetch asset disposals error:', e);
    }
  }
  return getLocal(STORAGE_KEYS.ASSET_DISPOSALS, []);
}

export async function executeAssetDisposal({
  asset,
  disposalDate,
  disposalType = 'Sold', // 'Sold', 'Scrapped', 'Damaged', 'Lost'
  sellingPrice = 0,
  disposalExpenses = 0,
  paymentAccountCode = '1102', // Default Bank BCA
  buyerInfo = '',
  notes = '',
  currentUser
}) {
  if (!asset || asset.status === 'Disposed') {
    throw new Error('Aset tidak valid atau sudah berstatus Dilepas.');
  }

  const dispNumber = `DSP-${Date.now().toString().slice(-6)}`;
  const dateStr = disposalDate || new Date().toISOString().slice(0, 10);
  const cost = Number(asset.acquisitionCost) || 0;
  const accum = Number(asset.accumulatedDepreciation) || 0;
  const bookValue = Math.max(0, cost - accum);

  const price = Number(sellingPrice) || 0;
  const exp = Number(disposalExpenses) || 0;
  const netProceeds = price - exp;
  const gainOrLoss = netProceeds - bookValue; // > 0 Laba, < 0 Rugi

  const categories = await fetchAssetCategories();
  const cat = categories.find(c => c.id === asset.categoryId || c.name === asset.categoryName) || categories[0];
  const assetAcc = cat?.assetAccountCode || '1201';
  const accumAcc = cat?.accumDeprecAccountCode || '1281';

  // Buat Jurnal Pelepasan Aset
  const journalLines = [];

  // 1. Debit Kas/Bank jika ada penerimaan bersih dari penjualan
  if (netProceeds > 0) {
    journalLines.push({
      accountCode: paymentAccountCode,
      accountName: 'Kas / Bank Penerimaan Penjualan Aset',
      debit: netProceeds,
      credit: 0,
      memo: `Penerimaan hasil penjualan aset ${asset.assetNumber}`
    });
  }

  // 2. Debit Akumulasi Penyusutan (Hapus akumulasi dari neraca)
  if (accum > 0) {
    journalLines.push({
      accountCode: accumAcc,
      accountName: `Akumulasi Penyusutan - ${asset.categoryName}`,
      debit: accum,
      credit: 0,
      memo: `Penghapusan akumulasi penyusutan aset ${asset.assetNumber}`
    });
  }

  // 3. Catat Rugi (Debit) atau Laba (Kredit) Pelepasan Aset
  if (gainOrLoss < 0) {
    // Rugi Pelepasan (Debit Akun 7201)
    journalLines.push({
      accountCode: '7201',
      accountName: 'Kerugian Pelepasan / Penjualan Aset Tetap',
      debit: Math.abs(gainOrLoss),
      credit: 0,
      memo: `Rugi pelepasan aset ${asset.assetNumber}`
    });
  } else if (gainOrLoss > 0) {
    // Laba Pelepasan (Kredit Akun 7101)
    journalLines.push({
      accountCode: '7101',
      accountName: 'Keuntungan (Laba) Pelepasan / Penjualan Aset Tetap',
      debit: 0,
      credit: gainOrLoss,
      memo: `Laba pelepasan aset ${asset.assetNumber}`
    });
  }

  // 4. Kredit Harga Perolehan Aset Tetap (Hapus aset dari neraca)
  journalLines.push({
    accountCode: assetAcc,
    accountName: `Aset Tetap - ${asset.categoryName}`,
    debit: 0,
    credit: cost,
    memo: `Penghapusan harga perolehan aset ${asset.assetNumber}`
  });

  const totDebit = journalLines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totCredit = journalLines.reduce((s, l) => s + (Number(l.credit) || 0), 0);

  // Simpan Jurnal Pelepasan
  const journalEntry = await saveJournalEntry({
    entryDate: dateStr,
    sourceModule: 'Aset Tetap',
    referenceNo: dispNumber,
    description: `Pelepasan / Penjualan Aset Tetap ${asset.assetNumber} (${asset.name}) - ${disposalType}`,
    totalDebit: totDebit,
    totalCredit: totCredit,
    status: 'Posted',
    postedBy: currentUser?.fullName || 'Finance Staff',
    lines: journalLines
  });

  // Update Saldo Kas / Bank jika ada penjualan
  if (netProceeds > 0 && paymentAccountCode) {
    try {
      const coaList = await fetchCOA();
      const targetAcc = coaList.find(a => a.code === paymentAccountCode);
      if (targetAcc) {
        await saveCOAAccount({
          ...targetAcc,
          balance: (Number(targetAcc.balance) || 0) + netProceeds
        });
      }
    } catch (e) {
      console.warn('Gagal menambah saldo kas pelepasan aset:', e);
    }
  }

  // Update Status Aset menjadi 'Disposed' dan nilai buku 0
  const updatedAsset = {
    ...asset,
    status: 'Disposed',
    bookValue: 0
  };
  await saveFixedAsset(updatedAsset);

  // Simpan Data Disposal
  const disposalRecord = {
    id: `dsp-${Date.now()}`,
    disposalNumber: dispNumber,
    assetId: asset.id,
    assetNumber: asset.assetNumber,
    assetName: asset.name,
    disposalDate: dateStr,
    disposalType,
    acquisitionCost: cost,
    accumulatedDepreciation: accum,
    bookValueAtDisposal: bookValue,
    sellingPrice: price,
    disposalExpenses: exp,
    netProceeds,
    gainOrLoss,
    buyerInfo: buyerInfo || '',
    paymentAccountCode: paymentAccountCode || '',
    journalEntryId: journalEntry.id,
    notes: notes || '',
    disposedBy: currentUser?.fullName || 'Admin'
  };

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('asset_disposals').upsert({
        id: disposalRecord.id,
        disposal_number: disposalRecord.disposalNumber,
        asset_id: disposalRecord.assetId,
        asset_number: disposalRecord.assetNumber,
        asset_name: disposalRecord.assetName,
        disposal_date: disposalRecord.disposalDate,
        disposal_type: disposalRecord.disposalType,
        acquisition_cost: disposalRecord.acquisitionCost,
        accumulated_depreciation: disposalRecord.accumulatedDepreciation,
        book_value_at_disposal: disposalRecord.bookValueAtDisposal,
        selling_price: disposalRecord.sellingPrice,
        disposal_expenses: disposalRecord.disposalExpenses,
        net_proceeds: disposalRecord.netProceeds,
        gain_or_loss: disposalRecord.gainOrLoss,
        buyer_info: disposalRecord.buyerInfo,
        payment_account_code: disposalRecord.paymentAccountCode,
        journal_entry_id: disposalRecord.journalEntryId,
        notes: disposalRecord.notes,
        disposed_by: disposalRecord.disposedBy
      });
    } catch (e) {
      console.warn('Supabase upsert disposal error:', e);
    }
  }

  const localDisp = getLocal(STORAGE_KEYS.ASSET_DISPOSALS, []);
  setLocal(STORAGE_KEYS.ASSET_DISPOSALS, [disposalRecord, ...localDisp]);

  return {
    success: true,
    disposalRecord,
    journalEntry,
    updatedAsset
  };
}

// ==============================================================================
// 7. MODUL MASTER PRODUK & JASA (PRODUCTS)
// ==============================================================================
export async function fetchProducts() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('products').select('*').order('code', { ascending: true });
      if (!error && data && data.length > 0) {
        return data.map(item => ({
          id: item.id,
          code: item.code,
          barcode: item.barcode || '',
          name: item.name,
          description: item.description || '',
          unit: item.unit || 'Pcs',
          category: item.category || 'Umum',
          productType: item.product_type || 'Barang',
          imageUrl: item.image_url || '',
          isPurchased: item.is_purchased !== false,
          purchasePrice: Number(item.purchase_price || 0),
          purchaseAccountCode: item.purchase_account_code || '6-1006',
          purchaseTaxType: Number(item.purchase_tax_type || 0),
          isSold: Boolean(item.is_sold),
          sellingPrice: Number(item.selling_price || 0),
          salesAccountCode: item.sales_account_code || '4-1001',
          salesTaxType: Number(item.sales_tax_type || 0),
          discountAccountCode: item.discount_account_code || '4-1100',
          isActive: item.is_active !== false,
          createdAt: item.created_at,
          updatedAt: item.updated_at
        }));
      }
      if (error && error.code !== 'PGRST116') {
        console.warn('Supabase fetch products error:', error.message);
      }
    } catch (err) {
      console.warn('Error reading products from Supabase:', err);
    }
  }

  const localProducts = getLocal(STORAGE_KEYS.PRODUCTS, INITIAL_PRODUCTS);
  const hasLegacyProducts = Array.isArray(localProducts) && localProducts.some(p => p.id === 'prd-1' && p.purchaseAccountCode === '6105');
  if (hasLegacyProducts) {
    const LEGACY_MAP = {
      '6105': '6-1006',
      '1205': '1-1501',
      '6103': '6-1010',
      '6102': '6-1002',
      '6107': '6-1009',
      '4101': '4-1011',
      '4-41100': '4-1011',
      '4-40201': '4-1100'
    };
    const migrated = localProducts.map(p => ({
      ...p,
      purchaseAccountCode: LEGACY_MAP[p.purchaseAccountCode] || p.purchaseAccountCode,
      salesAccountCode: LEGACY_MAP[p.salesAccountCode] || p.salesAccountCode,
      discountAccountCode: LEGACY_MAP[p.discountAccountCode] || p.discountAccountCode
    }));
    setLocal(STORAGE_KEYS.PRODUCTS, migrated);
    return migrated;
  }
  return localProducts;
}

export async function saveProduct(product) {
  const supabase = getSupabase();
  const id = product.id || `prod-${Date.now()}`;
  const now = new Date().toISOString();
  
  const productData = {
    ...product,
    id,
    purchasePrice: Number(product.purchasePrice || 0),
    sellingPrice: Number(product.sellingPrice || 0),
    purchaseTaxType: Number(product.purchaseTaxType || 0),
    salesTaxType: Number(product.salesTaxType || 0),
    updatedAt: now
  };

  if (supabase) {
    try {
      const dbPayload = {
        id: productData.id,
        code: productData.code,
        barcode: productData.barcode || null,
        name: productData.name,
        description: productData.description || null,
        unit: productData.unit || 'Pcs',
        category: productData.category || null,
        product_type: productData.productType || 'Barang',
        image_url: productData.imageUrl || null,
        is_purchased: productData.isPurchased !== false,
        purchase_price: productData.purchasePrice,
        purchase_account_code: productData.purchaseAccountCode || null,
        purchase_tax_type: productData.purchaseTaxType,
        is_sold: Boolean(productData.isSold),
        selling_price: productData.sellingPrice,
        sales_account_code: productData.salesAccountCode || null,
        sales_tax_type: productData.salesTaxType,
        discount_account_code: productData.discountAccountCode || null,
        is_active: productData.isActive !== false,
        updated_at: now
      };

      const { data, error } = await supabase
        .from('products')
        .upsert(dbPayload, { onConflict: 'id' })
        .select()
        .single();

      if (!error && data) {
        const localList = getLocal(STORAGE_KEYS.PRODUCTS, INITIAL_PRODUCTS);
        const index = localList.findIndex(p => p.id === id || p.code === product.code);
        let updated;
        if (index >= 0) {
          updated = [...localList];
          updated[index] = productData;
        } else {
          updated = [productData, ...localList];
        }
        setLocal(STORAGE_KEYS.PRODUCTS, updated);
        return productData;
      }
      if (error) {
        console.warn('Supabase save product error:', error.message);
        const isMissingTable =
          error.code === '42P01' ||
          error.code === 'PGRST205' ||
          error.message?.toLowerCase().includes('does not exist');
        if (!isMissingTable) {
          if (error.code === '23505' || error.message?.includes('products_code_key')) {
            throw new Error(`Kode Produk / SKU "${productData.code}" sudah terdaftar di database. Silakan gunakan kode lain.`);
          }
          throw new Error(`Gagal menyimpan produk ke Supabase: ${error.message}`);
        }
      }
    } catch (err) {
      if (err?.message?.includes('Kode Produk') || err?.message?.includes('Gagal menyimpan produk ke Supabase')) {
        throw err;
      }
      console.warn('Error saving product to Supabase:', err);
    }
  }

  // Fallback to local
  const localList = getLocal(STORAGE_KEYS.PRODUCTS, INITIAL_PRODUCTS);
  const index = localList.findIndex(p => p.id === id || p.code === product.code);
  let updated;
  if (index >= 0) {
    updated = [...localList];
    updated[index] = productData;
  } else {
    updated = [productData, ...localList];
  }
  setLocal(STORAGE_KEYS.PRODUCTS, updated);
  return productData;
}

export async function deleteProduct(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) {
        console.warn('Supabase delete product error:', error.message);
      }
    } catch (err) {
      console.warn('Error deleting product from Supabase:', err);
    }
  }

  const localList = getLocal(STORAGE_KEYS.PRODUCTS, INITIAL_PRODUCTS);
  const filtered = localList.filter(p => p.id !== id);
  setLocal(STORAGE_KEYS.PRODUCTS, filtered);
  return true;
}

// ==============================================================================
// 11. MODUL MANAJEMEN DOKUMEN & ARSIP (RETENSI 10 TAHUN)
// ==============================================================================
export async function fetchDocuments() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('documents').select('*').order('doc_date', { ascending: false });
      if (!error && data) {
        return data.map(d => ({
          id: d.id,
          docNumber: d.doc_number,
          docType: d.doc_type,
          category: d.category,
          docDate: d.doc_date,
          partnerName: d.partner_name || '',
          partnerNpwp: d.partner_npwp || '',
          description: d.description || '',
          dppAmount: Number(d.dpp_amount || 0),
          ppnAmount: Number(d.ppn_amount || 0),
          pphAmount: Number(d.pph_amount || 0),
          totalAmount: Number(d.total_amount || 0),
          paymentInfo: d.payment_info || '',
          fileName: d.file_name || '',
          fileType: d.file_type || 'PDF',
          fileSize: Number(d.file_size || 0),
          fileDataUrl: d.file_data_url || '',
          ocrExtracted: Boolean(d.ocr_extracted),
          ocrConfirmed: Boolean(d.ocr_confirmed),
          validationStatus: d.validation_status || 'Valid',
          validationNotes: d.validation_notes || '',
          journalEntryId: d.journal_entry_id || null,
          journalEntryNumber: d.journal_entry_number || '',
          accountCode: d.account_code || '',
          version: Number(d.version || 1),
          retentionUntil: d.retention_until || '',
          isLocked: Boolean(d.is_locked),
          uploadedBy: d.uploaded_by || 'Sistem',
          createdAt: d.created_at
        }));
      }
    } catch (err) {
      console.warn('Error reading documents from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.DOCUMENTS, []);
}

export async function saveDocument(doc, currentUser = null) {
  const id = doc.id || `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const docDate = doc.docDate || new Date().toISOString().slice(0, 10);
  const retDate = new Date(docDate);
  retDate.setFullYear(retDate.getFullYear() + 10);

  const existingList = getLocal(STORAGE_KEYS.DOCUMENTS, []);
  const prev = existingList.find(d => d.id === id);

  const newDoc = {
    ...doc,
    id,
    docDate,
    version: prev ? (Number(prev.version || 1) + 1) : (Number(doc.version || 1)),
    retentionUntil: doc.retentionUntil || retDate.toISOString().slice(0, 10),
    uploadedBy: doc.uploadedBy || currentUser?.fullName || 'Staff Keuangan',
    createdAt: prev?.createdAt || new Date().toISOString()
  };

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('documents').upsert({
        id: newDoc.id,
        doc_number: newDoc.docNumber,
        doc_type: newDoc.docType,
        category: newDoc.category,
        doc_date: newDoc.docDate,
        partner_name: newDoc.partnerName || null,
        partner_npwp: newDoc.partnerNpwp || null,
        description: newDoc.description || '',
        dpp_amount: Number(newDoc.dppAmount || 0),
        ppn_amount: Number(newDoc.ppnAmount || 0),
        pph_amount: Number(newDoc.pphAmount || 0),
        total_amount: Number(newDoc.totalAmount || 0),
        payment_info: newDoc.paymentInfo || null,
        file_name: newDoc.fileName || null,
        file_type: newDoc.fileType || 'PDF',
        file_size: Number(newDoc.fileSize || 0),
        file_data_url: newDoc.fileDataUrl || null,
        ocr_extracted: Boolean(newDoc.ocrExtracted),
        ocr_confirmed: Boolean(newDoc.ocrConfirmed),
        validation_status: newDoc.validationStatus || 'Valid',
        validation_notes: newDoc.validationNotes || '',
        journal_entry_id: newDoc.journalEntryId || null,
        journal_entry_number: newDoc.journalEntryNumber || null,
        account_code: newDoc.accountCode || null,
        version: newDoc.version,
        retention_until: newDoc.retentionUntil,
        is_locked: Boolean(newDoc.isLocked),
        uploaded_by: newDoc.uploadedBy,
        updated_at: new Date().toISOString()
      });
    } catch (err) {
      console.warn('Supabase upsert document error:', err);
    }
  }

  const idx = existingList.findIndex(d => d.id === id);
  const updated = idx >= 0 ? existingList.map((d, i) => (i === idx ? newDoc : d)) : [newDoc, ...existingList];
  setLocal(STORAGE_KEYS.DOCUMENTS, updated);

  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Sistem',
    action: prev ? 'UPDATE_DOCUMENT' : 'UPLOAD_DOCUMENT',
    entityType: 'documents',
    entityId: newDoc.id,
    referenceNo: newDoc.docNumber,
    afterData: { docType: newDoc.docType, category: newDoc.category, totalAmount: newDoc.totalAmount, version: newDoc.version },
    reason: `Arsip dokumen ${newDoc.docType} (${newDoc.docNumber})`
  });

  return newDoc;
}

export async function deleteDocument(doc, currentUser = null) {
  if (doc.isLocked || doc.journalEntryId) {
    throw new Error('Dokumen yang sudah dikunci atau terhubung dengan jurnal tidak dapat dihapus (kebijakan retensi 10 tahun).');
  }
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('documents').delete().eq('id', doc.id);
    } catch (err) {
      handleFinancialWriteError('documents (delete)', err);
    }
  }
  const existing = getLocal(STORAGE_KEYS.DOCUMENTS, []);
  setLocal(STORAGE_KEYS.DOCUMENTS, existing.filter(d => d.id !== doc.id));
  await recordAuditLog({
    userId: currentUser?.id || null,
    userName: currentUser?.fullName || 'Sistem',
    action: 'DELETE_DOCUMENT',
    entityType: 'documents',
    entityId: doc.id,
    referenceNo: doc.docNumber,
    reason: 'Penghapusan dokumen draft yang belum terhubung jurnal'
  });
  return true;
}

// ==============================================================================
// 12. MODUL PENJUALAN & PIUTANG USAHA (CUSTOMERS & SALES INVOICES)
// ==============================================================================
export async function fetchCustomers() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('customers').select('*').order('name', { ascending: true });
      if (!error && data) {
        return data.map(c => ({
          id: c.id,
          code: c.code,
          name: c.name,
          npwp: c.npwp || '',
          email: c.email || '',
          phone: c.phone || '',
          address: c.address || '',
          paymentTerm: c.payment_term || 'Net 30',
          status: c.status || 'Aktif'
        }));
      }
    } catch (err) {
      console.warn('Error reading customers:', err);
    }
  }
  return getLocal(STORAGE_KEYS.CUSTOMERS, []);
}

export async function saveCustomer(customer) {
  const id = customer.id || `cust-${Date.now()}`;
  const newCust = { ...customer, id };
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('customers').upsert({
        id: newCust.id,
        code: newCust.code,
        name: newCust.name,
        npwp: newCust.npwp || null,
        email: newCust.email || null,
        phone: newCust.phone || null,
        address: newCust.address || null,
        payment_term: newCust.paymentTerm || 'Net 30',
        status: newCust.status || 'Aktif'
      });
    } catch (err) {
      console.warn('Supabase upsert customer error:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.CUSTOMERS, []);
  const idx = local.findIndex(c => c.id === id);
  setLocal(STORAGE_KEYS.CUSTOMERS, idx >= 0 ? local.map((c, i) => (i === idx ? newCust : c)) : [newCust, ...local]);
  return newCust;
}

export async function fetchSalesInvoices() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('sales_invoices').select('*').order('invoice_date', { ascending: false });
      if (!error && data) {
        return data.map(s => ({
          id: s.id,
          invoiceNumber: s.invoice_number,
          invoiceDate: s.invoice_date,
          dueDate: s.due_date,
          customerId: s.customer_id,
          customerName: s.customer_name,
          title: s.title,
          department: s.department || 'Marketing & Sales',
          subtotal: Number(s.subtotal || 0),
          discount: Number(s.discount || 0),
          dpp: Number(s.dpp || 0),
          ppnRate: Number(s.ppn_rate || 0),
          ppnAmount: Number(s.ppn_amount || 0),
          totalAmount: Number(s.total_amount || 0),
          paidAmount: Number(s.paid_amount || 0),
          remainingAmount: Number(s.remaining_amount || 0),
          status: s.status || 'Draft',
          arAccountCode: s.ar_account_code || '1-1003',
          salesAccountCode: s.sales_account_code || '4-1001',
          tourCode: s.tour_code || '',
          bookingId: s.booking_id || null,
          salesOrderId: s.sales_order_id || null,
          deferRevenue: Boolean(s.defer_revenue),
          deferredRevenueAmount: Number(s.deferred_revenue_amount || 0),
          advanceAllocated: Number(s.advance_allocated || 0),
          paymentTermType: s.payment_term_type || '',
          items: s.items || [],
          paymentHistory: s.payment_history || [],
          journalEntryId: s.journal_entry_id || null,
          journalEntryNumber: s.journal_entry_number || '',
          createdBy: s.created_by || 'Sistem'
        }));
      }
    } catch (err) {
      console.warn('Error reading sales_invoices:', err);
    }
  }
  return getLocal(STORAGE_KEYS.SALES_INVOICES, []);
}

export async function saveSalesInvoice(inv, options = {}) {
  const { postNow = false, syncPostedJournal = false, currentUser = null, coaList = [], mappings = [] } = options;
  const id = inv.id || `sinv-${Date.now()}`;
  const subtotal = Number(inv.subtotal || 0);
  const discount = Number(inv.discount || 0);
  const dpp = Math.max(0, subtotal - discount);
  const ppnAmount = Number(inv.ppnAmount || 0);
  const totalAmount = dpp + ppnAmount;
  const paidAmount = Number(inv.paidAmount || 0);

  if (syncPostedJournal && totalAmount < paidAmount - 0.01) {
    throw new Error(
      `Total faktur baru (Rp ${totalAmount.toLocaleString('id-ID')}) tidak boleh lebih kecil dari pembayaran yang sudah diterima (Rp ${paidAmount.toLocaleString('id-ID')}). Batalkan pembayaran terlebih dahulu.`
    );
  }

  const remainingAfterEdit = Math.max(0, totalAmount - paidAmount);
  const computedStatus = syncPostedJournal
    ? (paidAmount > 0 ? (remainingAfterEdit <= 0.01 ? 'Lunas' : 'Dibayar Sebagian') : (inv.status === 'Lunas' || inv.status === 'Dibayar Sebagian' || inv.status === 'Sebagian Dibayar' ? 'Belum Dibayar' : (inv.status || 'Posted')))
    : (postNow ? 'Posted' : (inv.status || 'Draft'));

  let newInv = {
    ...inv,
    id,
    subtotal,
    discount,
    dpp,
    ppnAmount,
    totalAmount,
    paidAmount,
    remainingAmount: computedStatus === 'Lunas' ? 0 : remainingAfterEdit,
    status: computedStatus,
    createdBy: inv.createdBy || currentUser?.fullName || 'Staff Keuangan'
  };

  const supabase = getSupabase();
  const shouldPostViaRpc = Boolean(postNow && !syncPostedJournal && newInv.status !== 'Draft');
  const upsertSalesInvoiceRow = async (rowInv, statusOverride) => {
    const basePayload = {
      id: rowInv.id,
      invoice_number: rowInv.invoiceNumber,
      invoice_date: rowInv.invoiceDate,
      due_date: rowInv.dueDate || null,
      customer_id: rowInv.customerId || null,
      customer_name: rowInv.customerName,
      title: rowInv.title,
      department: rowInv.department,
      subtotal: rowInv.subtotal,
      discount: rowInv.discount,
      dpp: rowInv.dpp,
      ppn_rate: Number(rowInv.ppnRate || 0),
      ppn_amount: rowInv.ppnAmount,
      total_amount: rowInv.totalAmount,
      paid_amount: rowInv.paidAmount,
      remaining_amount: rowInv.remainingAmount,
      status: statusOverride,
      ar_account_code: rowInv.arAccountCode || '1-1003',
      sales_account_code: rowInv.salesAccountCode || '4-1001',
      items: rowInv.items || [],
      payment_history: rowInv.paymentHistory || [],
      journal_entry_id: rowInv.journalEntryId || null,
      journal_entry_number: rowInv.journalEntryNumber || null,
      created_by: rowInv.createdBy,
      updated_at: new Date().toISOString()
    };
    const extendedPayload = {
      ...basePayload,
      tour_code: rowInv.tourCode || null,
      booking_id: rowInv.bookingId || null,
      sales_order_id: rowInv.salesOrderId || null,
      defer_revenue: Boolean(rowInv.deferRevenue),
      deferred_revenue_amount: Number(rowInv.deferredRevenueAmount || 0),
      advance_allocated: Number(rowInv.advanceAllocated || 0),
      payment_term_type: rowInv.paymentTermType || null
    };
    const { error } = await supabase.from('sales_invoices').upsert(extendedPayload);
    if (error && (error.code === 'PGRST204' || error.message?.includes('column'))) {
      const { error: baseErr } = await supabase.from('sales_invoices').upsert(basePayload);
      if (baseErr) handleFinancialWriteError('sales_invoices (upsert base)', baseErr);
    } else if (error) {
      handleFinancialWriteError('sales_invoices (upsert)', error);
    }
  };

  // LANGKAH 1 (Anti-Jurnal-Yatim): Simpan sales_invoices sebagai Draft TERLEBIH DAHULU
  // sebelum membuat jurnal. Jika upsert ditolak (RLS/constraint/jaringan), jurnal TIDAK akan terbentuk.
  if (supabase && shouldPostViaRpc) {
    try {
      await upsertSalesInvoiceRow(newInv, 'Draft');
    } catch (err) {
      handleFinancialWriteError('sales_invoices (pre-save draft)', err);
    }
  }

  let createdJournal = null;
  if ((postNow && !newInv.journalEntryId) || syncPostedJournal) {
    const taxSettings = await fetchTaxSettings(coaList);
    const withheldPphType = newInv.withheldPphType || 'Non-PPh';
    const withheldPphAmount = Number(newInv.withheldPphAmount || 0);

    const resolvedSalesTax = resolveSalesTaxAccounts({
      taxSettings,
      coaList,
      ppnRate: ppnAmount > 0 ? (newInv.ppnRate || 11) : 0,
      withheldPphType: withheldPphAmount > 0 ? withheldPphType : 'Non-PPh',
      transactionDate: newInv.invoiceDate
    });

    const arCode = newInv.arAccountCode || resolvedSalesTax.arAccount?.code || mappings.find(m => m.mappingKey === 'default_ar')?.accountCode || '1-1003';
    const salesCode = newInv.salesAccountCode || mappings.find(m => m.mappingKey === 'default_sales')?.accountCode || '4-1001';
    const discCode = mappings.find(m => m.mappingKey === 'default_sales_discount')?.accountCode || '4-1100';
    const ppnOutCode = resolvedSalesTax.ppnOutAccount?.code || taxSettings.ppnKeluaranAccountCode || mappings.find(m => m.mappingKey === 'default_ppn_keluaran')?.accountCode || '2-1006';
    const pphPrepaidCode = resolvedSalesTax.pphPrepaidAccount?.code || '';

    const getName = (code, fb) => coaList.find(c => c.code === code)?.name || fb;
    const netArDebit = Math.max(0, totalAmount - (pphPrepaidCode ? withheldPphAmount : 0));

    const lines = [
      {
        accountCode: arCode,
        accountName: getName(arCode, 'Piutang Usaha'),
        description: `Piutang atas ${newInv.invoiceNumber} (${newInv.customerName})`,
        debit: netArDebit,
        credit: 0
      }
    ];

    if (withheldPphAmount > 0 && pphPrepaidCode) {
      lines.push({
        accountCode: pphPrepaidCode,
        accountName: getName(pphPrepaidCode, `${withheldPphType} Dibayar Dimuka`),
        description: `${withheldPphType} Dibayar Dimuka dipotong pelanggan (${newInv.invoiceNumber})`,
        debit: withheldPphAmount,
        credit: 0
      });
    }

    if (discount > 0) {
      lines.push({
        accountCode: discCode,
        accountName: getName(discCode, 'Diskon Penjualan'),
        description: `Diskon Penjualan ${newInv.invoiceNumber}`,
        debit: discount,
        credit: 0
      });
    }

    // Kredit Pendapatan: pecah otomatis per akun COA Penjualan dari Master Produk pada tiap baris item
    const activeSalesItems = (newInv.items || [])
      .map(it => {
        const q = Number(it.qty || 1);
        const p = Number(it.unitPrice ?? it.price ?? 0);
        const fee = Number(it.serviceFee || 0);
        const gross = it.amount !== undefined ? (Number(it.amount) + Number(it.discount || 0)) : (q * p + fee);
        return {
          accountCode: it.salesAccountCode || salesCode,
          description: it.description || newInv.title,
          gross: Math.max(0, gross)
        };
      })
      .filter(it => it.gross > 0);

    if (activeSalesItems.length > 0 && subtotal > 0) {
      const groupedByCoa = new Map();
      const rawSum = activeSalesItems.reduce((s, it) => s + it.gross, 0);
      const ratio = rawSum > 0 ? subtotal / rawSum : 1;
      let allocated = 0;

      activeSalesItems.forEach((it, idx) => {
        const isLast = idx === activeSalesItems.length - 1;
        const amt = isLast ? Math.max(0, subtotal - allocated) : Math.round(it.gross * ratio);
        allocated += amt;
        if (amt <= 0) return;
        const prev = groupedByCoa.get(it.accountCode) || { amount: 0, descs: [] };
        prev.amount += amt;
        if (it.description && !prev.descs.includes(it.description)) prev.descs.push(it.description);
        groupedByCoa.set(it.accountCode, prev);
      });

      for (const [accCode, info] of groupedByCoa.entries()) {
        lines.push({
          accountCode: accCode,
          accountName: getName(accCode, 'Pendapatan Jasa & Proyek'),
          description: `Pendapatan ${info.descs.join(', ') || newInv.title}`,
          debit: 0,
          credit: info.amount
        });
      }
    } else {
      lines.push({
        accountCode: salesCode,
        accountName: getName(salesCode, 'Pendapatan Jasa & Proyek'),
        description: `Pendapatan ${newInv.title}`,
        debit: 0,
        credit: subtotal
      });
    }

    if (ppnAmount > 0) {
      lines.push({
        accountCode: ppnOutCode,
        accountName: getName(ppnOutCode, 'Hutang Pajak - PPN Keluaran'),
        description: `PPN Keluaran (${newInv.ppnRate || 11}%) atas ${newInv.invoiceNumber}`,
        debit: 0,
        credit: ppnAmount
      });
    }

    const journal = await saveJournalEntry({
      ...(syncPostedJournal && newInv.journalEntryId ? { id: newInv.journalEntryId, entryNumber: newInv.journalEntryNumber } : {}),
      entryDate: newInv.invoiceDate,
      journalType: 'Jurnal Penjualan',
      sourceModule: 'Penjualan',
      referenceId: id,
      referenceNo: newInv.invoiceNumber,
      description: `Faktur Penjualan ${newInv.invoiceNumber} - ${newInv.customerName}: ${newInv.title}`,
      vendorOrCustomer: newInv.customerName,
      department: newInv.department || 'Marketing & Sales',
      tourCode: newInv.tourCode || '',
      status: 'Posted',
      lines
    }, { currentUser, validate: true, syncExisting: syncPostedJournal });

    if (!syncPostedJournal) {
      createdJournal = journal;
    }
    newInv.journalEntryId = journal.id;
    newInv.journalEntryNumber = journal.entryNumber;
    newInv.taxConfigSnapshot = resolvedSalesTax.snapshot;
    if (withheldPphAmount > 0 && pphPrepaidCode) {
      newInv.remainingAmount = newInv.status === 'Lunas' ? 0 : Math.max(0, netArDebit - Number(newInv.paidAmount || 0));
    }
    if (syncPostedJournal) {
      await recordAuditLog({
        userName: currentUser?.fullName || 'Staff Keuangan',
        action: 'EDIT_POSTED_INVOICE',
        entityType: 'sales_invoices',
        entityId: newInv.id,
        referenceNo: newInv.invoiceNumber,
        afterData: {
          totalAmount: newInv.totalAmount,
          dpp: newInv.dpp,
          ppnAmount: newInv.ppnAmount,
          journalEntryNumber: journal.entryNumber,
          status: newInv.status
        },
        reason: 'Edit faktur penjualan terposting & sinkronisasi otomatis Jurnal/COA'
      });
    }
  }

  if (supabase) {
    try {
      const upsertStatus = shouldPostViaRpc ? 'Draft' : newInv.status;
      await upsertSalesInvoiceRow(newInv, upsertStatus);
      if (shouldPostViaRpc) {
        const { error: rpcErr } = await supabase.rpc('change_sales_invoice_status', {
          p_invoice_id: newInv.id,
          p_new_status: newInv.status,
          p_reason: 'Posting faktur penjualan'
        });
        if (rpcErr) handleFinancialWriteError('change_sales_invoice_status', rpcErr);
      }
    } catch (err) {
      if (createdJournal) {
        try {
          await reverseJournalEntry(
            createdJournal,
            currentUser,
            `Auto-rollback: gagal memposting faktur ${newInv.invoiceNumber}`
          );
        } catch (rbErr) {
          console.error('Auto-rollback jurnal gagal:', rbErr);
        }
      }
      handleFinancialWriteError('sales_invoices (upsert)', err);
    }
  }

  const local = getLocal(STORAGE_KEYS.SALES_INVOICES, []);
  const idx = local.findIndex(s => s.id === id);
  setLocal(STORAGE_KEYS.SALES_INVOICES, idx >= 0 ? local.map((s, i) => (i === idx ? newInv : s)) : [newInv, ...local]);
  return newInv;
}

export async function receiveSalesPayment({ invoice, paymentDate, amount, cashAccountCode, cashAccountName, referenceNo, currentUser, coaList = [] }) {
  const payAmt = Number(amount) || 0;
  if (payAmt <= 0 || payAmt > Number(invoice.remainingAmount || invoice.totalAmount)) {
    throw new Error('Nominal penerimaan piutang harus > 0 dan tidak melebihi sisa piutang.');
  }

  const arCode = invoice.arAccountCode || '1120';
  const arName = coaList.find(c => c.code === arCode)?.name || 'Piutang Usaha';

  const journal = await saveJournalEntry({
    entryDate: paymentDate,
    journalType: 'Jurnal Penerimaan Kas',
    sourceModule: 'Penjualan (Pelunasan)',
    referenceId: invoice.id,
    referenceNo: referenceNo || `RCV-${invoice.invoiceNumber}`,
    description: `Penerimaan Piutang ${invoice.invoiceNumber} dari ${invoice.customerName}`,
    vendorOrCustomer: invoice.customerName,
    department: invoice.department || 'Finance & Accounting',
    status: 'Posted',
    lines: [
      {
        accountCode: cashAccountCode,
        accountName: cashAccountName,
        description: `Penerimaan Kas/Bank (${referenceNo || invoice.invoiceNumber})`,
        debit: payAmt,
        credit: 0
      },
      {
        accountCode: arCode,
        accountName: arName,
        description: `Pelunasan Piutang ${invoice.invoiceNumber}`,
        debit: 0,
        credit: payAmt
      }
    ]
  }, { currentUser, validate: true });

  const newPaid = Number(invoice.paidAmount || 0) + payAmt;
  const newRemaining = Math.max(0, Number(invoice.totalAmount) - newPaid);
  const newStatus = newRemaining <= 0 ? 'Lunas' : 'Sebagian Dibayar';

  const payRecord = {
    id: `rcv-${Date.now()}`,
    paymentDate,
    referenceNo: referenceNo || journal.entryNumber,
    cashAccountCode,
    cashAccountName,
    amount: payAmt,
    journalEntryNumber: journal.entryNumber
  };

  const updatedInv = {
    ...invoice,
    paidAmount: newPaid,
    remainingAmount: newRemaining,
    status: newStatus,
    paymentHistory: [payRecord, ...(invoice.paymentHistory || [])]
  };

  return saveSalesInvoice(updatedInv, { postNow: false, currentUser });
}

export async function deleteSalesInvoice(id, currentUser = null) {
  const [existingPayments, existingAllocations] = await Promise.all([
    fetchPayments(),
    fetchPaymentAllocations()
  ]);
  const delCheck = validateInvoiceCanBeDeletedOrVoided({ id }, 'sales', existingPayments, existingAllocations);
  if (!delCheck.ok) {
    throw new Error(delCheck.message);
  }

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('sales_invoices').delete().eq('id', id);
    } catch (err) {
      console.warn('Supabase delete sales_invoices error:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.SALES_INVOICES, []);
  const target = local.find(s => s.id === id);
  setLocal(STORAGE_KEYS.SALES_INVOICES, local.filter(s => s.id !== id));

  await recordAuditLog({
    userName: currentUser?.fullName || 'Sistem',
    action: 'DELETE_SALES_DRAFT',
    entityType: 'sales_invoices',
    entityId: id,
    referenceNo: target?.invoiceNumber || id,
    beforeData: target || null,
    reason: 'Hapus draft faktur penjualan'
  });
}

export async function voidSalesInvoice(invoice, reason = 'Dibatalkan oleh pengguna', currentUser = null) {
  if (!invoice) throw new Error('Data faktur tidak ditemukan.');
  if (invoice.status === 'Void/Cancelled') {
    throw new Error(`Faktur ${invoice.invoiceNumber} sudah berstatus Void/Cancelled.`);
  }
  if (!String(reason || '').trim()) {
    throw new Error('Alasan Void faktur wajib diisi.');
  }

  // Aturan Tahap 3.1 & 3.6: Tolak void jika masih ada pembayaran aktif atau periode terkunci
  const [existingPayments, existingAllocations, periods] = await Promise.all([
    fetchPayments(),
    fetchPaymentAllocations(),
    fetchAccountingPeriods()
  ]);
  const delCheck = validateInvoiceCanBeDeletedOrVoided(invoice, 'sales', existingPayments, existingAllocations);
  if (!delCheck.ok) {
    throw new Error(delCheck.message);
  }
  const periodCheck = validatePeriodNotLocked(invoice.invoiceDate, periods);
  if (!periodCheck.ok) {
    throw new Error(periodCheck.message);
  }

  // Reversal semua jurnal Posted terkait faktur ini (jurnal penjualan + jurnal penerimaan kas jika ada)
  const allJournals = await fetchJournalEntries();
  const paymentJournalNos = new Set(
    (invoice.paymentHistory || []).map(p => p.journalEntryNumber).filter(Boolean)
  );
  const relatedPosted = allJournals.filter(j =>
    j.status === 'Posted' && (
      j.id === invoice.journalEntryId ||
      (invoice.journalEntryNumber && j.entryNumber === invoice.journalEntryNumber) ||
      (j.referenceId && j.referenceId === invoice.id) ||
      paymentJournalNos.has(j.entryNumber)
    )
  );

  for (const j of relatedPosted) {
    try {
      await reverseJournalEntry(j, `Void Faktur ${invoice.invoiceNumber}: ${reason}`, currentUser, { skipSourceSync: true });
    } catch (err) {
      console.warn(`Reversal jurnal ${j.entryNumber} saat void faktur:`, err);
    }
  }

  const voidedInv = {
    ...invoice,
    status: 'Void/Cancelled',
    remainingAmount: 0,
    voidReason: reason,
    voidedBy: currentUser?.fullName || 'Sistem',
    voidedAt: new Date().toISOString()
  };

  const saved = await saveSalesInvoice(voidedInv, { postNow: false, currentUser });

  await recordAuditLog({
    userName: currentUser?.fullName || 'Sistem',
    action: 'VOID_SALES_INVOICE',
    entityType: 'sales_invoices',
    entityId: invoice.id,
    referenceNo: invoice.invoiceNumber,
    beforeData: { status: invoice.status, totalAmount: invoice.totalAmount, paidAmount: invoice.paidAmount },
    afterData: { status: 'Void/Cancelled', reversedJournals: relatedPosted.map(j => j.entryNumber) },
    reason
  });

  return saved;
}

// ==============================================================================
// 13. MODUL BIAYA OPERASIONAL & KAS/BANK (+ REKONSILIASI)
// ==============================================================================
export async function fetchOperationalExpenses() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('operational_expenses').select('*').order('expense_date', { ascending: false });
      if (!error && data) {
        return data.map(e => ({
          id: e.id,
          expenseNumber: e.expense_number,
          expenseDate: e.expense_date,
          category: e.category,
          department: e.department,
          payeeName: e.payee_name || '',
          description: e.description,
          expenseAccountCode: e.expense_account_code,
          expenseAccountName: e.expense_account_name,
          paymentAccountCode: e.payment_account_code,
          paymentAccountName: e.payment_account_name,
          dppAmount: Number(e.dpp_amount || 0),
          ppnAmount: Number(e.ppn_amount || 0),
          totalAmount: Number(e.total_amount || 0),
          referenceNo: e.reference_no || '',
          status: e.status || 'Posted',
          journalEntryId: e.journal_entry_id || null,
          journalEntryNumber: e.journal_entry_number || '',
          createdBy: e.created_by || 'Sistem'
        }));
      }
    } catch (err) {
      console.warn('Error reading operational_expenses:', err);
    }
  }
  return getLocal(STORAGE_KEYS.OPERATIONAL_EXPENSES, []);
}

export async function saveOperationalExpense(exp, options = {}) {
  const { postNow = true, currentUser = null, coaList = [] } = options;
  const id = exp.id || `exp-${Date.now()}`;
  const dpp = Number(exp.dppAmount || 0);
  const ppn = Number(exp.ppnAmount || 0);
  const total = dpp + ppn;

  let newExp = {
    ...exp,
    id,
    dppAmount: dpp,
    ppnAmount: ppn,
    totalAmount: total,
    status: postNow ? 'Posted' : (exp.status || 'Draft'),
    createdBy: exp.createdBy || currentUser?.fullName || 'Staff Keuangan'
  };

  if (postNow && !newExp.journalEntryId) {
    const lines = [
      {
        accountCode: newExp.expenseAccountCode,
        accountName: newExp.expenseAccountName || coaList.find(c => c.code === newExp.expenseAccountCode)?.name || 'Beban Operasional',
        description: newExp.description,
        debit: dpp,
        credit: 0
      }
    ];
    if (ppn > 0) {
      lines.push({
        accountCode: '1601',
        accountName: 'PPN Masukan (Pajak Masukan)',
        description: `PPN Masukan atas ${newExp.expenseNumber}`,
        debit: ppn,
        credit: 0
      });
    }
    lines.push({
      accountCode: newExp.paymentAccountCode,
      accountName: newExp.paymentAccountName || coaList.find(c => c.code === newExp.paymentAccountCode)?.name || 'Kas / Bank',
      description: `Pembayaran biaya ${newExp.expenseNumber}`,
      debit: 0,
      credit: total
    });

    const journal = await saveJournalEntry({
      entryDate: newExp.expenseDate,
      journalType: newExp.paymentAccountCode === '1101' ? 'Jurnal Pengeluaran Kas' : 'Jurnal Bank',
      sourceModule: 'Biaya Operasional',
      referenceId: id,
      referenceNo: newExp.referenceNo || newExp.expenseNumber,
      description: `Biaya ${newExp.category}: ${newExp.description}`,
      vendorOrCustomer: newExp.payeeName || '',
      department: newExp.department || 'Operations',
      status: 'Posted',
      lines
    }, { currentUser, validate: true });

    newExp.journalEntryId = journal.id;
    newExp.journalEntryNumber = journal.entryNumber;
  }

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('operational_expenses').upsert({
        id: newExp.id,
        expense_number: newExp.expenseNumber,
        expense_date: newExp.expenseDate,
        category: newExp.category,
        department: newExp.department,
        payee_name: newExp.payeeName || null,
        description: newExp.description,
        expense_account_code: newExp.expenseAccountCode,
        expense_account_name: newExp.expenseAccountName,
        payment_account_code: newExp.paymentAccountCode,
        payment_account_name: newExp.paymentAccountName,
        dpp_amount: newExp.dppAmount,
        ppn_amount: newExp.ppnAmount,
        total_amount: newExp.totalAmount,
        reference_no: newExp.referenceNo || null,
        status: newExp.status,
        journal_entry_id: newExp.journalEntryId || null,
        journal_entry_number: newExp.journalEntryNumber || null,
        created_by: newExp.createdBy
      });
    } catch (err) {
      handleFinancialWriteError('operational_expenses (upsert)', err);
    }
  }

  const local = getLocal(STORAGE_KEYS.OPERATIONAL_EXPENSES, []);
  const idx = local.findIndex(e => e.id === id);
  setLocal(STORAGE_KEYS.OPERATIONAL_EXPENSES, idx >= 0 ? local.map((e, i) => (i === idx ? newExp : e)) : [newExp, ...local]);
  return newExp;
}

export async function fetchCashBankTransactions() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('cash_bank_transactions').select('*').order('tx_date', { ascending: false });
      if (!error && data) {
        return data.map(t => ({
          id: t.id,
          txNumber: t.tx_number,
          txDate: t.tx_date,
          txType: t.tx_type,
          cashAccountCode: t.cash_account_code,
          cashAccountName: t.cash_account_name,
          contraAccountCode: t.contra_account_code,
          contraAccountName: t.contra_account_name,
          partnerName: t.partner_name || '',
          referenceNo: t.reference_no || '',
          description: t.description,
          amount: Number(t.amount || 0),
          isReconciled: Boolean(t.is_reconciled),
          reconciledAt: t.reconciled_at || null,
          reconciledBy: t.reconciled_by || '',
          bankStatementRef: t.bank_statement_ref || '',
          status: t.status || 'Posted',
          journalEntryId: t.journal_entry_id || null,
          journalEntryNumber: t.journal_entry_number || '',
          createdBy: t.created_by || 'Sistem'
        }));
      }
    } catch (err) {
      console.warn('Error reading cash_bank_transactions:', err);
    }
  }
  return getLocal(STORAGE_KEYS.CASH_BANK_TX, []);
}

export async function saveCashBankTransaction(tx, options = {}) {
  const { currentUser = null, postJournal = true } = options;
  const id = tx.id || `cb-${Date.now()}`;
  const amount = Number(tx.amount || 0);

  let newTx = {
    ...tx,
    id,
    amount,
    status: 'Posted',
    createdBy: tx.createdBy || currentUser?.fullName || 'Staff Keuangan'
  };

  if (postJournal && !newTx.journalEntryId) {
    const isIncoming = newTx.txType === 'Kas Masuk';
    const jType = newTx.txType === 'Kas Masuk'
      ? 'Jurnal Penerimaan Kas'
      : (newTx.txType === 'Transfer Bank' ? 'Jurnal Bank' : 'Jurnal Pengeluaran Kas');

    const lines = isIncoming
      ? [
          { accountCode: newTx.cashAccountCode, accountName: newTx.cashAccountName, description: newTx.description, debit: amount, credit: 0 },
          { accountCode: newTx.contraAccountCode, accountName: newTx.contraAccountName, description: newTx.description, debit: 0, credit: amount }
        ]
      : [
          { accountCode: newTx.contraAccountCode, accountName: newTx.contraAccountName, description: newTx.description, debit: amount, credit: 0 },
          { accountCode: newTx.cashAccountCode, accountName: newTx.cashAccountName, description: newTx.description, debit: 0, credit: amount }
        ];

    const journal = await saveJournalEntry({
      entryDate: newTx.txDate,
      journalType: jType,
      sourceModule: 'Kas & Bank',
      referenceId: id,
      referenceNo: newTx.referenceNo || newTx.txNumber,
      description: `${newTx.txType}: ${newTx.description}`,
      vendorOrCustomer: newTx.partnerName || '',
      department: 'Finance & Accounting',
      status: 'Posted',
      lines
    }, { currentUser, validate: true });

    newTx.journalEntryId = journal.id;
    newTx.journalEntryNumber = journal.entryNumber;
  }

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('cash_bank_transactions').upsert({
        id: newTx.id,
        tx_number: newTx.txNumber,
        tx_date: newTx.txDate,
        tx_type: newTx.txType,
        cash_account_code: newTx.cashAccountCode,
        cash_account_name: newTx.cashAccountName,
        contra_account_code: newTx.contraAccountCode,
        contra_account_name: newTx.contraAccountName,
        partner_name: newTx.partnerName || null,
        reference_no: newTx.referenceNo || null,
        description: newTx.description,
        amount: newTx.amount,
        is_reconciled: Boolean(newTx.isReconciled),
        reconciled_at: newTx.reconciledAt || null,
        reconciled_by: newTx.reconciledBy || null,
        bank_statement_ref: newTx.bankStatementRef || null,
        status: newTx.status,
        journal_entry_id: newTx.journalEntryId || null,
        journal_entry_number: newTx.journalEntryNumber || null,
        created_by: newTx.createdBy
      });
    } catch (err) {
      handleFinancialWriteError('cash_bank_transactions (upsert)', err);
    }
  }

  const local = getLocal(STORAGE_KEYS.CASH_BANK_TX, []);
  const idx = local.findIndex(t => t.id === id);
  setLocal(STORAGE_KEYS.CASH_BANK_TX, idx >= 0 ? local.map((t, i) => (i === idx ? newTx : t)) : [newTx, ...local]);
  return newTx;
}

// ==============================================================================
// 11. MODUL TRAVEL ERP (MASTER TOUR, ITINERARY, BUDGET COSTING, BOOKING)
// ==============================================================================
const INITIAL_TOURS = [
  {
    id: 'tour-1',
    tourCode: 'CNY-TEJO-1111-2026',
    name: 'Wonderful Yunnan 10D8N (Kunming - Dali - Lijiang)',
    category: 'International',
    destination: 'Kunming, Dali, Lijiang (China)',
    departureDate: '2026-11-11',
    returnDate: '2026-11-20',
    durationDays: 10,
    quota: 40,
    minGo: 15,
    tourLeader: 'Budi Santoso (TL Senior)',
    status: 'Open Booking'
  },
  {
    id: 'tour-2',
    tourCode: 'JPN-SAKU-0405-2026',
    name: 'Japan Golden Route Sakura 8D6N',
    category: 'International',
    destination: 'Tokyo - Mt. Fuji - Kyoto - Osaka',
    departureDate: '2026-04-05',
    returnDate: '2026-04-12',
    durationDays: 8,
    quota: 30,
    minGo: 15,
    tourLeader: 'Sinta Wijaya',
    status: 'Completed'
  }
];

const INITIAL_TOUR_ITINERARIES = [
  {
    id: 'itin-tour-1',
    tourCode: 'CNY-TEJO-1111-2026',
    days: [
      { dayNumber: 1, title: 'Jakarta – Kunming', activities: ['Penerbangan Jakarta menuju Kunming', 'Check In Hotel', 'Dinner'] },
      { dayNumber: 2, title: 'Kunming – Dali', activities: ['Breakfast', 'Three Pagoda', 'Lunch', 'Dali Ancient Town', 'Dinner'] }
    ]
  }
];

const INITIAL_TOUR_BUDGETS = [
  {
    id: 'bdg-tour-1',
    tourCode: 'CNY-TEJO-1111-2026',
    status: 'Approved',
    paxCount: 25,
    targetMarginPercent: 25,
    approvedBy: 'Direktur Keuangan',
    approvedAt: '2026-10-01T10:00:00Z',
    lines: [
      { id: 'bl-1', category: 'Transport', productId: '', productName: 'Tiket Pesawat PP (CGK-KMG)', coaCode: '5-1001', vendorName: 'China Southern Airlines', costingMethod: 'Per Pax', qty: 25, unitPrice: 7500000 },
      { id: 'bl-2', category: 'Transport', productId: '', productName: 'Bus Pariwisata Executive', coaCode: '5-1002', vendorName: 'PO ABC Transport', costingMethod: 'Per Group', qty: 1, unitPrice: 18000000 },
      { id: 'bl-3', category: 'Hotel', productId: '', productName: 'Holiday Inn Kunming / Setaraf *4', coaCode: '5-1003', vendorName: 'Holiday Inn Kunming', costingMethod: 'Per Room', qty: 13, unitPrice: 3600000 },
      { id: 'bl-4', category: 'Guide & TL', productId: '', productName: 'Tour Leader & Local Guide', coaCode: '5-1005', vendorName: 'Guide China Partner', costingMethod: 'Fixed', qty: 1, unitPrice: 12000000 }
    ]
  }
];

const INITIAL_TOUR_BOOKINGS = [
  {
    id: 'bk-1',
    bookingNumber: 'BK-202610-001',
    tourCode: 'CNY-TEJO-1111-2026',
    customerName: 'PT Maju Bersama (Group Incentive)',
    seats: 20,
    pricePerPax: 12500000,
    totalAmount: 250000000,
    bookingDate: '2026-10-12',
    status: 'Confirmed'
  },
  {
    id: 'bk-2',
    bookingNumber: 'BK-202610-002',
    tourCode: 'CNY-TEJO-1111-2026',
    customerName: 'Keluarga Hendra Gunawan',
    seats: 8,
    pricePerPax: 12500000,
    totalAmount: 100000000,
    bookingDate: '2026-10-15',
    status: 'Confirmed'
  }
];

function mergeRemoteAndLocal(remoteRows = [], localRows = [], altKey = null) {
  if (!Array.isArray(localRows) || localRows.length === 0) return remoteRows;
  const remoteIds = new Set(remoteRows.map(r => r.id));
  const remoteAltKeys = altKey ? new Set(remoteRows.map(r => r[altKey]).filter(Boolean)) : null;
  const localOnly = localRows.filter(l => {
    if (remoteIds.has(l.id)) return false;
    if (remoteAltKeys && l[altKey] && remoteAltKeys.has(l[altKey])) return false;
    return true;
  });
  return [...remoteRows, ...localOnly];
}

export async function fetchTours() {
  const supabase = getSupabase();
  const localCache = getLocal(STORAGE_KEYS.TOURS, []);
  if (supabase) {
    try {
      const { data, error } = await supabase.from('tours').select('*').order('departure_date', { ascending: false });
      if (!error && Array.isArray(data)) {
        const mapped = data.map(t => ({
          id: t.id,
          tourCode: t.tour_code,
          name: t.name,
          category: t.category || 'International',
          destination: t.destination || '',
          departureDate: t.departure_date || '',
          returnDate: t.return_date || '',
          durationDays: Number(t.duration_days || 1),
          quota: Number(t.quota || 0),
          minGo: Number(t.min_go || 0),
          tourLeader: t.tour_leader || '',
          status: t.status || 'Draft',
          closedBy: t.closed_by || '',
          closedAt: t.closed_at || null
        }));
        setLocal(STORAGE_KEYS.TOURS, mapped);
        return mapped;
      }
    } catch (err) {
      console.warn('Error fetching tours from Supabase:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOURS, null);
  if (!local) {
    setLocal(STORAGE_KEYS.TOURS, INITIAL_TOURS);
    return INITIAL_TOURS;
  }
  return local;
}

export async function saveTour(tour) {
  const id = tour.id || `tour-${Date.now()}`;
  const newTour = { ...tour, id };
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('tours').upsert({
        id: newTour.id,
        tour_code: newTour.tourCode,
        name: newTour.name,
        category: newTour.category || 'International',
        destination: newTour.destination || '',
        departure_date: newTour.departureDate || null,
        return_date: newTour.returnDate || null,
        duration_days: Number(newTour.durationDays || 1),
        quota: Number(newTour.quota || 0),
        min_go: Number(newTour.minGo || 0),
        tour_leader: newTour.tourLeader || '',
        status: newTour.status || 'Draft'
      });
    } catch (err) {
      console.warn('Supabase upsert tour error:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOURS, INITIAL_TOURS);
  const idx = local.findIndex(t => t.id === id || t.tourCode === newTour.tourCode);
  setLocal(STORAGE_KEYS.TOURS, idx >= 0 ? local.map((t, i) => (i === idx ? newTour : t)) : [newTour, ...local]);
  return newTour;
}

export async function deleteTour(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('tours').delete().eq('id', id);
    } catch (err) {
      console.warn('Supabase delete tour error:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOURS, INITIAL_TOURS);
  setLocal(STORAGE_KEYS.TOURS, local.filter(t => t.id !== id));
}

export async function fetchTourItineraries() {
  const supabase = getSupabase();
  const localCache = getLocal(STORAGE_KEYS.TOUR_ITINERARIES, []);
  if (supabase) {
    try {
      const { data, error } = await supabase.from('tour_itineraries').select('*');
      if (!error && Array.isArray(data)) {
        const mapped = data.map(r => ({ id: r.id, tourCode: r.tour_code, days: r.days || [] }));
        setLocal(STORAGE_KEYS.TOUR_ITINERARIES, mapped);
        return mapped;
      }
    } catch (err) {
      console.warn('Error fetching tour_itineraries:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOUR_ITINERARIES, null);
  if (!local) {
    setLocal(STORAGE_KEYS.TOUR_ITINERARIES, INITIAL_TOUR_ITINERARIES);
    return INITIAL_TOUR_ITINERARIES;
  }
  return local;
}

export async function saveTourItinerary(itinerary) {
  const id = itinerary.id || `itin-${itinerary.tourCode}`;
  const newItem = { ...itinerary, id };
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('tour_itineraries').upsert({
        id: newItem.id,
        tour_code: newItem.tourCode,
        days: newItem.days || []
      });
    } catch (err) {
      console.warn('Supabase upsert tour_itineraries error:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOUR_ITINERARIES, INITIAL_TOUR_ITINERARIES);
  const idx = local.findIndex(i => i.tourCode === newItem.tourCode);
  setLocal(STORAGE_KEYS.TOUR_ITINERARIES, idx >= 0 ? local.map((it, i) => (i === idx ? newItem : it)) : [newItem, ...local]);
  return newItem;
}

export async function fetchTourBudgets() {
  const supabase = getSupabase();
  const localCache = getLocal(STORAGE_KEYS.TOUR_BUDGETS, []);
  if (supabase) {
    try {
      const { data, error } = await supabase.from('tour_budgets').select('*');
      if (!error && Array.isArray(data)) {
        const mapped = data.map(r => ({
          id: r.id,
          tourCode: r.tour_code,
          status: r.status || 'Draft',
          paxCount: Number(r.pax_count || 1),
          targetMarginPercent: Number(r.target_margin_percent || 25),
          approvedBy: r.approved_by || '',
          approvedAt: r.approved_at || null,
          lines: r.lines || []
        }));
        setLocal(STORAGE_KEYS.TOUR_BUDGETS, mapped);
        return mapped;
      }
    } catch (err) {
      console.warn('Error fetching tour_budgets:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOUR_BUDGETS, null);
  if (!local) {
    setLocal(STORAGE_KEYS.TOUR_BUDGETS, INITIAL_TOUR_BUDGETS);
    return INITIAL_TOUR_BUDGETS;
  }
  return local;
}

export async function saveTourBudget(budget) {
  const id = budget.id || `bdg-${budget.tourCode}`;
  const newBudget = { ...budget, id };
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('tour_budgets').upsert({
        id: newBudget.id,
        tour_code: newBudget.tourCode,
        status: newBudget.status || 'Draft',
        pax_count: Number(newBudget.paxCount || 1),
        target_margin_percent: Number(newBudget.targetMarginPercent || 25),
        approved_by: newBudget.approvedBy || null,
        approved_at: newBudget.approvedAt || null,
        lines: newBudget.lines || []
      });
    } catch (err) {
      handleFinancialWriteError('tour_budgets (upsert)', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOUR_BUDGETS, INITIAL_TOUR_BUDGETS);
  const idx = local.findIndex(b => b.tourCode === newBudget.tourCode);
  setLocal(STORAGE_KEYS.TOUR_BUDGETS, idx >= 0 ? local.map((b, i) => (i === idx ? newBudget : b)) : [newBudget, ...local]);
  return newBudget;
}

export async function fetchTourBookings() {
  const supabase = getSupabase();
  const localCache = getLocal(STORAGE_KEYS.TOUR_BOOKINGS, []);
  if (supabase) {
    try {
      const { data, error } = await supabase.from('tour_bookings').select('*').order('booking_date', { ascending: false });
      if (!error && Array.isArray(data)) {
        const mapped = data.map(b => {
          const localMatch = Array.isArray(localCache) ? localCache.find(lb => lb.id === b.id) : null;
          const wf = (b.workflow_data && typeof b.workflow_data === 'object' && Object.keys(b.workflow_data).length > 0)
            ? b.workflow_data
            : (localMatch || {});
          return {
            ...wf,
            id: b.id,
            bookingNumber: b.booking_number,
            tourCode: b.tour_code,
            customerId: b.customer_id || wf.customerId || '',
            customerName: b.customer_name,
            seats: Number(b.seats || 1),
            pricePerPax: Number(b.price_per_pax || 0),
            totalAmount: Number(b.total_amount || 0),
            bookingDate: b.booking_date,
            status: b.status || 'Confirmed',
            salesOrderId: b.sales_order_id || wf.salesOrderId || null,
            salesInvoiceId: b.sales_invoice_id || wf.salesInvoiceId || null
          };
        });
        setLocal(STORAGE_KEYS.TOUR_BOOKINGS, mapped);
        return mapped;
      }
    } catch (err) {
      console.warn('Error fetching tour_bookings:', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOUR_BOOKINGS, null);
  if (!local) {
    setLocal(STORAGE_KEYS.TOUR_BOOKINGS, INITIAL_TOUR_BOOKINGS);
    return INITIAL_TOUR_BOOKINGS;
  }
  return local;
}

export async function saveTourBooking(booking) {
  const id = booking.id || `bk-${Date.now()}`;
  const newBooking = { ...booking, id };
  const supabase = getSupabase();
  if (supabase) {
    try {
      const basePayload = {
        id: newBooking.id,
        booking_number: newBooking.bookingNumber,
        tour_code: newBooking.tourCode,
        customer_name: newBooking.customerName,
        seats: Number(newBooking.seats || 1),
        price_per_pax: Number(newBooking.pricePerPax || 0),
        total_amount: Number(newBooking.totalAmount || 0),
        booking_date: newBooking.bookingDate,
        status: newBooking.status || 'Confirmed'
      };
      const extendedPayload = {
        ...basePayload,
        customer_id: newBooking.customerId || null,
        sales_order_id: newBooking.salesOrderId || newBooking.salesOrder?.id || null,
        sales_invoice_id: newBooking.salesInvoiceId || null,
        workflow_data: {
          pricing: newBooking.pricing || null,
          discountStatus: newBooking.discountStatus || 'No Discount',
          discountApproval: newBooking.discountApproval || null,
          discountHistory: newBooking.discountHistory || [],
          priceFinalized: Boolean(newBooking.priceFinalized),
          proforma: newBooking.proforma || null,
          proformaHistory: newBooking.proformaHistory || [],
          salesOrder: newBooking.salesOrder || null,
          salesInvoiceNumber: newBooking.salesInvoiceNumber || '',
          payments: newBooking.payments || [],
          advancePaidAmount: Number(newBooking.advancePaidAmount || 0),
          totalPaidAmount: Number(newBooking.totalPaidAmount || 0),
          paymentStatus: newBooking.paymentStatus || 'Unpaid',
          completionStatus: newBooking.completionStatus || 'Not Started',
          completionInfo: newBooking.completionInfo || null,
          recognizedRevenueAmount: Number(newBooking.recognizedRevenueAmount || 0),
          revenueJournals: newBooking.revenueJournals || [],
          cancellationInfo: newBooking.cancellationInfo || null
        }
      };
      const { error } = await supabase.from('tour_bookings').upsert(extendedPayload);
      if (error && (error.code === 'PGRST204' || error.message?.includes('column'))) {
        const { error: baseErr } = await supabase.from('tour_bookings').upsert(basePayload);
        if (baseErr) handleFinancialWriteError('tour_bookings (upsert base)', baseErr);
      } else if (error) {
        handleFinancialWriteError('tour_bookings (upsert)', error);
      }
    } catch (err) {
      handleFinancialWriteError('tour_bookings (upsert)', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOUR_BOOKINGS, INITIAL_TOUR_BOOKINGS);
  const idx = local.findIndex(b => b.id === id);
  setLocal(STORAGE_KEYS.TOUR_BOOKINGS, idx >= 0 ? local.map((b, i) => (i === idx ? newBooking : b)) : [newBooking, ...local]);
  return newBooking;
}

export async function deleteTourBooking(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase.from('tour_bookings').delete().eq('id', id);
      if (error) handleFinancialWriteError('tour_bookings (delete)', error);
    } catch (err) {
      handleFinancialWriteError('tour_bookings (delete)', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.TOUR_BOOKINGS, INITIAL_TOUR_BOOKINGS);
  setLocal(STORAGE_KEYS.TOUR_BOOKINGS, local.filter(b => b.id !== id));
}



// ==============================================================================
// 14. ALUR PEMBAYARAN DUA LANGKAH (PAYMENTS & PAYMENT ALLOCATIONS — POLA JURNAL.ID)
// ==============================================================================

export async function fetchPayments() {
  const supabase = getSupabase();
  const localCache = getLocal(STORAGE_KEYS.PAYMENTS, []);
  if (supabase) {
    try {
      const { data, error } = await supabase.from('payments').select('*').order('payment_date', { ascending: false });
      if (!error && data) {
        const mapped = data.map(p => ({
          id: p.id,
          paymentNumber: p.payment_number,
          paymentType: p.payment_type,
          paymentDate: p.payment_date,
          cashAccountCode: p.cash_account_code,
          cashAccountName: p.cash_account_name || '',
          paymentMethod: p.payment_method || 'bank',
          partnerId: p.partner_id || null,
          partnerName: p.partner_name || '',
          totalAmount: Number(p.total_amount || 0),
          notes: p.notes || '',
          status: p.status || 'Posted',
          journalEntryId: p.journal_entry_id || null,
          journalEntryNumber: p.journal_entry_number || '',
          reversalJournalId: p.reversal_journal_id || null,
          reversalJournalNumber: p.reversal_journal_number || '',
          createdBy: p.created_by || 'Sistem',
          createdAt: p.created_at,
          voidedAt: p.voided_at || null,
          voidedBy: p.voided_by || null,
          voidReason: p.void_reason || ''
        }));
        return mergeRemoteAndLocal(mapped, localCache, 'paymentNumber');
      }
    } catch (err) {
      console.warn('Error fetching payments:', err);
    }
  }
  return localCache;
}

export async function fetchPaymentAllocations() {
  const supabase = getSupabase();
  const localCache = getLocal(STORAGE_KEYS.PAYMENT_ALLOCATIONS, []);
  if (supabase) {
    try {
      const { data, error } = await supabase.from('payment_allocations').select('*');
      if (!error && data) {
        const mapped = data.map(a => ({
          id: a.id,
          paymentId: a.payment_id,
          invoiceType: a.invoice_type,
          invoiceId: a.invoice_id,
          invoiceNumber: a.invoice_number,
          amount: Number(a.amount || 0),
          createdAt: a.created_at
        }));
        return mergeRemoteAndLocal(mapped, localCache);
      }
    } catch (err) {
      console.warn('Error fetching payment_allocations:', err);
    }
  }
  return localCache;
}

/**
 * Buat Transaksi Pengiriman / Penerimaan Bayaran (Dua Langkah) secara atomik.
 * Membuat: Payment + Allocations + Jurnal Otomatis + Update Status Invoice + Audit Log.
 */
export async function createTwoStepPayment({
  paymentType = 'penerimaan', // 'pengiriman' (Pembelian) | 'penerimaan' (Penjualan)
  paymentNumber = '',
  paymentDate = new Date().toISOString().slice(0, 10),
  cashAccountCode,
  cashAccountName = '',
  paymentMethod = 'bank',
  partnerId = null,
  partnerName = '',
  notes = '',
  allocations = [], // [{ invoiceId, invoiceNumber, amount }]
  currentUser = null,
  coaList = [],
  coaMappings = [],
  taxSettings = null
}) {
  const invoiceType = paymentType === 'pengiriman' ? 'purchase' : 'sales';

  const [
    existingPayments,
    existingAllocations,
    accountingPeriods,
    sequences,
    allCoa,
    allMappings,
    resolvedTaxSettings,
    invoices
  ] = await Promise.all([
    fetchPayments(),
    fetchPaymentAllocations(),
    fetchAccountingPeriods(),
    fetchJournalSequences(),
    coaList.length > 0 ? Promise.resolve(coaList) : fetchCOA(),
    coaMappings.length > 0 ? Promise.resolve(coaMappings) : fetchCoaMappings(),
    taxSettings ? Promise.resolve(taxSettings) : fetchTaxSettings(coaList),
    invoiceType === 'purchase' ? fetchPurchaseRequests() : fetchSalesInvoices()
  ]);

  const finalPaymentNo = String(paymentNumber || '').trim() || generatePaymentNumber({
    paymentType,
    paymentDate,
    existingPayments,
    sequences
  });

  const validation = validatePaymentCreation({
    paymentType,
    paymentNumber: finalPaymentNo,
    paymentDate,
    cashAccountCode,
    allocations,
    invoices,
    existingPayments,
    existingAllocations,
    accountingPeriods,
    coaList: allCoa
  });

  if (!validation.isValid) {
    throw new Error(validation.errors[0]);
  }

  const totalAmount = validation.totalAllocated;
  const resolvedCashName = cashAccountName || allCoa.find(c => c.code === cashAccountCode)?.name || 'Kas / Bank';
  const paymentId = `pay-${Date.now()}`;
  const actor = currentUser?.fullName || 'Staff Keuangan';

  const journalLines = buildTwoStepPaymentJournalLines({
    paymentType,
    paymentNumber: finalPaymentNo,
    cashAccountCode,
    cashAccountName: resolvedCashName,
    allocations,
    invoices,
    coaList: allCoa,
    coaMappings: allMappings,
    taxSettings: resolvedTaxSettings
  });

  const journalType = paymentType === 'pengiriman' ? 'Jurnal Pengeluaran Kas' : 'Jurnal Penerimaan Kas';
  const sourceModule = paymentType === 'pengiriman' ? 'Pengiriman Bayaran' : 'Penerimaan Bayaran';

  // Snapshot sebelum transaksi untuk rollback lokal bila gagal di tengah
  const prevPayments = getLocal(STORAGE_KEYS.PAYMENTS, []);
  const prevAllocs = getLocal(STORAGE_KEYS.PAYMENT_ALLOCATIONS, []);
  const prevJournals = getLocal(STORAGE_KEYS.JOURNAL_ENTRIES, []);
  const prevSales = getLocal(STORAGE_KEYS.SALES_INVOICES, []);
  const prevPurchases = getLocal(STORAGE_KEYS.PURCHASES, []);

  try {
    // 1. Posting Jurnal Pembayaran
    const journal = await saveJournalEntry({
      entryDate: paymentDate,
      journalType,
      sourceModule,
      referenceId: paymentId,
      referenceNo: finalPaymentNo,
      description: `${sourceModule} ${finalPaymentNo}${partnerName ? ` - ${partnerName}` : ''}`,
      vendorOrCustomer: partnerName || '',
      department: 'Finance & Accounting',
      status: 'Posted',
      lines: journalLines
    }, { currentUser, validate: true });

    const newPayment = {
      id: paymentId,
      paymentNumber: finalPaymentNo,
      paymentType,
      paymentDate,
      cashAccountCode,
      cashAccountName: resolvedCashName,
      paymentMethod,
      partnerId,
      partnerName,
      totalAmount,
      notes,
      status: 'Posted',
      journalEntryId: journal.id,
      journalEntryNumber: journal.entryNumber,
      createdBy: actor,
      createdAt: new Date().toISOString()
    };

    const newAllocs = allocations.map((a, idx) => ({
      id: `${paymentId}-A${idx + 1}`,
      paymentId,
      invoiceType,
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoiceNumber || '',
      amount: Number(a.amount),
      createdAt: new Date().toISOString()
    }));

    const supabase = getSupabase();
    if (supabase) {
      try {
        await supabase.from('payments').insert({
          id: newPayment.id,
          payment_number: newPayment.paymentNumber,
          payment_type: newPayment.paymentType,
          payment_date: newPayment.paymentDate,
          cash_account_code: newPayment.cashAccountCode,
          cash_account_name: newPayment.cashAccountName,
          payment_method: newPayment.paymentMethod,
          partner_id: newPayment.partnerId,
          partner_name: newPayment.partnerName,
          total_amount: newPayment.totalAmount,
          notes: newPayment.notes,
          status: 'Posted',
          journal_entry_id: newPayment.journalEntryId,
          journal_entry_number: newPayment.journalEntryNumber,
          created_by: newPayment.createdBy
        });
        await supabase.from('payment_allocations').insert(
          newAllocs.map(a => ({
            id: a.id,
            payment_id: a.paymentId,
            invoice_type: a.invoiceType,
            invoice_id: a.invoiceId,
            invoice_number: a.invoiceNumber,
            amount: a.amount
          }))
        );
      } catch (err) {
        handleFinancialWriteError('payments / payment_allocations (insert)', err);
      }
    }

    const updatedPayments = [newPayment, ...existingPayments];
    const updatedAllocs = [...existingAllocations, ...newAllocs];
    setLocal(STORAGE_KEYS.PAYMENTS, updatedPayments);
    setLocal(STORAGE_KEYS.PAYMENT_ALLOCATIONS, updatedAllocs);

    // 2. Hitung ulang & update status masing-masing invoice dari total alokasi aktif
    for (const alloc of newAllocs) {
      const inv = invoices.find(i => i.id === alloc.invoiceId);
      if (!inv) continue;
      const calc = calculateInvoiceStatusFromAllocations({
        invoice: inv,
        invoiceType,
        payments: updatedPayments,
        allocations: updatedAllocs
      });
      const historyItem = {
        id: newPayment.id,
        paymentNumber: finalPaymentNo,
        referenceNo: finalPaymentNo,
        paymentDate,
        paymentMethod: paymentMethod === 'kas' ? 'Kas' : 'Bank',
        cashAccountCode,
        cashAccountName: resolvedCashName,
        accountCode: cashAccountCode,
        accountName: resolvedCashName,
        amount: Number(alloc.amount),
        allocatedAmount: Number(alloc.amount),
        remainingPayable: calc.remainingAmount,
        status: 'Posted',
        journalEntryNumber: journal.entryNumber,
        notes
      };
      const prevHist = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
      const nextHistory = [
        historyItem,
        ...prevHist.filter(h => (h.paymentNumber || h.referenceNo) !== finalPaymentNo)
      ];

      if (invoiceType === 'sales') {
        await saveSalesInvoice({
          ...inv,
          paidAmount: calc.paidAmount,
          remainingAmount: calc.remainingAmount,
          status: calc.status,
          paymentHistory: nextHistory
        }, { postNow: false, currentUser });
      } else {
        await savePurchaseRequest({
          ...inv,
          paidAmount: calc.paidAmount,
          remainingPayable: calc.remainingAmount,
          status: calc.status,
          paymentHistory: nextHistory
        });
      }
    }

    await recordAuditLog({
      userName: actor,
      action: 'CREATE_PAYMENT',
      entityType: 'payments',
      entityId: newPayment.id,
      referenceNo: newPayment.paymentNumber,
      beforeData: null,
      afterData: {
        paymentNumber: newPayment.paymentNumber,
        paymentType,
        totalAmount,
        journalEntryNumber: journal.entryNumber,
        allocations: newAllocs.map(a => ({ invoiceNumber: a.invoiceNumber, amount: a.amount }))
      },
      reason: notes || `${sourceModule} ${finalPaymentNo}`
    });

    return { payment: newPayment, allocations: newAllocs, journal };
  } catch (err) {
    // Rollback local state bila terjadi kegagalan di tengah proses
    setLocal(STORAGE_KEYS.PAYMENTS, prevPayments);
    setLocal(STORAGE_KEYS.PAYMENT_ALLOCATIONS, prevAllocs);
    setLocal(STORAGE_KEYS.JOURNAL_ENTRIES, prevJournals);
    setLocal(STORAGE_KEYS.SALES_INVOICES, prevSales);
    setLocal(STORAGE_KEYS.PURCHASES, prevPurchases);
    throw err;
  }
}

/**
 * Batalkan (Soft-Void) Pembayaran + Jurnal Pembalik + Update Status Invoice Terdampak.
 */
export async function voidTwoStepPayment(payment, reason = '', currentUser = null) {
  if (!payment) throw new Error('Data pembayaran tidak ditemukan.');
  if (payment.status === 'Void') {
    throw new Error(`Pembayaran ${payment.paymentNumber} sudah dibatalkan (Void).`);
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    throw new Error('Alasan pembatalan pembayaran wajib diisi.');
  }

  const [
    existingPayments,
    existingAllocations,
    accountingPeriods,
    allJournals,
    salesInvoices,
    purchaseRequests
  ] = await Promise.all([
    fetchPayments(),
    fetchPaymentAllocations(),
    fetchAccountingPeriods(),
    fetchJournalEntries(),
    fetchSalesInvoices(),
    fetchPurchaseRequests()
  ]);

  // Cek periode akuntansi
  const periodCheck = validatePeriodNotLocked(payment.paymentDate, accountingPeriods);
  if (!periodCheck.ok) {
    throw new Error(periodCheck.message);
  }

  const actor = currentUser?.fullName || 'Staff Keuangan';
  const prevPayments = getLocal(STORAGE_KEYS.PAYMENTS, []);
  const prevJournals = getLocal(STORAGE_KEYS.JOURNAL_ENTRIES, []);
  const prevSales = getLocal(STORAGE_KEYS.SALES_INVOICES, []);
  const prevPurchases = getLocal(STORAGE_KEYS.PURCHASES, []);

  try {
    // 1. Jurnal Pembalik (Reversal) untuk jurnal pembayaran
    let reversalEntry = null;
    const origJournal = allJournals.find(j =>
      j.id === payment.journalEntryId ||
      (payment.journalEntryNumber && j.entryNumber === payment.journalEntryNumber) ||
      (j.referenceId === payment.id && j.status === 'Posted')
    );
    if (origJournal && origJournal.status === 'Posted') {
      reversalEntry = await reverseJournalEntry(
        origJournal,
        `Pembatalan Pembayaran ${payment.paymentNumber}: ${cleanReason}`,
        currentUser,
        { skipSourceSync: true }
      );
    }

    // 2. Soft-void payment header
    const voidedAt = new Date().toISOString();
    const voidedPayment = {
      ...payment,
      status: 'Void',
      voidedAt,
      voidedBy: actor,
      voidReason: cleanReason,
      reversalJournalId: reversalEntry?.id || null,
      reversalJournalNumber: reversalEntry?.entryNumber || ''
    };

    const supabase = getSupabase();
    if (supabase) {
      try {
        await supabase.from('payments').update({
          status: 'Void',
          voided_at: voidedAt,
          voided_by: actor,
          void_reason: cleanReason,
          reversal_journal_id: voidedPayment.reversalJournalId,
          reversal_journal_number: voidedPayment.reversalJournalNumber
        }).eq('id', payment.id);
      } catch (err) {
        handleFinancialWriteError('payments (void)', err);
      }
    }

    const updatedPayments = existingPayments.map(p => (p.id === payment.id ? voidedPayment : p));
    setLocal(STORAGE_KEYS.PAYMENTS, updatedPayments);

    // 3. Recalculate semua invoice yang dialokasikan oleh pembayaran ini
    const affectedAllocs = existingAllocations.filter(a => a.paymentId === payment.id);
    const updatedInvoices = [];

    for (const alloc of affectedAllocs) {
      const list = alloc.invoiceType === 'sales' ? salesInvoices : purchaseRequests;
      const inv = list.find(i => i.id === alloc.invoiceId);
      if (!inv) continue;

      const calc = calculateInvoiceStatusFromAllocations({
        invoice: inv,
        invoiceType: alloc.invoiceType,
        payments: updatedPayments,
        allocations: existingAllocations
      });

      const cleanedHistory = Array.isArray(inv.paymentHistory)
        ? inv.paymentHistory.map(h =>
            h.id === payment.id || (h.paymentNumber || h.referenceNo) === payment.paymentNumber
              ? { ...h, status: 'Void', allocatedAmount: 0, amount: 0, voidReason: cleanReason }
              : h
          )
        : [];

      if (alloc.invoiceType === 'sales') {
        const saved = await saveSalesInvoice({
          ...inv,
          paidAmount: calc.paidAmount,
          remainingAmount: calc.remainingAmount,
          status: calc.status,
          paymentHistory: cleanedHistory
        }, { postNow: false, currentUser });
        updatedInvoices.push(saved);
      } else {
        const saved = await savePurchaseRequest({
          ...inv,
          paidAmount: calc.paidAmount,
          remainingPayable: calc.remainingAmount,
          status: calc.status,
          paymentHistory: cleanedHistory
        });
        updatedInvoices.push(saved);
      }
    }

    await recordAuditLog({
      userName: actor,
      action: 'VOID_PAYMENT',
      entityType: 'payments',
      entityId: payment.id,
      referenceNo: payment.paymentNumber,
      beforeData: { status: payment.status, totalAmount: payment.totalAmount },
      afterData: {
        status: 'Void',
        reversalJournalNumber: reversalEntry?.entryNumber || null,
        affectedInvoices: affectedAllocs.map(a => a.invoiceNumber)
      },
      reason: cleanReason
    });

    return { payment: voidedPayment, reversalEntry, updatedInvoices };
  } catch (err) {
    setLocal(STORAGE_KEYS.PAYMENTS, prevPayments);
    setLocal(STORAGE_KEYS.JOURNAL_ENTRIES, prevJournals);
    setLocal(STORAGE_KEYS.SALES_INVOICES, prevSales);
    setLocal(STORAGE_KEYS.PURCHASES, prevPurchases);
    throw err;
  }
}

/**
 * Kosongkan data Penjualan, Jurnal & Nominal Saldo COA, serta Master Tour
 * di Supabase maupun localStorage untuk keperluan pengujian ulang.
 */
export async function resetTestingData() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('payment_allocations').delete().neq('id', '__none__');
      await supabase.from('payments').delete().neq('id', '__none__');
      await supabase.from('payment_transactions').delete().neq('id', '__none__');
      await supabase.from('sales_invoices').delete().neq('id', '__none__');
      await supabase.from('purchase_requests').delete().neq('id', '__none__');
      await supabase.from('tour_bookings').delete().neq('id', '__none__');
      await supabase.from('tour_budgets').delete().neq('id', '__none__');
      await supabase.from('tour_itineraries').delete().neq('id', '__none__');
      await supabase.from('tours').delete().neq('id', '__none__');
      await supabase.from('journal_lines').delete().neq('id', '__none__');
      await supabase.from('journal_entries').delete().neq('id', '__none__');
      await supabase.from('coa').update({ balance: 0 }).neq('code', '__none__');
    } catch (err) {
      console.warn('Reset testing data Supabase warning:', err);
    }
  }

  const keysToClear = [
    STORAGE_KEYS.SALES_INVOICES,
    STORAGE_KEYS.PURCHASES,
    STORAGE_KEYS.JOURNAL_ENTRIES,
    STORAGE_KEYS.TOURS,
    STORAGE_KEYS.TOUR_ITINERARIES,
    STORAGE_KEYS.TOUR_BUDGETS,
    STORAGE_KEYS.TOUR_BOOKINGS,
    STORAGE_KEYS.PAYMENTS,
    STORAGE_KEYS.PAYMENT_ALLOCATIONS,
    STORAGE_KEYS.PAYMENT_TRANSACTIONS
  ];
  keysToClear.forEach((k) => setLocal(k, []));
  setLocal(STORAGE_KEYS.PURCHASES_PAYMENTS, {});

  const existingCoa = getLocal(STORAGE_KEYS.COA, null);
  if (Array.isArray(existingCoa)) {
    setLocal(STORAGE_KEYS.COA, existingCoa.map((c) => ({ ...c, balance: 0 })));
  }

  return true;
}

// ============================================================================
// 15. MODUL KARYAWAN, PINJAMAN, BPJS, PPh 21 & PENGGAJIAN (PAYROLL)
// ============================================================================

function normalizePayrollSettings(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_PAYROLL_SETTINGS;
  return {
    ...DEFAULT_PAYROLL_SETTINGS,
    ...raw,
    coa: { ...DEFAULT_PAYROLL_SETTINGS.coa, ...(raw.coa || {}) }
  };
}

export async function fetchPayrollSettings() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('payroll_settings')
        .select('settings')
        .eq('id', 'default')
        .maybeSingle();
      if (!error && data?.settings && typeof data.settings === 'object' && Object.keys(data.settings).length > 0) {
        const normalized = normalizePayrollSettings(data.settings);
        setLocal(STORAGE_KEYS.PAYROLL_SETTINGS, normalized);
        return normalized;
      }
      if (error && !String(error.message || '').toLowerCase().includes('does not exist') && error.code !== 'PGRST205') {
        console.warn('Supabase fetch payroll_settings error:', error.message);
      }
    } catch (err) {
      console.warn('Error fetching payroll_settings from Supabase:', err);
    }
  }

  const saved = getLocal(STORAGE_KEYS.PAYROLL_SETTINGS, null);
  if (saved && typeof saved === 'object') {
    return normalizePayrollSettings(saved);
  }
  return DEFAULT_PAYROLL_SETTINGS;
}

export async function savePayrollSettings(settings, currentUser = null) {
  const normalized = normalizePayrollSettings(settings);
  setLocal(STORAGE_KEYS.PAYROLL_SETTINGS, normalized);

  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase
        .from('payroll_settings')
        .upsert(
          {
            id: 'default',
            settings: normalized,
            updated_by: currentUser?.fullName || null,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'id' }
        );
      if (error) {
        console.warn('Supabase save payroll_settings error:', error.message);
      }
    } catch (err) {
      console.warn('Error saving payroll_settings to Supabase:', err);
    }
  }

  return normalized;
}

export async function fetchEmployees() {
  const supabase = getSupabase();
  const localCache = getLocal(STORAGE_KEYS.EMPLOYEES, []);
  if (supabase) {
    try {
      const { data, error } = await supabase.from('employees').select('*').order('employee_code', { ascending: true });
      if (!error && Array.isArray(data)) {
        const mapped = data.map(e => {
          const localMatch = Array.isArray(localCache) ? localCache.find(le => le.id === e.id) : null;
          return {
            id: e.id,
            employeeCode: e.employee_code,
            fullName: e.full_name,
            nik: e.nik || '',
            npwp: e.npwp || '',
            ptkpStatus: e.ptkp_status || 'TK/0',
            department: e.department || 'Operations',
            position: e.position || '',
            joinDate: e.join_date || '',
            endDate: e.end_date || localMatch?.endDate || '',
            employmentStatus: e.employment_status || 'Tetap',
            bankName: e.bank_name || '',
            bankAccount: e.bank_account || '',
            bankAccountHolder: e.bank_account_holder || '',
            baseSalary: Number(e.base_salary || 0),
            fixedAllowances: Array.isArray(e.fixed_allowances) ? e.fixed_allowances : [],
            taxMethod: e.tax_method || 'Gross',
            bpjsBorneByCompany: Boolean(e.bpjs_borne_by_company),
            ikutBpjsKes: e.ikut_bpjs_kes !== false,
            ikutBpjsTk: e.ikut_bpjs_tk !== false,
            ikutJp: e.ikut_jp !== false,
            isActive: e.is_active !== false
          };
        });
        setLocal(STORAGE_KEYS.EMPLOYEES, mapped);
        return mapped;
      }
    } catch (err) {
      console.warn('Error fetching employees from Supabase:', err);
    }
  }
  return localCache;
}

export async function saveEmployee(emp) {
  const id = emp.id || `emp-${Date.now()}`;
  const cleanEmp = {
    ...emp,
    id,
    joinDate: emp.joinDate || '',
    endDate: emp.endDate || '',
    employmentStatus: emp.employmentStatus || 'Tetap',
    baseSalary: Number(emp.baseSalary || 0),
    fixedAllowances: Array.isArray(emp.fixedAllowances) ? emp.fixedAllowances : [],
    ptkpStatus: emp.ptkpStatus || 'TK/0',
    taxMethod: emp.taxMethod || 'Gross',
    bpjsBorneByCompany: Boolean(emp.bpjsBorneByCompany),
    ikutBpjsKes: emp.ikutBpjsKes !== false,
    ikutBpjsTk: emp.ikutBpjsTk !== false,
    ikutJp: emp.ikutJp !== false,
    isActive: emp.isActive !== false
  };

  const supabase = getSupabase();
  if (supabase) {
    try {
      const basePayload = {
        id: cleanEmp.id,
        employee_code: cleanEmp.employeeCode,
        full_name: cleanEmp.fullName,
        nik: cleanEmp.nik || null,
        npwp: cleanEmp.npwp || null,
        ptkp_status: cleanEmp.ptkpStatus,
        department: cleanEmp.department || 'Operations',
        position: cleanEmp.position || null,
        join_date: cleanEmp.joinDate || null,
        employment_status: cleanEmp.employmentStatus || 'Tetap',
        bank_name: cleanEmp.bankName || null,
        bank_account: cleanEmp.bankAccount || null,
        bank_account_holder: cleanEmp.bankAccountHolder || null,
        base_salary: cleanEmp.baseSalary,
        fixed_allowances: cleanEmp.fixedAllowances,
        tax_method: cleanEmp.taxMethod,
        bpjs_borne_by_company: cleanEmp.bpjsBorneByCompany,
        ikut_bpjs_kes: cleanEmp.ikutBpjsKes,
        ikut_bpjs_tk: cleanEmp.ikutBpjsTk,
        ikut_jp: cleanEmp.ikutJp,
        is_active: cleanEmp.isActive,
        updated_at: new Date().toISOString()
      };
      const { error } = await supabase.from('employees').upsert({
        ...basePayload,
        end_date: cleanEmp.endDate || null
      });
      if (error && (error.code === 'PGRST204' || String(error.message || '').includes('end_date'))) {
        await supabase.from('employees').upsert(basePayload);
      }
    } catch (err) {
      handleFinancialWriteError('employees (upsert)', err);
    }
  }

  const local = getLocal(STORAGE_KEYS.EMPLOYEES, []);
  const idx = local.findIndex(e => e.id === cleanEmp.id);
  setLocal(STORAGE_KEYS.EMPLOYEES, idx >= 0 ? local.map((e, i) => (i === idx ? cleanEmp : e)) : [...local, cleanEmp]);
  return cleanEmp;
}

export async function deleteEmployee(id) {
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('employees').delete().eq('id', id);
    } catch (err) {
      handleFinancialWriteError('employees (delete)', err);
    }
  }
  const local = getLocal(STORAGE_KEYS.EMPLOYEES, []);
  setLocal(STORAGE_KEYS.EMPLOYEES, local.filter(e => e.id !== id));
}

export async function fetchEmployeeLoans() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('employee_loans').select('*').order('loan_date', { ascending: false });
      if (!error && Array.isArray(data)) {
        const mapped = data.map(l => ({
          id: l.id,
          loanNumber: l.loan_number,
          employeeId: l.employee_id,
          employeeName: l.employee_name,
          loanDate: l.loan_date,
          principalAmount: Number(l.principal_amount || 0),
          tenorMonths: Number(l.tenor_months || 1),
          monthlyInstallment: Number(l.monthly_installment || 0),
          paidAmount: Number(l.paid_amount || 0),
          remainingAmount: Number(l.remaining_amount || 0),
          cashAccountCode: l.cash_account_code || '',
          receivableAccountCode: l.receivable_account_code || '1-1004',
          notes: l.notes || '',
          status: l.status || 'Active',
          journalEntryId: l.journal_entry_id || null,
          journalEntryNumber: l.journal_entry_number || '',
          createdBy: l.created_by || ''
        }));
        setLocal(STORAGE_KEYS.EMPLOYEE_LOANS, mapped);
        return mapped;
      }
    } catch (err) {
      console.warn('Error fetching employee_loans from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.EMPLOYEE_LOANS, []);
}

export async function createAndDisburseEmployeeLoan({
  employee,
  loanNumber,
  loanDate,
  principalAmount,
  tenorMonths = 1,
  cashAccountCode,
  cashAccountName = '',
  notes = '',
  currentUser = null,
  coaList = [],
  settings = null
}) {
  const principal = Number(principalAmount) || 0;
  const tenor = Math.max(1, Number(tenorMonths) || 1);
  if (!employee?.id) throw new Error('Pilih karyawan terlebih dahulu.');
  if (principal <= 0) throw new Error('Nominal pinjaman harus lebih dari Rp 0.');
  if (!cashAccountCode) throw new Error('Pilih akun Kas / Bank pencairan.');

  const [periods, existingLoans, payrollCfg] = await Promise.all([
    fetchAccountingPeriods(),
    fetchEmployeeLoans(),
    settings ? Promise.resolve(settings) : fetchPayrollSettings()
  ]);

  const periodCheck = validatePeriodNotLocked(loanDate, periods);
  if (!periodCheck.ok) throw new Error(periodCheck.message);

  const cleanNo = String(loanNumber || '').trim() || `LOAN-${loanDate.slice(0, 7).replace('-', '')}-${String(existingLoans.length + 1).padStart(3, '0')}`;
  if (existingLoans.some(l => String(l.loanNumber || '').toLowerCase() === cleanNo.toLowerCase())) {
    throw new Error(`Nomor pinjaman "${cleanNo}" sudah digunakan.`);
  }

  const receivableCode = payrollCfg?.coa?.employeeLoanReceivableCode || '1-1004';
  const receivableName = coaList.find(c => c.code === receivableCode)?.name || 'Piutang Karyawan';
  const cashName = cashAccountName || coaList.find(c => c.code === cashAccountCode)?.name || 'Kas / Bank';
  const monthlyInstallment = Math.ceil(principal / tenor);
  const loanId = `loan-${Date.now()}`;

  const journal = await saveJournalEntry({
    entryDate: loanDate,
    journalType: 'Jurnal Pengeluaran Kas',
    sourceModule: 'Pinjaman Karyawan',
    referenceId: loanId,
    referenceNo: cleanNo,
    description: `Pencairan Pinjaman Karyawan ${cleanNo} - ${employee.fullName}`,
    vendorOrCustomer: employee.fullName,
    department: employee.department || 'HR & Payroll',
    status: 'Posted',
    lines: [
      {
        accountCode: receivableCode,
        accountName: receivableName,
        description: `Piutang Pinjaman ${employee.fullName} (${cleanNo})`,
        debit: principal,
        credit: 0
      },
      {
        accountCode: cashAccountCode,
        accountName: cashName,
        description: `Pencairan Kasbon/Pinjaman ${cleanNo}`,
        debit: 0,
        credit: principal
      }
    ]
  }, { currentUser, validate: true, coaList });

  const newLoan = {
    id: loanId,
    loanNumber: cleanNo,
    employeeId: employee.id,
    employeeName: employee.fullName,
    loanDate,
    principalAmount: principal,
    tenorMonths: tenor,
    monthlyInstallment,
    paidAmount: 0,
    remainingAmount: principal,
    cashAccountCode,
    receivableAccountCode: receivableCode,
    notes,
    status: 'Active',
    journalEntryId: journal.id,
    journalEntryNumber: journal.entryNumber,
    createdBy: currentUser?.fullName || 'Admin'
  };

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('employee_loans').upsert({
        id: newLoan.id,
        loan_number: newLoan.loanNumber,
        employee_id: newLoan.employeeId,
        employee_name: newLoan.employeeName,
        loan_date: newLoan.loanDate,
        principal_amount: newLoan.principalAmount,
        tenor_months: newLoan.tenorMonths,
        monthly_installment: newLoan.monthlyInstallment,
        paid_amount: 0,
        remaining_amount: principal,
        cash_account_code: cashAccountCode,
        receivable_account_code: receivableCode,
        notes: newLoan.notes,
        status: 'Active',
        journal_entry_id: journal.id,
        journal_entry_number: journal.entryNumber,
        created_by: newLoan.createdBy
      });
    } catch (err) {
      console.warn('Supabase upsert employee_loans error:', err);
    }
  }

  setLocal(STORAGE_KEYS.EMPLOYEE_LOANS, [newLoan, ...existingLoans]);

  await recordAuditLog({
    userName: newLoan.createdBy,
    action: 'DISBURSE_EMPLOYEE_LOAN',
    entityType: 'employee_loans',
    entityId: newLoan.id,
    referenceNo: newLoan.loanNumber,
    afterData: { employeeName: employee.fullName, principalAmount: principal, tenorMonths: tenor, journalEntryNumber: journal.entryNumber },
    reason: notes || 'Pencairan pinjaman karyawan'
  });

  return { loan: newLoan, journal };
}

export async function fetchPayrollRuns() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const [{ data: runs, error: rErr }, { data: items, error: iErr }] = await Promise.all([
        supabase.from('payroll_runs').select('*').order('period_year', { ascending: false }).order('period_month', { ascending: false }),
        supabase.from('payroll_items').select('*')
      ]);
      if (!rErr && Array.isArray(runs)) {
        const itemsByRun = {};
        if (!iErr && Array.isArray(items)) {
          items.forEach(it => {
            if (!itemsByRun[it.payroll_run_id]) itemsByRun[it.payroll_run_id] = [];
            itemsByRun[it.payroll_run_id].push({
              id: it.id,
              payrollRunId: it.payroll_run_id,
              employeeId: it.employee_id,
              employeeCode: it.employee_code,
              employeeName: it.employee_name,
              department: it.department,
              position: it.position,
              ptkpStatus: it.ptkp_status,
              taxMethod: it.tax_method,
              baseSalary: Number(it.base_salary || 0),
              allowances: Number(it.allowances || 0),
              overtimeBonus: Number(it.overtime_bonus || 0),
              otherAdditions: Number(it.other_additions || 0),
              taxAllowance: Number(it.tax_allowance || 0),
              bpjsKesCompany: Number(it.bpjs_kes_company || 0),
              bpjsKesEmp: Number(it.bpjs_kes_emp || 0),
              bpjsJhtCompany: Number(it.bpjs_jht_company || 0),
              bpjsJhtEmp: Number(it.bpjs_jht_emp || 0),
              bpjsJpCompany: Number(it.bpjs_jp_company || 0),
              bpjsJpEmp: Number(it.bpjs_jp_emp || 0),
              bpjsJkk: Number(it.bpjs_jkk || 0),
              bpjsJkm: Number(it.bpjs_jkm || 0),
              grossIncome: Number(it.gross_income || 0),
              pph21Amount: Number(it.pph21_amount || 0),
              pph21Category: it.pph21_category || '',
              loanDeduction: Number(it.loan_deduction || 0),
              otherDeductions: Number(it.other_deductions || 0),
              netPay: Number(it.net_pay || 0),
              notes: it.notes || ''
            });
          });
        }
        const localRunsCache = getLocal(STORAGE_KEYS.PAYROLL_RUNS, []);
        const mapped = runs.map(r => {
          const localMatch = Array.isArray(localRunsCache) ? localRunsCache.find(lr => lr.id === r.id) : null;
          const jIds = Array.isArray(r.journal_entry_ids)
            ? r.journal_entry_ids
            : (Array.isArray(localMatch?.journalEntryIds) ? localMatch.journalEntryIds : (r.journal_entry_id ? [r.journal_entry_id] : []));
          const jNums = Array.isArray(r.journal_entry_numbers)
            ? r.journal_entry_numbers
            : (Array.isArray(localMatch?.journalEntryNumbers)
              ? localMatch.journalEntryNumbers
              : (r.journal_entry_number ? String(r.journal_entry_number).split(',').map(s => s.trim()).filter(Boolean) : []));
          return {
            id: r.id,
            payrollNumber: r.payroll_number,
            periodMonth: Number(r.period_month),
            periodYear: Number(r.period_year),
            payrollDate: r.payroll_date,
            status: r.status || 'Draft',
            totalGross: Number(r.total_gross || 0),
            totalBpjsCompany: Number(r.total_bpjs_company || 0),
            totalBpjsEmployee: Number(r.total_bpjs_employee || 0),
            totalPph21: Number(r.total_pph21 || 0),
            totalLoanDeduction: Number(r.total_loan_deduction || 0),
            totalOtherAdditions: Number(r.total_other_additions || 0),
            totalOtherDeductions: Number(r.total_other_deductions || 0),
            totalNetPay: Number(r.total_net_pay || 0),
            journalEntryId: r.journal_entry_id || null,
            journalEntryNumber: r.journal_entry_number || '',
            journalEntryIds: jIds,
            journalEntryNumbers: jNums,
            purchaseRequestId: r.purchase_request_id || null,
            purchaseRequestNumber: r.purchase_request_number || '',
            notes: r.notes || '',
            createdBy: r.created_by || '',
            postedBy: r.posted_by || '',
            postedAt: r.posted_at || null,
            items: itemsByRun[r.id] || []
          };
        });
        setLocal(STORAGE_KEYS.PAYROLL_RUNS, mapped);
        return mapped;
      }
    } catch (err) {
      console.warn('Error fetching payroll_runs from Supabase:', err);
    }
  }
  return getLocal(STORAGE_KEYS.PAYROLL_RUNS, []);
}

export async function postPayrollRun({
  payrollNumber,
  periodMonth,
  periodYear,
  payrollDate,
  items = [],
  notes = '',
  currentUser = null,
  coaList = [],
  settings = null
}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Minimal 1 karyawan harus dihitung dalam proses penggajian.');
  }

  const [periods, existingRuns, existingLoans, payrollCfg] = await Promise.all([
    fetchAccountingPeriods(),
    fetchPayrollRuns(),
    fetchEmployeeLoans(),
    settings ? Promise.resolve(settings) : fetchPayrollSettings()
  ]);

  const periodCheck = validatePeriodNotLocked(payrollDate, periods);
  if (!periodCheck.ok) throw new Error(periodCheck.message);

  const dupPeriod = existingRuns.find(
    r => r.status === 'Posted' && Number(r.periodMonth) === Number(periodMonth) && Number(r.periodYear) === Number(periodYear)
  );
  if (dupPeriod) {
    throw new Error(`Penggajian periode ${String(periodMonth).padStart(2, '0')}/${periodYear} sudah diposting (${dupPeriod.payrollNumber}).`);
  }

  const cleanNo = String(payrollNumber || '').trim() || `PAYROLL-${periodYear}${String(periodMonth).padStart(2, '0')}-${String(existingRuns.length + 1).padStart(3, '0')}`;
  if (existingRuns.some(r => String(r.payrollNumber || '').toLowerCase() === cleanNo.toLowerCase())) {
    throw new Error(`Nomor payroll "${cleanNo}" sudah digunakan.`);
  }

  const periodLabel = `${String(periodMonth).padStart(2, '0')}/${periodYear}`;
  const runId = `prl-${Date.now()}`;
  const actor = currentUser?.fullName || 'Admin Finance';

  // 1. Posting 3 Jurnal Akrual Penggajian Terpisah (hanya yang memiliki nominal > 0):
  //    Jurnal 1: Pengakuan Hutang Gaji, Beban Gaji & Piutang Karyawan
  //    Jurnal 2: Pengakuan Hutang BPJS & Beban BPJS (jika ada angka BPJS)
  //    Jurnal 3: Pengakuan Hutang PPh 21 & Biaya/Potongan PPh 21 (jika ada angka PPh 21)
  const journalPackages = buildSeparatedPayrollJournals({
    payrollNumber: cleanNo,
    periodLabel,
    items,
    coaList,
    settings: payrollCfg
  });

  if (journalPackages.length === 0) {
    throw new Error('Tidak ada komponen nominal gaji, BPJS, atau PPh 21 yang lebih dari Rp 0 untuk dijurnal.');
  }

  const postedJournals = [];
  for (const pkg of journalPackages) {
    const j = await saveJournalEntry({
      entryDate: payrollDate,
      journalType: 'Jurnal Penggajian',
      sourceModule: 'Payroll & HR',
      referenceId: `${runId}-${pkg.key}`,
      referenceNo: pkg.referenceNo,
      description: pkg.title,
      vendorOrCustomer: 'Karyawan Perusahaan',
      department: 'HR & Finance',
      status: 'Posted',
      lines: pkg.lines
    }, { currentUser, validate: true, coaList });
    postedJournals.push({ ...j, payrollJournalKey: pkg.key });
  }

  const journal = postedJournals[0];
  const journalEntryIds = postedJournals.map(j => j.id);
  const journalEntryNumbers = postedJournals.map(j => j.entryNumber);
  const combinedJournalNumbers = journalEntryNumbers.join(', ');

  const totalGross = items.reduce((s, i) => s + (Number(i.grossIncome) || 0), 0);
  const totalBpjsCompany = items.reduce((s, i) => s + (Number(i.totalBpjsCompany) || 0), 0);
  const totalBpjsEmployee = items.reduce((s, i) => s + (Number(i.totalBpjsEmp) || 0), 0);
  const totalPph21 = items.reduce((s, i) => s + (Number(i.pph21Amount) || 0), 0);
  const totalLoanDeduction = items.reduce((s, i) => s + (Number(i.loanDeduction) || 0), 0);
  const totalOtherAdditions = items.reduce((s, i) => s + (Number(i.otherAdditions) || 0) + (Number(i.overtimeBonus) || 0), 0);
  const totalOtherDeductions = items.reduce((s, i) => s + (Number(i.otherDeductions) || 0), 0);
  const totalNetPay = items.reduce((s, i) => s + (Number(i.netPay) || 0), 0);

  // 2. Buat 1 Pengajuan Pembelian kolektif (PR-PAYROLL) berstatus 'Disetujui - Belum Dibayar'
  const prId = `pr-payroll-${Date.now()}`;
  const prNumber = `PR-${cleanNo}`;
  const salaryExpenseCode = payrollCfg?.coa?.salaryExpenseCode || '6-1001';
  const salaryPayableCode = payrollCfg?.coa?.salaryPayableCode || '2-1004';

  const savedPR = await savePurchaseRequest({
    id: prId,
    requestNumber: prNumber,
    requestDate: payrollDate,
    dueDate: payrollDate,
    requesterName: actor,
    department: 'HR & Finance',
    vendorId: null,
    vendorName: `Payroll Karyawan (${periodLabel})`,
    title: `Pembayaran Gaji Bersih (Take Home Pay) Periode ${periodLabel}`,
    description: `Pengajuan pembayaran gaji kolektif untuk ${items.length} karyawan dari ${cleanNo}. Jurnal akrual telah diposting (${combinedJournalNumbers}).`,
    subtotal: totalNetPay,
    discount: 0,
    dpp: totalNetPay,
    ppnRate: 0,
    ppnAmount: 0,
    hasPph: false,
    pphType: 'Non-PPh',
    pphRate: 0,
    pphAmount: 0,
    totalPayable: totalNetPay,
    grandTotal: totalNetPay,
    paidAmount: 0,
    remainingPayable: totalNetPay,
    status: 'Disetujui - Belum Dibayar',
    approvalDate: new Date().toISOString(),
    approvedBy: actor,
    coaDebitAccount: salaryExpenseCode,
    coaCreditAccount: salaryPayableCode,
    isPayrollPR: true,
    items: [
      {
        id: `${prId}-1`,
        productId: '',
        description: `Gaji Bersih ${items.length} Karyawan Periode ${periodLabel} (${cleanNo})`,
        coaId: salaryPayableCode,
        qty: 1,
        unit: 'Batch',
        unitPrice: totalNetPay,
        taxRate: 0,
        subtotal: totalNetPay
      }
    ]
  });

  // 3. Potong Saldo Pinjaman Karyawan Aktif
  const updatedLoans = existingLoans.map(loan => {
    if (loan.status !== 'Active') return loan;
    const empItem = items.find(i => i.employeeId === loan.employeeId && Number(i.loanDeduction) > 0);
    if (!empItem) return loan;
    const deduct = Math.min(Number(loan.remainingAmount) || 0, Number(empItem.loanDeduction) || 0);
    if (deduct <= 0) return loan;
    const newPaid = (Number(loan.paidAmount) || 0) + deduct;
    const newRem = Math.max(0, (Number(loan.remainingAmount) || 0) - deduct);
    return {
      ...loan,
      paidAmount: newPaid,
      remainingAmount: newRem,
      status: newRem <= 0.01 ? 'Lunas' : 'Active'
    };
  });

  const supabase = getSupabase();
  const normalizedItems = items.map((it, idx) => ({
    ...it,
    id: it.id || `${runId}-I${idx + 1}`,
    payrollRunId: runId
  }));

  const newRun = {
    id: runId,
    payrollNumber: cleanNo,
    periodMonth: Number(periodMonth),
    periodYear: Number(periodYear),
    payrollDate,
    status: 'Posted',
    totalGross,
    totalBpjsCompany,
    totalBpjsEmployee,
    totalPph21,
    totalLoanDeduction,
    totalOtherAdditions,
    totalOtherDeductions,
    totalNetPay,
    journalEntryId: journal.id,
    journalEntryNumber: combinedJournalNumbers,
    journalEntryIds,
    journalEntryNumbers,
    purchaseRequestId: savedPR.id,
    purchaseRequestNumber: savedPR.requestNumber,
    notes,
    createdBy: actor,
    postedBy: actor,
    postedAt: new Date().toISOString(),
    items: normalizedItems
  };

  if (supabase) {
    try {
      await supabase.from('payroll_runs').upsert({
        id: newRun.id,
        payroll_number: newRun.payrollNumber,
        period_month: newRun.periodMonth,
        period_year: newRun.periodYear,
        payroll_date: newRun.payrollDate,
        status: 'Posted',
        total_gross: totalGross,
        total_bpjs_company: totalBpjsCompany,
        total_bpjs_employee: totalBpjsEmployee,
        total_pph21: totalPph21,
        total_loan_deduction: totalLoanDeduction,
        total_other_additions: totalOtherAdditions,
        total_other_deductions: totalOtherDeductions,
        total_net_pay: totalNetPay,
        journal_entry_id: journal.id,
        journal_entry_number: combinedJournalNumbers,
        purchase_request_id: savedPR.id,
        purchase_request_number: savedPR.requestNumber,
        notes,
        created_by: actor,
        posted_by: actor,
        posted_at: newRun.postedAt
      });

      await supabase.from('payroll_items').upsert(
        normalizedItems.map(it => ({
          id: it.id,
          payroll_run_id: runId,
          employee_id: it.employeeId,
          employee_code: it.employeeCode || '',
          employee_name: it.employeeName,
          department: it.department || '',
          position: it.position || '',
          ptkp_status: it.ptkpStatus || 'TK/0',
          tax_method: it.taxMethod || 'Gross',
          base_salary: Number(it.baseSalary || 0),
          allowances: Number(it.allowances || 0),
          overtime_bonus: Number(it.overtimeBonus || 0),
          other_additions: Number(it.otherAdditions || 0),
          tax_allowance: Number(it.taxAllowance || 0),
          bpjs_kes_company: Number(it.bpjsKesCompany || 0),
          bpjs_kes_emp: Number(it.bpjsKesEmp || 0),
          bpjs_jht_company: Number(it.bpjsJhtCompany || 0),
          bpjs_jht_emp: Number(it.bpjsJhtEmp || 0),
          bpjs_jp_company: Number(it.bpjsJpCompany || 0),
          bpjs_jp_emp: Number(it.bpjsJpEmp || 0),
          bpjs_jkk: Number(it.bpjsJkk || 0),
          bpjs_jkm: Number(it.bpjsJkm || 0),
          gross_income: Number(it.grossIncome || 0),
          pph21_amount: Number(it.pph21Amount || 0),
          pph21_category: it.pph21Category || '',
          loan_deduction: Number(it.loanDeduction || 0),
          other_deductions: Number(it.otherDeductions || 0),
          net_pay: Number(it.netPay || 0),
          notes: it.notes || ''
        }))
      );

      for (const l of updatedLoans) {
        await supabase.from('employee_loans').update({
          paid_amount: l.paidAmount,
          remaining_amount: l.remainingAmount,
          status: l.status
        }).eq('id', l.id);
      }
    } catch (err) {
      handleFinancialWriteError('payroll_runs / payroll_items / employee_loans (post)', err);
    }
  }

  setLocal(STORAGE_KEYS.EMPLOYEE_LOANS, updatedLoans);
  setLocal(STORAGE_KEYS.PAYROLL_RUNS, [newRun, ...existingRuns]);

  await recordAuditLog({
    userName: actor,
    action: 'POST_PAYROLL',
    entityType: 'payroll_runs',
    entityId: newRun.id,
    referenceNo: newRun.payrollNumber,
    afterData: {
      period: periodLabel,
      totalNetPay,
      totalPph21,
      journalEntryNumber: combinedJournalNumbers,
      journalEntryNumbers,
      journalCount: postedJournals.length,
      purchaseRequestNumber: savedPR.requestNumber
    },
    reason: notes || `Posting penggajian ${periodLabel}`
  });

  return { payrollRun: newRun, journal, journals: postedJournals, purchaseRequest: savedPR };
}

export async function voidPayrollRun(payrollRun, reason, currentUser = null) {
  if (!payrollRun?.id) throw new Error('Data payroll tidak ditemukan.');
  if (payrollRun.status === 'Void') throw new Error('Payroll sudah berstatus Void.');
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new Error('Alasan pembatalan payroll wajib diisi.');

  const [periods, payments, allocs, allRuns, allLoans, allPRs, allJournals] = await Promise.all([
    fetchAccountingPeriods(),
    fetchPayments(),
    fetchPaymentAllocations(),
    fetchPayrollRuns(),
    fetchEmployeeLoans(),
    fetchPurchaseRequests(),
    fetchJournalEntries()
  ]);

  const periodCheck = validatePeriodNotLocked(payrollRun.payrollDate, periods);
  if (!periodCheck.ok) throw new Error(periodCheck.message);

  if (payrollRun.purchaseRequestId) {
    const guard = validateInvoiceCanBeDeletedOrVoided('purchase', payrollRun.purchaseRequestId, payments, allocs);
    if (!guard.ok) throw new Error(guard.message);
  }

  // Reversal SEMUA jurnal terkait payroll run ini (Jurnal Gaji, Jurnal BPJS, Jurnal PPh 21)
  const targetJournalIdSet = new Set([
    ...(Array.isArray(payrollRun.journalEntryIds) ? payrollRun.journalEntryIds : []),
    ...(payrollRun.journalEntryId ? [payrollRun.journalEntryId] : [])
  ]);

  const linkedJournals = allJournals.filter(
    j =>
      j.status === 'Posted' &&
      !String(j.entryNumber || '').startsWith('REV-') &&
      !j.reversedFromId &&
      (targetJournalIdSet.has(j.id) ||
        (j.sourceModule === 'Payroll & HR' &&
          (j.referenceId === payrollRun.id ||
            String(j.referenceId || '').startsWith(`${payrollRun.id}-`) ||
            String(j.referenceNo || '').startsWith(`${payrollRun.payrollNumber}-`) ||
            j.referenceNo === payrollRun.payrollNumber)))
  );

  const reversalEntries = [];
  for (const origJournal of linkedJournals) {
    const rev = await reverseJournalEntry(
      origJournal,
      `Void Payroll ${payrollRun.payrollNumber}: ${cleanReason}`,
      currentUser,
      { skipSourceSync: true }
    );
    reversalEntries.push(rev);
  }
  const reversalEntry = reversalEntries[0] || null;

  // Batalkan PR-PAYROLL terkait
  if (payrollRun.purchaseRequestId) {
    const linkedPR = allPRs.find(p => p.id === payrollRun.purchaseRequestId);
    if (linkedPR) {
      await savePurchaseRequest({ ...linkedPR, status: 'Ditolak' });
    }
  }

  // Kembalikan potongan cicilan pinjaman
  const revertedLoans = allLoans.map(loan => {
    const empItem = (payrollRun.items || []).find(i => i.employeeId === loan.employeeId && Number(i.loanDeduction) > 0);
    if (!empItem) return loan;
    const deduct = Number(empItem.loanDeduction) || 0;
    const newPaid = Math.max(0, (Number(loan.paidAmount) || 0) - deduct);
    const newRem = Math.min(Number(loan.principalAmount) || 0, (Number(loan.remainingAmount) || 0) + deduct);
    return {
      ...loan,
      paidAmount: newPaid,
      remainingAmount: newRem,
      status: newRem > 0.01 ? 'Active' : 'Lunas'
    };
  });

  const voidedRun = { ...payrollRun, status: 'Void' };
  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('payroll_runs').update({ status: 'Void' }).eq('id', payrollRun.id);
      for (const l of revertedLoans) {
        await supabase.from('employee_loans').update({
          paid_amount: l.paidAmount,
          remaining_amount: l.remainingAmount,
          status: l.status
        }).eq('id', l.id);
      }
    } catch (err) {
      handleFinancialWriteError('payroll_runs / employee_loans (void)', err);
    }
  }

  setLocal(STORAGE_KEYS.EMPLOYEE_LOANS, revertedLoans);
  setLocal(STORAGE_KEYS.PAYROLL_RUNS, allRuns.map(r => (r.id === payrollRun.id ? voidedRun : r)));

  await recordAuditLog({
    userName: currentUser?.fullName || 'Admin Finance',
    action: 'VOID_PAYROLL',
    entityType: 'payroll_runs',
    entityId: payrollRun.id,
    referenceNo: payrollRun.payrollNumber,
    afterData: {
      status: 'Void',
      reversalJournalNumber: reversalEntries.map(r => r.entryNumber).join(', ') || null,
      reversalCount: reversalEntries.length
    },
    reason: cleanReason
  });

  return { payrollRun: voidedRun, reversalEntry, reversalEntries };
}

// ============================================================================
// 16. PENGATURAN TEMPLATE DOKUMEN TERPUSAT (SUPABASE <-> LOCALSTORAGE)
// ============================================================================

export async function fetchInvoiceTemplateSettingsFromSupabase() {
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('app_settings')
        .select('setting_value')
        .eq('id', 'invoice_template_settings')
        .maybeSingle();

      if (!error && data?.setting_value && typeof data.setting_value === 'object') {
        return saveInvoiceTemplateSettings(data.setting_value);
      }
    } catch (err) {
      console.warn('Error fetching invoice template settings from Supabase:', err);
    }
  }
  return loadInvoiceTemplateSettings();
}

export async function saveInvoiceTemplateSettingsToSupabase(settings, userName = 'Admin') {
  const savedLocal = saveInvoiceTemplateSettings(settings);
  const supabase = getSupabase();
  let syncedToSupabase = false;
  let syncError = null;

  if (supabase) {
    try {
      const { error } = await supabase.from('app_settings').upsert({
        id: 'invoice_template_settings',
        setting_value: savedLocal,
        updated_by: userName || 'Admin',
        updated_at: new Date().toISOString()
      });
      if (error) {
        syncError = error.message;
      } else {
        syncedToSupabase = true;
      }
    } catch (err) {
      syncError = err?.message || 'Gagal sinkron ke Supabase';
    }
  }

  return { settings: savedLocal, syncedToSupabase, syncError };
}

