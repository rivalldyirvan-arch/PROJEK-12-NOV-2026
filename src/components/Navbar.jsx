import React from 'react';
import { Database, Building2, LogOut, Menu } from 'lucide-react';
import { getActiveSupabaseConfig } from '../lib/supabase';
import { useAuth } from '../lib/authContext';

export default function Navbar({
  onOpenSupabaseModal,
  isSupabaseActive,
  activePageTitle = 'Dashboard Keuangan',
  onOpenMobileMenu
}) {
  const { url } = getActiveSupabaseConfig();
  const hasConfig = !!url;
  const { currentUser, logout } = useAuth();

  const roleColors = {
    'Admin': 'bg-purple-100 text-purple-800 border-purple-200',
    'Finance & Accounting': 'bg-blue-100 text-blue-800 border-blue-200',
    'Tax Officer': 'bg-emerald-100 text-emerald-800 border-emerald-200',
    'Manager': 'bg-amber-100 text-amber-800 border-amber-200',
    'Staff / Requester': 'bg-slate-100 text-slate-700 border-slate-200'
  };

  return (
    <header className="erp-topbar h-16 flex-shrink-0 bg-white border-b border-slate-200 sticky top-0 z-30 flex items-center justify-between px-4 sm:px-6 shadow-xs">
      {/* Left: Mobile Drawer Button, Brand & Active Page Title */}
      <div className="flex items-center space-x-3 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 transition cursor-pointer flex-shrink-0"
            title="Buka Menu Navigasi"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}

        <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white font-bold shadow-md shadow-emerald-500/20 flex-shrink-0">
          <Building2 className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-extrabold text-slate-800 text-sm sm:text-base leading-tight tracking-tight truncate">
              FINANCE & TAX CORE
            </h1>
            <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider hidden sm:inline">
              v2.6 ID
            </span>
            <span className="text-slate-300 hidden md:inline">|</span>
            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg truncate hidden md:inline">
              {activePageTitle}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 leading-none mt-0.5 truncate hidden lg:block">
            Sistem Terintegrasi COA, Vendor, Pengajuan Pembelian & PPh 21/22/23/25/4(2)
          </p>
        </div>
      </div>

      {/* Right: Supabase Connection Badge, User Profile & Logout */}
      <div className="flex items-center space-x-2 sm:space-x-3 flex-shrink-0">
        <button
          type="button"
          onClick={onOpenSupabaseModal}
          className={`flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
            hasConfig && isSupabaseActive
              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
              : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
          }`}
          title="Klik untuk melihat / mengubah konfigurasi database Supabase"
        >
          <Database className="w-3.5 h-3.5" />
          <span className="hidden sm:flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${hasConfig && isSupabaseActive ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
            {hasConfig && isSupabaseActive ? 'Supabase Connected' : 'Supabase (Demo/Local)'}
          </span>
          <span className="text-[10px] bg-white/80 px-1.5 py-0.2 rounded font-mono border border-slate-200 hidden lg:inline">
            {hasConfig && isSupabaseActive ? 'Cloud Live' : 'Atur Supabase'}
          </span>
        </button>

        <div className="h-6 w-[1px] bg-slate-200 hidden sm:block" />

        {/* Current User Info */}
        {currentUser && (
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-2 sm:px-3 py-1 rounded-xl">
              <div className="w-7 h-7 rounded-full bg-slate-800 text-white flex items-center justify-center font-bold text-xs uppercase shadow-xs">
                {currentUser.fullName ? currentUser.fullName.slice(0, 2) : 'US'}
              </div>
              <div className="text-left hidden sm:block">
                <div className="font-bold text-xs text-slate-800 leading-tight">{currentUser.fullName}</div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${roleColors[currentUser.role] || 'bg-slate-100 text-slate-700'}`}>
                    {currentUser.role}
                  </span>
                  <span className="text-[10px] text-slate-400 hidden lg:inline">• {currentUser.department || 'Kantor'}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition border border-transparent hover:border-rose-200 cursor-pointer"
              title="Keluar dari akun (Logout)"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
