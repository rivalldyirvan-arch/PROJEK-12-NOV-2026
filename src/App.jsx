import React, { useState, useEffect, useCallback } from 'react';
import Navbar from './components/Navbar';
import Sidebar, { ERP_MENU_LABELS } from './components/Sidebar';
import SupabaseConfigModal from './components/SupabaseConfigModal';
import ErpAiAgentDrawer from './components/ErpAiAgentDrawer';
import Toast from './components/Toast';
import Dashboard from './pages/Dashboard';
import CoaModule from './pages/CoaModule';
import VendorModule from './pages/VendorModule';
import PurchaseModule from './pages/PurchaseModule';
import TaxModule from './pages/TaxModule';
import TaxSettingsModule from './pages/TaxSettingsModule';
import TaxCalculatorTab from './pages/TaxCalculatorTab';
import UserModule from './pages/UserModule';
import AssetModule from './pages/AssetModule';
import ProductModule from './pages/ProductModule';
import JournalModule from './pages/JournalModule';
import GeneralLedgerModule from './pages/GeneralLedgerModule';
import TrialBalanceModule from './pages/TrialBalanceModule';
import DocumentArchiveModule from './pages/DocumentArchiveModule';
import SalesModule from './pages/SalesModule';
import ExpenseCashBankModule from './pages/ExpenseCashBankModule';
import AdjustingClosingModule from './pages/AdjustingClosingModule';
import FinancialStatementsModule from './pages/FinancialStatementsModule';
import SystemValidationModule from './pages/SystemValidationModule';
import TourModule from './pages/TourModule';
import TourReportsModule from './pages/TourReportsModule';
import DesignStudioModule from './pages/DesignStudioModule';
import DocumentTemplateSettingsModule from './pages/DocumentTemplateSettingsModule';
import EmployeePayrollModule from './pages/EmployeePayrollModule';
import LoginPage from './pages/LoginPage';
import { AuthProvider, useAuth } from './lib/authContext';
import { ThemeProvider, useTheme } from './lib/themeContext';
import { 
  fetchCOA, 
  fetchVendors, 
  fetchProducts,
  fetchPurchaseRequests, 
  fetchTaxRecords, 
  fetchFixedAssets,
  fetchAssetCategories,
  fetchJournalEntries,
  fetchAccountingPeriods,
  fetchJournalSequences,
  fetchCoaMappings,
  fetchAuditLogs,
  fetchDocuments,
  fetchCustomers,
  fetchSalesInvoices,
  fetchOperationalExpenses,
  fetchCashBankTransactions,
  fetchAssetPostings,
  fetchAssetMovements,
  fetchAssetDisposals,
  fetchTours,
  fetchTourItineraries,
  fetchTourBudgets,
  fetchTourBookings,
  fetchTaxSettings,
  fetchPayments,
  fetchPaymentAllocations,
  fetchEmployees,
  fetchEmployeeLoans,
  fetchPayrollRuns,
  fetchPayrollSettings,
  fetchInvoiceTemplateSettingsFromSupabase,
  testSupabaseConnection 
} from './lib/databaseService';

function MainAppContent() {
  const { isAuthenticated, loading: authLoading, currentUser } = useAuth();
  const { activePrefs, isPreviewing, activePreset, cancelPreview, applyPrefs } = useTheme();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
  const [isSupabaseActive, setIsSupabaseActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [ledgerDrillDown, setLedgerDrillDown] = useState({ accountCode: '', startDate: '', endDate: '' });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('erp_sidebar_collapsed');
      if (saved !== null) return saved === 'true';
      return typeof window !== 'undefined' ? window.innerWidth >= 768 && window.innerWidth < 1024 : false;
    } catch {
      return false;
    }
  });

  const handleToggleSidebar = () => {
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('erp_sidebar_collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Core Data Lists
  const [coaList, setCoaList] = useState([]);
  const [vendorList, setVendorList] = useState([]);
  const [productList, setProductList] = useState([]);
  const [purchaseRequests, setPurchaseRequests] = useState([]);
  const [taxRecords, setTaxRecords] = useState([]);
  
  // Fixed Asset & Accounting Core Lists
  const [assetList, setAssetList] = useState([]);
  const [assetCategoryList, setAssetCategoryList] = useState([]);
  const [journalEntriesList, setJournalEntriesList] = useState([]);
  const [accountingPeriods, setAccountingPeriods] = useState([]);
  const [journalSequences, setJournalSequences] = useState([]);
  const [coaMappings, setCoaMappings] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [salesInvoices, setSalesInvoices] = useState([]);
  const [operationalExpenses, setOperationalExpenses] = useState([]);
  const [cashBankTx, setCashBankTx] = useState([]);
  const [assetPostingsList, setAssetPostingsList] = useState([]);
  const [assetMovementsList, setAssetMovementsList] = useState([]);
  const [assetDisposalsList, setAssetDisposalsList] = useState([]);
  const [tourList, setTourList] = useState([]);
  const [tourItineraries, setTourItineraries] = useState([]);
  const [tourBudgets, setTourBudgets] = useState([]);
  const [tourBookings, setTourBookings] = useState([]);
  const [taxSettings, setTaxSettings] = useState(null);
  const [payments, setPayments] = useState([]);
  const [paymentAllocations, setPaymentAllocations] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [employeeLoans, setEmployeeLoans] = useState([]);
  const [payrollRuns, setPayrollRuns] = useState([]);
  const [payrollSettings, setPayrollSettings] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
  };

  // Refresh and load all data (silent by default on refresh to prevent unmounting modals)
  const loadData = useCallback(async (isInitial = false) => {
    if (isInitial) {
      setLoading(true);
    }
    try {
      const [coa, vendors, products, purchases, taxes, assets, categories, journals, periods, sequences, mappings, audits, docs, custs, sinvs, exps, cbtx, postings, movements, disposals, toursData, itinData, budgetData, bookingData, taxSet, payData, allocData, empData, loanData, payrollData, payrollCfgData, conn] = await Promise.all([
        fetchCOA(),
        fetchVendors(),
        fetchProducts(),
        fetchPurchaseRequests(),
        fetchTaxRecords(),
        fetchFixedAssets(),
        fetchAssetCategories(),
        fetchJournalEntries(),
        fetchAccountingPeriods(),
        fetchJournalSequences(),
        fetchCoaMappings(),
        fetchAuditLogs(),
        fetchDocuments(),
        fetchCustomers(),
        fetchSalesInvoices(),
        fetchOperationalExpenses(),
        fetchCashBankTransactions(),
        fetchAssetPostings(),
        fetchAssetMovements(),
        fetchAssetDisposals(),
        fetchTours(),
        fetchTourItineraries(),
        fetchTourBudgets(),
        fetchTourBookings(),
        fetchTaxSettings(),
        fetchPayments(),
        fetchPaymentAllocations(),
        fetchEmployees(),
        fetchEmployeeLoans(),
        fetchPayrollRuns(),
        fetchPayrollSettings(),
        fetchInvoiceTemplateSettingsFromSupabase(),
        testSupabaseConnection()
      ]);

      setCoaList(coa || []);
      setVendorList(vendors || []);
      setProductList(products || []);
      setPurchaseRequests(purchases || []);
      setTaxRecords(taxes || []);
      setAssetList(assets || []);
      setAssetCategoryList(categories || []);
      setJournalEntriesList(journals || []);
      setAccountingPeriods(periods || []);
      setJournalSequences(sequences || []);
      setCoaMappings(mappings || []);
      setAuditLogs(audits || []);
      setDocuments(docs || []);
      setCustomers(custs || []);
      setSalesInvoices(sinvs || []);
      setOperationalExpenses(exps || []);
      setCashBankTx(cbtx || []);
      setAssetPostingsList(postings || []);
      setAssetMovementsList(movements || []);
      setAssetDisposalsList(disposals || []);
      setTourList(toursData || []);
      setTourItineraries(itinData || []);
      setTourBudgets(budgetData || []);
      setTourBookings(bookingData || []);
      setTaxSettings(taxSet || null);
      setPayments(payData || []);
      setPaymentAllocations(allocData || []);
      setEmployees(empData || []);
      setEmployeeLoans(loanData || []);
      setPayrollRuns(payrollData || []);
      setPayrollSettings(payrollCfgData || null);
      setIsSupabaseActive(conn.connected);
    } catch (err) {
      console.error('Error loading data:', err);
      showToast('Gagal memuat data keuangan', 'error');
    } finally {
      if (isInitial) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      loadData(true);
    }
  }, [isAuthenticated, loadData]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-9 h-9 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-semibold text-slate-400">Menyiapkan autentikasi...</p>
        </div>
      </div>
    );
  }

  // If not logged in, show Login Page!
  if (!isAuthenticated) {
    return <LoginPage />;
  }

  // Sidebar stats
  const stats = {
    coaCount: coaList.length,
    journalCount: journalEntriesList.filter(j => j.status === 'Posted').length,
    documentCount: documents.length,
    vendorCount: vendorList.length,
    productCount: productList.length,
    pendingPrCount: purchaseRequests.filter(p => p.status === 'Menunggu Persetujuan').length,
    taxRecordsCount: taxRecords.length,
    assetCount: assetList.length,
    tourCount: tourList.length
  };

  return (
    <div className="erp-shell h-screen w-screen overflow-hidden bg-slate-100 flex font-sans">
      {/* Fixed Left Sidebar (Expand / Collapse / Mobile Drawer) */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenSupabaseModal={() => setIsSupabaseModalOpen(true)}
        stats={stats}
        isCollapsed={isSidebarCollapsed || activePrefs?.sidebarMode === 'collapsed' || activePrefs?.sidebarMode === 'icon-only'}
        onToggleCollapse={handleToggleSidebar}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Right Column: Sticky Header + Independently Scrollable Main Content */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <Navbar
          onOpenSupabaseModal={() => setIsSupabaseModalOpen(true)}
          isSupabaseActive={isSupabaseActive}
          activePageTitle={ERP_MENU_LABELS[activeTab] || 'Dashboard Keuangan'}
          onOpenMobileMenu={() => setIsMobileSidebarOpen(true)}
        />

        {/* Main Content Area (Only this area scrolls) */}
        <main className="erp-main flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
          {loading ? (
            <div className="flex items-center justify-center min-h-[50vh]">
              <div className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-xs font-semibold text-slate-500">Memuat data sistem keuangan...</p>
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <Dashboard 
                  coaList={coaList}
                  vendorList={vendorList}
                  purchaseRequests={purchaseRequests}
                  taxRecords={taxRecords}
                  journalEntries={journalEntriesList}
                  onNavigate={setActiveTab}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'tours' && (
                <TourModule
                  tours={tourList}
                  itineraries={tourItineraries}
                  budgets={tourBudgets}
                  bookings={tourBookings}
                  productList={productList}
                  vendorList={vendorList}
                  customerList={customers}
                  coaList={coaList}
                  purchaseRequests={purchaseRequests}
                  salesInvoices={salesInvoices}
                  onRefresh={loadData}
                  onNavigateTab={setActiveTab}
                  showToast={showToast}
                />
              )}

              {activeTab === 'tour-reports' && (
                <TourReportsModule
                  tours={tourList}
                  budgets={tourBudgets}
                  bookings={tourBookings}
                  purchaseRequests={purchaseRequests}
                  salesInvoices={salesInvoices}
                  vendorList={vendorList}
                  productList={productList}
                />
              )}

              {activeTab === 'coa' && (
                <CoaModule 
                  coaList={coaList}
                  journalEntries={journalEntriesList}
                  coaMappings={coaMappings}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'journals' && (
                <JournalModule 
                  journalEntries={journalEntriesList}
                  coaList={coaList}
                  accountingPeriods={accountingPeriods}
                  journalSequences={journalSequences}
                  auditLogs={auditLogs}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'ledger' && (
                <GeneralLedgerModule 
                  coaList={coaList}
                  journalEntries={journalEntriesList}
                  initialAccountCode={ledgerDrillDown.accountCode}
                  initialStartDate={ledgerDrillDown.startDate}
                  initialEndDate={ledgerDrillDown.endDate}
                />
              )}

              {activeTab === 'trial-balance' && (
                <TrialBalanceModule 
                  coaList={coaList}
                  journalEntries={journalEntriesList}
                  onDrillDownLedger={(accountCode, startDate, endDate) => {
                    setLedgerDrillDown({ accountCode, startDate, endDate });
                    setActiveTab('ledger');
                  }}
                />
              )}

              {activeTab === 'adjusting-closing' && (
                <AdjustingClosingModule 
                  coaList={coaList}
                  journalEntries={journalEntriesList}
                  accountingPeriods={accountingPeriods}
                  journalSequences={journalSequences}
                  coaMappings={coaMappings}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'financial-statements' && (
                <FinancialStatementsModule
                  coaList={coaList}
                  journalEntries={journalEntriesList}
                  showToast={showToast}
                />
              )}

              {activeTab === 'system-validation' && (
                <SystemValidationModule
                  coaList={coaList}
                  journalEntries={journalEntriesList}
                  showToast={showToast}
                />
              )}

              {activeTab === 'vendors' && (
                <VendorModule 
                  vendorList={vendorList}
                  purchaseRequests={purchaseRequests}
                  taxRecords={taxRecords}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'products' && (
                <ProductModule 
                  productList={productList}
                  coaList={coaList}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'documents' && (
                <DocumentArchiveModule 
                  documents={documents}
                  coaList={coaList}
                  journalEntries={journalEntriesList}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'sales' && (
                <SalesModule 
                  salesInvoices={salesInvoices}
                  purchaseRequests={purchaseRequests}
                  customers={customers}
                  productList={productList}
                  coaList={coaList}
                  coaMappings={coaMappings}
                  tourList={tourList}
                  taxSettings={taxSettings}
                  payments={payments}
                  paymentAllocations={paymentAllocations}
                  journalEntries={journalEntriesList}
                  journalSequences={journalSequences}
                  accountingPeriods={accountingPeriods}
                  onRefresh={loadData}
                  onNavigateTab={setActiveTab}
                  showToast={showToast}
                />
              )}

              {activeTab === 'expenses' && (
                <ExpenseCashBankModule 
                  expenses={operationalExpenses}
                  cashBankTx={cashBankTx}
                  coaList={coaList}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'purchases' && (
                <PurchaseModule 
                  purchaseRequests={purchaseRequests}
                  salesInvoices={salesInvoices}
                  vendorList={vendorList}
                  productList={productList}
                  coaList={coaList}
                  coaMappings={coaMappings}
                  tourList={tourList}
                  taxSettings={taxSettings}
                  journalEntries={journalEntriesList}
                  payments={payments}
                  paymentAllocations={paymentAllocations}
                  journalEntries={journalEntriesList}
                  journalSequences={journalSequences}
                  accountingPeriods={accountingPeriods}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'employees' && (
                <EmployeePayrollModule
                  employees={employees}
                  employeeLoans={employeeLoans}
                  payrollRuns={payrollRuns}
                  payrollSettings={payrollSettings}
                  coaList={coaList}
                  onRefresh={loadData}
                  onNavigateTab={setActiveTab}
                  showToast={showToast}
                />
              )}

              {activeTab === 'taxes' && (
                <TaxModule 
                  taxRecords={taxRecords}
                  vendorList={vendorList}
                  purchaseRequests={purchaseRequests}
                  salesInvoices={salesInvoices}
                  operationalExpenses={operationalExpenses}
                  payrollRuns={payrollRuns}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'tax-settings' && (
                <TaxSettingsModule
                  taxSettings={taxSettings}
                  coaList={coaList}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'assets' && (
                <AssetModule 
                  assets={assetList}
                  categories={assetCategoryList}
                  journalEntries={journalEntriesList}
                  postings={assetPostingsList}
                  movements={assetMovementsList}
                  disposals={assetDisposalsList}
                  coaList={coaList}
                  vendorList={vendorList}
                  purchaseRequests={purchaseRequests}
                  onRefresh={loadData}
                  showToast={showToast}
                />
              )}

              {activeTab === 'tax-calculator' && (
                <TaxCalculatorTab />
              )}

              {activeTab === 'users' && (
                <UserModule showToast={showToast} />
              )}

              {activeTab === 'design-studio' && (
                <DesignStudioModule showToast={showToast} />
              )}

              {activeTab === 'document-templates' && (
                <DocumentTemplateSettingsModule showToast={showToast} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Global Floating Preview Bar (visible on any module when previewing a theme) */}
      {isPreviewing && activeTab !== 'design-studio' && (
        <div className="fixed bottom-4 right-4 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-3 text-xs">
          <span>Preview: <strong>{activePreset?.name}</strong></span>
          <button
            type="button"
            onClick={() => {
              cancelPreview();
              showToast('Preview dibatalkan.', 'info');
            }}
            className="px-2.5 py-1 bg-slate-700 hover:bg-slate-600 rounded-lg font-semibold"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              applyPrefs(activePrefs);
              showToast(`Desain "${activePreset?.name}" diterapkan!`, 'success');
            }}
            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 rounded-lg font-bold"
          >
            Terapkan
          </button>
        </div>
      )}

      {/* Built-in AI Agent Finance & Travel ERP Drawer */}
      <ErpAiAgentDrawer
        erpData={{
          coaList,
          journalEntries: journalEntriesList,
          salesInvoices,
          purchaseRequests,
          tourList,
          tourBookings,
          employees,
          employeeLoans,
          payrollRuns,
          payments,
          paymentAllocations
        }}
        vendorList={vendorList}
        productList={productList}
        purchaseRequests={purchaseRequests}
        currentUser={currentUser}
        onNavigateTab={setActiveTab}
        onRefresh={loadData}
        showToast={showToast}
      />

      {/* Supabase Config & SQL Script Modal */}
      <SupabaseConfigModal 
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
        onRefreshData={loadData}
      />

      {/* Toast Alert */}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <MainAppContent />
      </ThemeProvider>
    </AuthProvider>
  );
}
