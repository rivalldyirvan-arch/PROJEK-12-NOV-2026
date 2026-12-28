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
  const isConnected = hasConfig && isSupabaseActive;

  return (
    <header className="erp-topbar h-16 flex-shrink-0 bg-white border-b border-slate-200 sticky top-0 z-30 flex items-center justify-between px-4 sm:px-6">
      {/* Left: Mobile Drawer Button, Brand & Active Page Title */}
      <div className="flex items-center gap-3 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer flex-shrink-0"
            title="Buka Menu Navigasi"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}

        <div className="h-8 w-8 rounded-lg bg-slate-900 flex items-center justify-center text-white flex-shrink-0">
          <Building2 className="w-4 h-4" />
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="font-semibold text-slate-900 text-sm tracking-tight truncate hidden sm:block">
            Finance & Tax Core
          </h1>
          <span className="text-slate-300 hidden md:inline">/</span>
          <span className="text-sm font-medium text-slate-600 truncate">
            {activePageTitle}
          </span>
        </div>
      </div>

      {/* Right: Supabase Connection Status, User Profile & Logout */}
      <div className="flex items-center gap-3 flex-shrink-0">
        <button
          type="button"
          onClick={onOpenSupabaseModal}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            isConnected
              ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
          }`}
          title="Klik untuk melihat / mengubah konfigurasi database Supabase"
        >
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isConnected ? 'bg-emerald-600' : 'bg-amber-500'}`} />
          <Database className="w-3.5 h-3.5 text-slate-400" />
          <span className="hidden sm:inline">
            {isConnected ? 'Supabase terhubung' : 'Mode lokal'}
          </span>
        </button>

        <div className="h-5 w-px bg-slate-200 hidden sm:block" />

        {/* Current User Info */}
        {currentUser && (
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2.5 px-2 py-1 rounded-lg">
              <div className="w-7 h-7 rounded-full bg-slate-800 text-white flex items-center justify-center font-medium text-xs uppercase flex-shrink-0">
                {currentUser.fullName ? currentUser.fullName.slice(0, 2) : 'US'}
              </div>
              <div className="text-left hidden sm:block leading-tight">
                <div className="font-medium text-xs text-slate-900">{currentUser.fullName}</div>
                <div className="text-[11px] text-slate-500">
                  {currentUser.role}
                  {currentUser.department ? ` · ${currentUser.department}` : ''}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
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
