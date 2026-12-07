import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown, ChevronRight, X, Check, FolderTree, AlertCircle } from 'lucide-react';

export const COA_CATEGORY_META = [
  { key: 'Asset', label: 'Aktiva' },
  { key: 'Liability', label: 'Pasiva' },
  { key: 'COGS', label: 'HPP' },
  { key: 'Expense', label: 'Beban Operasional' },
  { key: 'Other Expense', label: 'Beban Lain' },
  { key: 'Revenue', label: 'Pendapatan' },
  { key: 'Other Revenue', label: 'Pendapatan Lain' },
  { key: 'Equity', label: 'Modal' }
];

export function getCoaCategoryLabel(categoryKey) {
  const found = COA_CATEGORY_META.find(c => c.key === categoryKey);
  return found ? found.label : (categoryKey || 'Lainnya');
}

/**
 * Hierarchical 2-Panel COA Picker (Floating Dialog via React Portal, z-[9999])
 * - Trigger button menampilkan kode + nama akun terpilih
 * - Saat diklik, membuka Floating Dialog besar di tengah layar (fullscreen di mobile, 900x600 di desktop)
 * - Panel kiri: Kategori Akun (Aktiva, Pasiva, HPP, Beban Operasional, Beban Lain, Pendapatan, Pendapatan Lain, Modal)
 * - Panel kanan: Kosong sebelum kategori dipilih; menampilkan Sub Kategori & Nama Akun setelah kategori dipilih
 * - Search: Mencari berdasarkan Kode COA, Nama Akun, Kategori, dan Sub Kategori
 * - Keyboard navigation & lazy rendering untuk ratusan akun
 */
export default function HierarchicalCoaSelect({
  accounts = [],
  value = '',
  onChange,
  dialogTitle = 'Pilih Akun COA',
  placeholder = 'Pilih Akun COA...',
  searchPlaceholder = 'Cari kode COA, nama akun, kategori, atau sub kategori...',
  disabled = false,
  required = false,
  clearable = false,
  className = ''
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState(null);
  const [pendingAccount, setPendingAccount] = useState(null);
  const [focusedPanel, setFocusedPanel] = useState('left'); // 'left' | 'right'
  const [highlightedLeftIdx, setHighlightedLeftIdx] = useState(0);
  const [highlightedRightIdx, setHighlightedRightIdx] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(50);

  const searchInputRef = useRef(null);
  const rightListRef = useRef(null);

  const activeAccounts = useMemo(() => {
    return (accounts || []).filter(a => a && a.isActive !== false);
  }, [accounts]);

  const selectedAccount = useMemo(() => {
    if (!value) return null;
    return activeAccounts.find(a => String(a.code) === String(value) || String(a.id) === String(value)) || null;
  }, [activeAccounts, value]);

  // Group accounts by category -> subCategory
  const categoriesWithAccounts = useMemo(() => {
    const map = new Map();
    COA_CATEGORY_META.forEach(meta => {
      map.set(meta.key, { key: meta.key, label: meta.label, subGroups: new Map(), count: 0 });
    });

    activeAccounts.forEach(acc => {
      const catKey = acc.category || 'Other';
      if (!map.has(catKey)) {
        map.set(catKey, { key: catKey, label: getCoaCategoryLabel(catKey), subGroups: new Map(), count: 0 });
      }
      const catEntry = map.get(catKey);
      const subKey = acc.subCategory || 'Umum';
      if (!catEntry.subGroups.has(subKey)) {
        catEntry.subGroups.set(subKey, []);
      }
      catEntry.subGroups.get(subKey).push(acc);
      catEntry.count += 1;
    });

    return Array.from(map.values()).filter(c => c.count > 0);
  }, [activeAccounts]);

  const activeCategoryData = useMemo(() => {
    if (!activeCategory) return null;
    return categoriesWithAccounts.find(c => c.key === activeCategory) || null;
  }, [categoriesWithAccounts, activeCategory]);

  const activeSubGroups = useMemo(() => {
    if (!activeCategoryData) return [];
    return Array.from(activeCategoryData.subGroups.entries()).map(([subName, items]) => ({
      subName,
      items
    }));
  }, [activeCategoryData]);

  const activeFlatAccounts = useMemo(() => {
    return activeSubGroups.flatMap(g => g.items);
  }, [activeSubGroups]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return activeAccounts.filter(acc => {
      const catLabel = getCoaCategoryLabel(acc.category).toLowerCase();
      return (
        (acc.code && acc.code.toLowerCase().includes(q)) ||
        (acc.name && acc.name.toLowerCase().includes(q)) ||
        (acc.subCategory && acc.subCategory.toLowerCase().includes(q)) ||
        (acc.category && acc.category.toLowerCase().includes(q)) ||
        catLabel.includes(q)
      );
    });
  }, [activeAccounts, query]);

  // Reset state on open: right panel starts empty (activeCategory = null)
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveCategory(null);
      setPendingAccount(selectedAccount);
      setFocusedPanel('left');
      setHighlightedLeftIdx(0);
      setHighlightedRightIdx(0);
      setVisibleLimit(50);
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
    }
  }, [isOpen, selectedAccount]);

  const confirmAccount = (acc) => {
    if (onChange && acc) {
      onChange(acc.code, {
        coa_id: acc.id || acc.code,
        kode_coa: acc.code,
        nama_coa: acc.name,
        kategori_akun: acc.category,
        kategori_label: getCoaCategoryLabel(acc.category),
        sub_kategori: acc.subCategory || '',
        account: acc
      });
    }
    setIsOpen(false);
  };

  const handleClear = (e) => {
    e.stopPropagation();
    if (onChange) {
      onChange('', null);
    }
  };

  const handleCategoryClick = (catKey, idx) => {
    setActiveCategory(catKey);
    setHighlightedLeftIdx(idx);
    setHighlightedRightIdx(0);
    setFocusedPanel('right');
    setVisibleLimit(50);
  };

  const handleRightScroll = (e) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) {
      setVisibleLimit(prev => prev + 40);
    }
  };

  const handleDialogKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      return;
    }

    const isSearching = query.trim().length > 0;

    if (isSearching) {
      const visibleResults = searchResults.slice(0, visibleLimit);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedRightIdx(prev => (prev < visibleResults.length - 1 ? prev + 1 : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedRightIdx(prev => (prev > 0 ? prev - 1 : Math.max(0, visibleResults.length - 1)));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const target = visibleResults[highlightedRightIdx] || pendingAccount;
        if (target) confirmAccount(target);
      }
      return;
    }

    if (focusedPanel === 'left') {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedLeftIdx(prev => (prev < categoriesWithAccounts.length - 1 ? prev + 1 : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedLeftIdx(prev => (prev > 0 ? prev - 1 : Math.max(0, categoriesWithAccounts.length - 1)));
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        const cat = categoriesWithAccounts[highlightedLeftIdx];
        if (cat) handleCategoryClick(cat.key, highlightedLeftIdx);
      }
    } else {
      const visibleAccounts = activeFlatAccounts.slice(0, visibleLimit);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedRightIdx(prev => (prev < visibleAccounts.length - 1 ? prev + 1 : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedRightIdx(prev => (prev > 0 ? prev - 1 : Math.max(0, visibleAccounts.length - 1)));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setFocusedPanel('left');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const target = visibleAccounts[highlightedRightIdx] || pendingAccount;
        if (target) confirmAccount(target);
      }
    }
  };

  const isSearching = query.trim().length > 0;

  const dialogContent = isOpen && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-0 sm:p-4 overflow-hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
          onKeyDown={handleDialogKeyDown}
        >
          <div className="bg-white w-full h-full sm:w-[84vw] sm:h-[82vh] lg:w-[900px] lg:h-[600px] max-w-[96vw] max-h-[94vh] sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Dialog Header */}
            <div className="flex-shrink-0 px-5 py-3.5 border-b border-slate-200 bg-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
                  <FolderTree className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-800">{dialogTitle}</h4>
                  <p className="text-[11px] text-slate-500">
                    Pilih Kategori Akun di panel kiri, lalu pilih Akun COA di panel kanan
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                title="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Top Search Bar */}
            <div className="flex-shrink-0 px-5 py-3 border-b border-slate-200 bg-slate-50">
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightedRightIdx(0);
                    setVisibleLimit(50);
                  }}
                  className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 font-medium"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                    title="Bersihkan pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Body (Scrollable inside panels only) */}
            <div className="flex-1 min-h-0 overflow-hidden">
              {isSearching ? (
                <div
                  ref={rightListRef}
                  onScroll={handleRightScroll}
                  className="h-full overflow-y-auto p-3 divide-y divide-slate-100"
                >
                  {searchResults.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-slate-400 py-10">
                      <AlertCircle className="w-6 h-6 mb-2 text-slate-300" />
                      <p className="text-xs font-semibold">Akun COA tidak ditemukan</p>
                      <p className="text-[11px] mt-0.5">Tidak ada akun yang cocok dengan "{query}"</p>
                    </div>
                  ) : (
                    <>
                      {searchResults.slice(0, visibleLimit).map((acc, idx) => {
                        const isPending = pendingAccount && String(pendingAccount.code) === String(acc.code);
                        const isHighlighted = idx === highlightedRightIdx;
                        return (
                          <div
                            key={acc.id || acc.code}
                            onClick={() => setPendingAccount(acc)}
                            onDoubleClick={() => confirmAccount(acc)}
                            onMouseEnter={() => setHighlightedRightIdx(idx)}
                            className={`px-3.5 py-2.5 rounded-xl cursor-pointer transition text-xs flex items-center justify-between gap-3 ${
                              isPending
                                ? 'bg-emerald-50 text-emerald-900 font-bold border border-emerald-300'
                                : isHighlighted
                                ? 'bg-slate-100 text-slate-900'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold text-emerald-700">
                                  {acc.code}
                                </span>
                                <span className="font-semibold truncate">{acc.name}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                Kategori: <span className="font-semibold text-slate-700">{getCoaCategoryLabel(acc.category)}</span>
                                {' • '}
                                Sub Kategori: <span className="font-semibold text-slate-700">{acc.subCategory || 'Umum'}</span>
                              </div>
                            </div>
                            {isPending && <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
                          </div>
                        );
                      })}
                      {searchResults.length > visibleLimit && (
                        <button
                          type="button"
                          onClick={() => setVisibleLimit(prev => prev + 50)}
                          className="w-full py-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 transition"
                        >
                          Tampilkan lebih banyak ({searchResults.length - visibleLimit} tersisa)...
                        </button>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-12 h-full min-h-0">
                  {/* Left Panel: Kategori Akun (30-35% on desktop) */}
                  <div className="col-span-5 sm:col-span-4 border-r border-slate-200 bg-slate-50/70 h-full overflow-y-auto flex flex-col">
                    <div className="px-4 py-2 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 bg-slate-100/90 sticky top-0 z-10">
                      Kategori
                    </div>
                    <div className="p-2 space-y-1">
                      {categoriesWithAccounts.map((cat, idx) => {
                        const isActive = activeCategory === cat.key;
                        const isFocused = focusedPanel === 'left' && idx === highlightedLeftIdx;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            onClick={() => handleCategoryClick(cat.key, idx)}
                            onMouseEnter={() => setHighlightedLeftIdx(idx)}
                            className={`w-full text-left px-3 py-2.5 rounded-xl text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                              isActive
                                ? 'bg-emerald-600 text-white font-bold shadow-xs'
                                : isFocused
                                ? 'bg-slate-200/80 text-slate-900 font-semibold'
                                : 'text-slate-700 hover:bg-slate-200/50 font-medium'
                            }`}
                          >
                            <span className="truncate">{cat.label}</span>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                                isActive ? 'bg-emerald-500/60 text-white' : 'bg-slate-200 text-slate-600'
                              }`}>
                                {cat.count}
                              </span>
                              <ChevronRight className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Panel: Sub Kategori & Daftar Akun (kosong sebelum kategori dipilih) */}
                  <div
                    ref={rightListRef}
                    onScroll={handleRightScroll}
                    className="col-span-7 sm:col-span-8 h-full overflow-y-auto flex flex-col bg-white"
                  >
                    <div className="px-4 py-2 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 bg-slate-50/90 sticky top-0 z-10">
                      {activeCategoryData ? `Daftar Akun — ${activeCategoryData.label}` : 'Daftar Akun'}
                    </div>

                    {!activeCategoryData ? (
                      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400">
                        <FolderTree className="w-8 h-8 mb-2 text-slate-300" />
                        <p className="text-xs font-semibold text-slate-500">Pilih Kategori Akun</p>
                        <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
                          Klik salah satu kategori di panel sebelah kiri untuk menampilkan Sub Kategori dan Daftar Akun
                        </p>
                      </div>
                    ) : (
                      <div className="p-3 space-y-3">
                        {(() => {
                          let flatIdx = 0;
                          let renderedCount = 0;
                          return activeSubGroups.map(group => {
                            if (renderedCount >= visibleLimit) return null;
                            const remaining = visibleLimit - renderedCount;
                            const sliceItems = group.items.slice(0, remaining);
                            renderedCount += sliceItems.length;

                            return (
                              <div key={group.subName} className="space-y-1">
                                <div className="px-2.5 py-1.5 text-[11px] font-bold text-slate-600 uppercase tracking-wider bg-slate-100 rounded-lg">
                                  {group.subName}
                                </div>
                                <div className="space-y-0.5 pl-1">
                                  {sliceItems.map(acc => {
                                    const currentIdx = flatIdx++;
                                    const isPending = pendingAccount && String(pendingAccount.code) === String(acc.code);
                                    const isHighlighted = focusedPanel === 'right' && currentIdx === highlightedRightIdx;
                                    return (
                                      <button
                                        key={acc.id || acc.code}
                                        type="button"
                                        onClick={() => setPendingAccount(acc)}
                                        onDoubleClick={() => confirmAccount(acc)}
                                        onMouseEnter={() => {
                                          setFocusedPanel('right');
                                          setHighlightedRightIdx(currentIdx);
                                        }}
                                        className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                                          isPending
                                            ? 'bg-emerald-50 text-emerald-900 font-bold border border-emerald-300'
                                            : isHighlighted
                                            ? 'bg-slate-100 text-slate-900'
                                            : 'text-slate-700 hover:bg-slate-50'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="font-mono text-[11px] font-bold text-emerald-700 flex-shrink-0">
                                            {acc.code}
                                          </span>
                                          <span className="truncate">{acc.name}</span>
                                        </div>
                                        {isPending && <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          });
                        })()}
                        {activeFlatAccounts.length > visibleLimit && (
                          <button
                            type="button"
                            onClick={() => setVisibleLimit(prev => prev + 50)}
                            className="w-full py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded-xl transition"
                          >
                            Tampilkan lebih banyak ({activeFlatAccounts.length - visibleLimit} tersisa)...
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Dialog Footer */}
            <div className="flex-shrink-0 px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div className="text-xs text-slate-600 truncate">
                {pendingAccount ? (
                  <span>
                    Dipilih:{' '}
                    <span className="font-mono font-bold text-emerald-700">{pendingAccount.code}</span>
                    {' — '}
                    <span className="font-semibold text-slate-800">{pendingAccount.name}</span>
                  </span>
                ) : (
                  <span className="text-slate-400 italic">Klik akun untuk memilih (atau klik ganda untuk langsung menerapkan)</span>
                )}
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200/70 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!pendingAccount}
                  onClick={() => pendingAccount && confirmAccount(pendingAccount)}
                  className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-xl transition shadow-xs cursor-pointer"
                >
                  Pilih
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="relative w-full select-none">
      {required && (
        <input
          type="text"
          value={value || ''}
          required
          onChange={() => {}}
          className="sr-only"
          tabIndex={-1}
        />
      )}

      {/* Trigger Button */}
      <div
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && setIsOpen(true)}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) {
            e.preventDefault();
            setIsOpen(true);
          }
        }}
        className={`w-full flex items-center justify-between text-left transition cursor-pointer border rounded-lg bg-white px-2.5 py-2 text-xs ${
          disabled
            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
            : isOpen
            ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs'
            : 'border-slate-300 hover:border-slate-400 text-slate-800'
        } ${className}`}
      >
        <div className="flex-1 min-w-0 pr-1 truncate">
          {selectedAccount ? (
            <div className="flex items-center gap-1.5 truncate">
              <span className="font-mono font-bold text-[10px] bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded border border-emerald-200 flex-shrink-0">
                {selectedAccount.code}
              </span>
              <span className="font-semibold text-slate-800 truncate">
                {selectedAccount.name}
              </span>
              <span className="text-[10px] text-slate-400 font-normal truncate hidden sm:inline">
                ({getCoaCategoryLabel(selectedAccount.category)} • {selectedAccount.subCategory || 'Umum'})
              </span>
            </div>
          ) : (
            <span className="text-slate-400 font-normal truncate">{placeholder}</span>
          )}
        </div>

        <div className="flex items-center gap-1 flex-shrink-0 pl-1 text-slate-400">
          {clearable && selectedAccount && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="p-0.5 hover:text-rose-600 rounded hover:bg-slate-100 transition"
              title="Hapus pilihan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-180 text-emerald-600' : ''}`} />
        </div>
      </div>

      {dialogContent}
    </div>
  );
}
