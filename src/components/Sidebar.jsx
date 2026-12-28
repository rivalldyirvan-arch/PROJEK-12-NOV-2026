import React from 'react';
import {
  LayoutDashboard,
  FolderTree,
  Users2,
  ShoppingCart,
  ReceiptText,
  Calculator,
  Database,
  FileSpreadsheet,
  UserCheck,
  Building2,
  Package,
  BookOpen,
  Library,
  Scale,
  FileArchive,
  TrendingUp,
  Wallet,
  SlidersHorizontal,
  BarChart3,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  MapPin,
  ChevronDown,
  ChevronRight,
  Settings,
  Palette
} from 'lucide-react';
import { useAuth } from '../lib/authContext';

export const ERP_MENU_LABELS = {
  'dashboard': 'Dashboard Keuangan',
  'tours': 'Master Tour, Itinerary & Budget',
  'tour-reports': 'Laporan Profitabilitas Tour',
  'coa': 'COA (Akun)',
  'journals': 'Jurnal Umum & Periode',
  'ledger': 'Buku Besar (GL)',
  'trial-balance': 'Neraca Saldo',
  'adjusting-closing': 'Penyesuaian & Closing',
  'financial-statements': 'Laporan Keuangan',
  'system-validation': 'Validasi Sistem (10 Tes)',
  'vendors': 'Daftar Supplier/Vendor/Customer',
  'products': 'Daftar Produk & Jasa',
  'documents': 'Manajemen Dokumen & Arsip',
  'sales': 'Penjualan & Piutang',
  'purchases': 'Pengajuan & Pembelian',
  'employees': 'Karyawan, BPJS & Penggajian',
  'expenses': 'Biaya & Kas / Bank',
  'taxes': 'Rekap Pajak PPh & PPN',
  'tax-settings': 'Pengaturan Pajak (COA PPN & PPh)',
  'assets': 'Aset Tetap (Fixed Assets)',
  'tax-calculator': 'Kalkulator Pajak DJP',
  'users': 'Master User & Role',
  'design-studio': 'Tampilan & Personalisasi (Design Studio)',
  'document-templates': 'Template Dokumen — Invoice Penjualan'
};

export default function Sidebar({
  activeTab,
  setActiveTab,
  onOpenSupabaseModal,
  stats,
  isCollapsed = false,
  onToggleCollapse,
  isMobileOpen = false,
  onCloseMobile
}) {
  const { isAdmin, currentUser } = useAuth();
  const [openGroups, setOpenGroups] = React.useState({
    utama: true,
    travel: true,
    master: true,
    transaksi: true,
    reporting: true,
    pajak: true,
    sistem: true
  });

  const toggleGroup = (groupKey) => {
    setOpenGroups(prev => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const menuGroups = [
    {
      key: 'utama',
      title: 'Utama',
      items: [
        {
          id: 'dashboard',
          label: 'Dashboard Keuangan',
          icon: LayoutDashboard,
          badge: null
        }
      ]
    },
    {
      key: 'travel',
      title: 'Travel ERP',
      items: [
        {
          id: 'tours',
          label: 'Master Tour & Budget',
          icon: MapPin,
          badge: stats?.tourCount || 0
        },
        {
          id: 'tour-reports',
          label: 'Profitabilitas Tour (8 Laporan)',
          icon: BarChart3
        }
      ]
    },
    {
      key: 'master',
      title: 'Master Data',
      items: [
        {
          id: 'coa',
          label: 'COA (Akun)',
          icon: FolderTree,
          badge: stats?.coaCount || 0
        },
        {
          id: 'vendors',
          label: 'Daftar Supplier/Vendor/Customer',
          icon: Users2,
          badge: stats?.vendorCount || 0
        },
        {
          id: 'products',
          label: 'Daftar Produk & Jasa',
          icon: Package,
          badge: stats?.productCount || 0
        },
        {
          id: 'assets',
          label: 'Aset Tetap (Fixed Assets)',
          icon: Building2,
          badge: stats?.assetCount || null
        }
      ]
    },
    {
      key: 'transaksi',
      title: 'Transaksi & Akuntansi',
      items: [
        {
          id: 'sales',
          label: 'Penjualan & Piutang',
          icon: TrendingUp
        },
        {
          id: 'purchases',
          label: 'Pengajuan & Pembelian',
          icon: ShoppingCart,
          badge: stats?.pendingPrCount || null,
          badgeColor: 'bg-amber-500/20 text-amber-300'
        },
        {
          id: 'employees',
          label: 'Karyawan, BPJS & Gaji',
          icon: UserCheck
        },
        {
          id: 'expenses',
          label: 'Biaya & Kas / Bank',
          icon: Wallet
        },
        {
          id: 'journals',
          label: 'Jurnal Umum & Periode',
          icon: BookOpen,
          badge: stats?.journalCount || 0
        },
        {
          id: 'adjusting-closing',
          label: 'Penyesuaian & Closing',
          icon: SlidersHorizontal
        }
      ]
    },
    {
      key: 'reporting',
      title: 'Reporting',
      items: [
        {
          id: 'ledger',
          label: 'Buku Besar (GL)',
          icon: Library
        },
        {
          id: 'trial-balance',
          label: 'Neraca Saldo',
          icon: Scale
        },
        {
          id: 'financial-statements',
          label: 'Laporan Keuangan',
          icon: BarChart3
        },
        {
          id: 'system-validation',
          label: 'Validasi Sistem (10 Tes)',
          icon: ShieldCheck
        }
      ]
    },
    {
      key: 'pajak',
      title: 'Perpajakan & Arsip',
      items: [
        {
          id: 'taxes',
          label: 'Rekap Pajak PPh & PPN',
          icon: ReceiptText,
          badge: stats?.taxRecordsCount || 0
        },
        {
          id: 'tax-settings',
          label: 'Pengaturan Pajak & COA',
          icon: Settings
        },
        {
          id: 'tax-calculator',
          label: 'Kalkulator Pajak DJP',
          icon: Calculator
        },
        {
          id: 'documents',
          label: 'Manajemen Dokumen & Arsip',
          icon: FileArchive,
          badge: stats?.documentCount || 0
        }
      ]
    },
    {
      key: 'sistem',
      title: 'Pengaturan',
      items: [
        {
          id: 'design-studio',
          label: 'Tampilan & Personalisasi',
          icon: Palette
        },
        {
          id: 'document-templates',
          label: 'Template Dokumen',
          icon: FileSpreadsheet
        },
        {
          id: 'users',
          label: 'Master User & Role',
          icon: UserCheck,
          badge: isAdmin ? 'Admin' : 'Terkunci'
        }
      ]
    }
  ];

  const handleSelectMenu = (id) => {
    setActiveTab(id);
    if (onCloseMobile) onCloseMobile();
  };

  const renderSidebarBody = (collapsedMode) => (
    <>
      {/* Fixed Sidebar Top Header */}
      <div className={`h-16 flex-shrink-0 border-b border-slate-800 flex items-center ${collapsedMode ? 'justify-center px-2' : 'justify-between px-4'}`}>
        {!collapsedMode && (
          <div className="flex items-center gap-2 text-xs text-slate-200 font-semibold truncate">
            <FileSpreadsheet className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span className="truncate">Navigasi ERP</span>
          </div>
        )}

        {/* Desktop/Tablet Collapse Toggle */}
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsedMode ? 'Perluas Sidebar (Expand)' : 'Kecilkan Sidebar (Collapse)'}
            className="hidden md:flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {collapsedMode ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}

        {/* Mobile Close Drawer Button */}
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            title="Tutup Menu"
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Independently Scrollable Grouped Menu List */}
      <nav className={`flex-1 overflow-y-auto overflow-x-hidden ${collapsedMode ? 'p-2 space-y-2' : 'px-3 py-4 space-y-5'}`}>
        {menuGroups.map((group, gIdx) => {
          const isGroupOpen = openGroups[group.key] !== false;
          return (
            <div key={group.key} className={collapsedMode && gIdx > 0 ? 'pt-2 border-t border-slate-800' : ''}>
              {!collapsedMode && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="w-full flex items-center justify-between px-2 py-1 mb-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <span>{group.title}</span>
                  {isGroupOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              )}

              {(collapsedMode || isGroupOpen) && (
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectMenu(item.id)}
                        title={collapsedMode ? `${group.title}: ${item.label}` : item.label}
                        style={isActive ? { backgroundColor: 'var(--erp-accent, #059669)', color: '#ffffff' } : undefined}
                        className={`group relative w-full h-9 flex items-center ${
                          collapsedMode ? 'justify-center px-2' : 'justify-between px-2.5'
                        } rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          isActive
                            ? 'text-white'
                            : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                        }`}
                      >
                        <div className={`flex items-center ${collapsedMode ? '' : 'gap-2.5 min-w-0'}`}>
                          <Icon className={`w-4 h-4 flex-shrink-0 ${isActive ? 'text-white' : 'text-slate-400 group-hover:text-white'}`} />
                          {!collapsedMode && (
                            <span className="truncate text-left">{item.label}</span>
                          )}
                        </div>

                        {!collapsedMode && item.badge !== null && item.badge !== undefined && item.badge !== 0 && (
                          <span className={`text-[11px] px-1.5 py-0.5 rounded-md font-medium tabular-nums flex-shrink-0 ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : (item.badgeColor || 'bg-slate-800 text-slate-400')
                          }`}>
                            {item.badge}
                          </span>
                        )}

                        {collapsedMode && item.badge !== null && item.badge !== undefined && item.badge !== 0 && (
                          <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Fixed Sidebar Footer */}
      {!collapsedMode ? (
        <>
          <div className="p-3 m-3 bg-slate-800/60 rounded-lg border border-slate-700/60 flex-shrink-0">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
                <Database className="w-3.5 h-3.5 text-slate-400" />
                <span>Database</span>
              </div>
              <span className="w-2 h-2 rounded-full bg-emerald-500" title="Terhubung" />
            </div>
            <p className="text-[11px] text-slate-400 mb-3 leading-relaxed">
              Sinkronisasi otomatis dengan Supabase.
            </p>
            <button
              type="button"
              onClick={onOpenSupabaseModal}
              className="w-full py-1.5 px-3 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-md text-xs font-medium transition-colors flex items-center justify-center border border-slate-600 cursor-pointer"
            >
              Konfigurasi & Skrip SQL
            </button>
          </div>

          <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-400 flex-shrink-0">
            <span className="font-medium text-slate-200 truncate">{currentUser?.fullName?.split(' ')[0] || 'Guest'}</span>
            <span className="text-slate-400 truncate">{currentUser?.role || '-'}</span>
          </div>
        </>
      ) : (
        <div className="p-2 border-t border-slate-800 flex flex-col items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={onOpenSupabaseModal}
            title="Konfigurasi & Skrip SQL Supabase"
            className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
          >
            <Database className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );

  return (
    <>
      {/* Desktop & Tablet Fixed Sidebar (100vh) */}
      <aside
        className={`erp-sidebar hidden md:flex flex-col flex-shrink-0 h-screen bg-slate-900 text-slate-300 border-r border-slate-800 select-none transition-all duration-200 ${
          isCollapsed ? 'w-[72px]' : 'w-[264px]'
        }`}
      >
        {renderSidebarBody(isCollapsed)}
      </aside>

      {/* Mobile Off-Canvas Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/70"
            onClick={onCloseMobile}
          />
          <aside className="erp-sidebar relative z-10 w-[264px] max-w-[85vw] h-screen bg-slate-900 text-slate-300 flex flex-col border-r border-slate-800 select-none shadow-2xl">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}
    </>
  );
}
