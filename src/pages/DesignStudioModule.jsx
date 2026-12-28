import React, { useState, useEffect } from 'react';
import {
  Palette,
  Eye,
  Check,
  RotateCcw,
  Undo2,
  Sliders,
  Sparkles,
  Sun,
  Moon,
  Monitor,
  Layout,
  Type,
  Square,
  Table2,
  Zap,
  BookmarkPlus,
  Trash2,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle
} from 'lucide-react';
import { useTheme } from '../lib/themeContext';
import { DESIGN_PRESETS, ACCENT_PALETTES } from '../lib/themeService';
import { useAuth } from '../lib/authContext';

function MiniDesignThumbnail({ preset }) {
  const pal = preset.previewPalette;
  const radiusClass =
    preset.defaults.shape === 'square'
      ? 'rounded-sm'
      : preset.defaults.shape === 'pill'
        ? 'rounded-xl'
        : 'rounded-lg';
  const isDark = preset.defaults.themeMode === 'dark';

  return (
    <div
      className={`h-36 w-full overflow-hidden border flex p-2 gap-2 transition-all ${radiusClass}`}
      style={{
        background: preset.tokens.bg,
        borderColor: isDark ? '#334155' : '#cbd5e1'
      }}
    >
      {/* Mini Sidebar */}
      <div
        className={`w-10 flex-shrink-0 flex flex-col gap-1.5 p-1.5 ${radiusClass}`}
        style={{ backgroundColor: pal.sidebar }}
      >
        <div className="h-2.5 w-full rounded-sm opacity-90" style={{ backgroundColor: pal.accent }} />
        <div className="h-1.5 w-4/5 rounded-sm bg-white/30" />
        <div className="h-1.5 w-3/4 rounded-sm bg-white/20" />
        <div className="h-1.5 w-4/5 rounded-sm bg-white/20" />
        <div className="mt-auto h-1.5 w-full rounded-sm bg-white/15" />
      </div>

      {/* Mini Main Area */}
      <div className="flex-1 flex flex-col gap-1.5 min-w-0">
        {/* Mini Topbar */}
        <div
          className={`h-4 px-2 flex items-center justify-between border ${radiusClass}`}
          style={{
            backgroundColor: pal.card,
            borderColor: isDark ? '#334155' : '#e2e8f0'
          }}
        >
          <div className="h-1.5 w-14 rounded-full" style={{ backgroundColor: pal.accent }} />
          <div className="flex gap-1">
            <div className="h-2 w-2 rounded-full" style={{ backgroundColor: pal.accent }} />
            <div className="h-2 w-5 rounded-full" style={{ backgroundColor: pal.secondary }} />
          </div>
        </div>

        {/* Mini KPI Cards */}
        <div className="grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map(idx => (
            <div
              key={idx}
              className={`p-1.5 border ${radiusClass}`}
              style={{
                backgroundColor: pal.card,
                borderColor: isDark ? '#334155' : '#e2e8f0',
                boxShadow: preset.id === 'soft-neumorphism'
                  ? '2px 2px 5px rgba(148,163,184,0.35), -2px -2px 5px rgba(255,255,255,0.8)'
                  : undefined
              }}
            >
              <div className="h-1 w-7 rounded-full mb-1" style={{ backgroundColor: pal.secondary }} />
              <div
                className="h-2 w-10 rounded-sm"
                style={{ backgroundColor: idx === 0 ? pal.accent : (isDark ? '#e2e8f0' : '#334155') }}
              />
            </div>
          ))}
        </div>

        {/* Mini Table / Chart Card */}
        <div
          className={`flex-1 p-1.5 border flex flex-col justify-between ${radiusClass}`}
          style={{
            backgroundColor: pal.card,
            borderColor: isDark ? '#334155' : '#e2e8f0'
          }}
        >
          <div className="flex items-center justify-between">
            <div className="h-1.5 w-16 rounded-full" style={{ backgroundColor: pal.secondary }} />
            <div className="h-2.5 w-8 rounded-full" style={{ backgroundColor: pal.accent }} />
          </div>
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-sm opacity-75" style={{ backgroundColor: pal.secondary }} />
            <div className="h-1.5 w-11/12 rounded-sm opacity-50" style={{ backgroundColor: pal.secondary }} />
            <div className="h-1.5 w-full rounded-sm opacity-75" style={{ backgroundColor: pal.secondary }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DesignStudioModule({ showToast }) {
  const { currentUser } = useAuth();
  const {
    savedPrefs,
    activePrefs,
    activePreset,
    previousPrefs,
    isPreviewing,
    customThemes,
    startPreview,
    startPresetPreview,
    cancelPreview,
    applyPrefs,
    applyPreset,
    revertPrevious,
    resetToDefault,
    saveCustomTheme,
    deleteCustomTheme
  } = useTheme();

  const [subTab, setSubTab] = useState('gallery'); // 'gallery' | 'customize'
  const [draftPrefs, setDraftPrefs] = useState(activePrefs);
  const [customThemeName, setCustomThemeName] = useState('');

  useEffect(() => {
    setDraftPrefs(activePrefs);
  }, [activePrefs]);

  const updateDraft = (patch) => {
    const next = { ...draftPrefs, ...patch };
    setDraftPrefs(next);
  };

  const handleApplyDraft = () => {
    applyPrefs(draftPrefs);
    showToast?.('Personalisasi tampilan berhasil diterapkan untuk akun Anda!', 'success');
  };

  const handlePreviewDraft = () => {
    startPreview(draftPrefs);
    showToast?.('Mode Preview aktif. Anda dapat membuka menu lain untuk melihat hasilnya sebelum menerapkan.', 'info');
  };

  const handleSaveCustomTheme = (e) => {
    e.preventDefault();
    if (!customThemeName.trim()) return;
    saveCustomTheme(customThemeName.trim(), draftPrefs);
    setCustomThemeName('');
    showToast?.('Custom Theme berhasil disimpan!', 'success');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-50 text-indigo-700 rounded-xl border border-indigo-100">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-slate-800">Design Studio — Pengaturan Tampilan &amp; Personalisasi</h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                Aktif: {activePreset.name}
              </span>
              {isPreviewing && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                  Mode Preview
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              10 konsep desain profesional &amp; personalisasi lengkap per pengguna ({currentUser?.fullName || 'Guest'}) — tersimpan otomatis
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setSubTab('gallery')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 ${
                subTab === 'gallery' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> 10 Konsep Desain
            </button>
            <button
              type="button"
              onClick={() => setSubTab('customize')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 ${
                subTab === 'customize' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" /> Personalisasi &amp; Custom
            </button>
          </div>

          {previousPrefs && (
            <button
              type="button"
              onClick={() => {
                revertPrevious();
                showToast?.('Berhasil kembali ke desain sebelumnya.', 'success');
              }}
              className="px-3 py-2 text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-xl flex items-center gap-1.5"
              title="Kembali ke desain sebelumnya"
            >
              <Undo2 className="w-3.5 h-3.5" /> Sebelumnya
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              resetToDefault();
              showToast?.('Tampilan direset ke Modern Minimalist (Default).', 'success');
            }}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-xl flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Default
          </button>
        </div>
      </div>

      {/* Preview Mode Banner */}
      {isPreviewing && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5 text-xs text-amber-900">
            <Eye className="w-4 h-4 text-amber-700 flex-shrink-0" />
            <span>
              <strong>Sedang Preview Desain "{activePreset.name}"</strong> — Perubahan ini belum permanen. Anda bisa meninjau menu lain terlebih dahulu sebelum menerapkan.
            </span>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => {
                cancelPreview();
                showToast?.('Preview dibatalkan, kembali ke desain tersimpan.', 'info');
              }}
              className="px-3.5 py-1.5 text-xs font-bold bg-white border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100"
            >
              Batalkan Preview
            </button>
            <button
              type="button"
              onClick={() => {
                applyPrefs(activePrefs);
                showToast?.(`Desain "${activePreset.name}" diterapkan permanen!`, 'success');
              }}
              className="px-3.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" /> Terapkan Sekarang
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 1: 10 KONSEP DESAIN */}
      {subTab === 'gallery' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {DESIGN_PRESETS.map((preset, index) => {
              const isUsed = savedPrefs.presetId === preset.id && !isPreviewing;
              const isBeingPreviewed = isPreviewing && activePrefs.presetId === preset.id;

              return (
                <div
                  key={preset.id}
                  className={`bg-white rounded-2xl border p-4 flex flex-col justify-between gap-4 transition-all shadow-xs hover:shadow-md ${
                    isUsed
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                      : isBeingPreviewed
                        ? 'border-amber-500 ring-2 ring-amber-500/20'
                        : 'border-slate-200'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            #{String(index + 1).padStart(2, '0')}
                          </span>
                          <h3 className="text-sm font-bold text-slate-900">{preset.name}</h3>
                        </div>
                        <p className="text-[11px] font-medium text-slate-500 mt-0.5">{preset.tagline}</p>
                      </div>

                      {isUsed && (
                        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1 flex-shrink-0">
                          <CheckCircle2 className="w-3 h-3" /> Sedang Digunakan
                        </span>
                      )}
                      {isBeingPreviewed && (
                        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 flex items-center gap-1 flex-shrink-0">
                          <Eye className="w-3 h-3" /> Preview
                        </span>
                      )}
                    </div>

                    {/* Mini Live Preview Thumbnail */}
                    <MiniDesignThumbnail preset={preset} />

                    <p className="text-xs text-slate-600 leading-relaxed">{preset.description}</p>

                    <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        Mode: {preset.defaults.themeMode === 'dark' ? 'Dark' : 'Light'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize">
                        Bentuk: {preset.defaults.shape}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize">
                        Kepadatan: {preset.defaults.density}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        startPresetPreview(preset.id);
                        showToast?.(`Preview desain "${preset.name}" aktif.`, 'info');
                      }}
                      className="flex-1 px-3 py-2 text-xs font-bold border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-xl flex items-center justify-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyPreset(preset.id);
                        showToast?.(`Desain "${preset.name}" berhasil diterapkan!`, 'success');
                      }}
                      disabled={isUsed}
                      className={`flex-1 px-3 py-2 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 ${
                        isUsed
                          ? 'bg-emerald-100 text-emerald-700 cursor-default'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" /> {isUsed ? 'Aktif' : 'Terapkan'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Saved Custom Themes */}
          {customThemes.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-800">Custom Theme Tersimpan ({customThemes.length})</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {customThemes.map(ct => (
                  <div key={ct.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 truncate">{ct.name}</div>
                      <div className="text-[10px] text-slate-500">
                        Base: {DESIGN_PRESETS.find(p => p.id === ct.prefs?.presetId)?.name || 'Custom'} · {ct.prefs?.accentColor}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => startPreview(ct.prefs)}
                        className="px-2.5 py-1 text-[11px] font-bold border border-slate-300 bg-white rounded-lg hover:bg-slate-100"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          applyPrefs(ct.prefs);
                          showToast?.(`Custom theme "${ct.name}" diterapkan.`, 'success');
                        }}
                        className="px-2.5 py-1 text-[11px] font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                      >
                        Pakai
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCustomTheme(ct.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                        title="Hapus Custom Theme"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: PERSONALISASI & CUSTOM THEME */}
      {subTab === 'customize' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Controls Column (2 cols) */}
          <div className="lg:col-span-2 space-y-5">
            {/* 1. Desain Dasar & Tema Utama */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Sun className="w-4 h-4 text-amber-500" /> 1. Tema Utama &amp; Desain Dasar
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Desain Dasar (Preset)</label>
                  <select
                    value={draftPrefs.presetId}
                    onChange={(e) => {
                      const p = DESIGN_PRESETS.find(x => x.id === e.target.value);
                      if (p) updateDraft({ presetId: p.id, themeMode: p.defaults.themeMode });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                  >
                    {DESIGN_PRESETS.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Tema Utama</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Monitor }
                    ].map(m => {
                      const Icon = m.icon;
                      const active = draftPrefs.themeMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => updateDraft({ themeMode: m.id })}
                          className={`py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                            active ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" /> {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Warna Aksen */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Palette className="w-4 h-4 text-indigo-600" /> 2. Warna Aksen Utama
              </h3>
              <div className="flex flex-wrap gap-2.5">
                {Object.entries(ACCENT_PALETTES).map(([key, pal]) => {
                  const active = draftPrefs.accentColor === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => updateDraft({ accentColor: key })}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition ${
                        active ? 'border-slate-900 ring-2 ring-slate-900/15 bg-slate-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full border border-black/10" style={{ backgroundColor: pal.hex }} />
                      {pal.label}
                    </button>
                  );
                })}
                <label className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer ${
                  draftPrefs.accentColor === 'custom' ? 'border-slate-900 ring-2 ring-slate-900/15 bg-slate-50' : 'border-slate-200'
                }`}>
                  <input
                    type="color"
                    value={draftPrefs.customAccentHex || '#059669'}
                    onChange={(e) => updateDraft({ accentColor: 'custom', customAccentHex: e.target.value })}
                    className="w-5 h-5 rounded cursor-pointer border-0 p-0 bg-transparent"
                  />
                  Custom ({draftPrefs.customAccentHex})
                </label>
              </div>
            </div>

            {/* 3-7. Layout, Kepadatan, Bentuk, Font, Ikon, Animasi */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Layout className="w-4 h-4 text-emerald-600" /> 3. Navigasi, Kepadatan, Bentuk, Tipografi &amp; Animasi
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Sidebar Navigasi</label>
                  <select
                    value={draftPrefs.sidebarMode}
                    onChange={(e) => updateDraft({ sidebarMode: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                  >
                    <option value="expanded">Expanded (Penuh)</option>
                    <option value="collapsed">Collapsed (Ringkas)</option>
                    <option value="icon-only">Icon Only (Mini)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Kepadatan Tampilan</label>
                  <select
                    value={draftPrefs.density}
                    onChange={(e) => updateDraft({ density: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                  >
                    <option value="compact">Compact (Padat)</option>
                    <option value="comfortable">Comfortable (Seimbang)</option>
                    <option value="spacious">Spacious (Lega)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5 flex items-center gap-1"><Square className="w-3.5 h-3.5" /> Bentuk Komponen</label>
                  <select
                    value={draftPrefs.shape}
                    onChange={(e) => updateDraft({ shape: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                  >
                    <option value="square">Square (Tegas)</option>
                    <option value="rounded">Slightly Rounded</option>
                    <option value="pill">Fully Rounded</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5 flex items-center gap-1"><Type className="w-3.5 h-3.5" /> Ukuran Font</label>
                  <select
                    value={draftPrefs.fontSize}
                    onChange={(e) => updateDraft({ fontSize: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                  >
                    <option value="small">Small (Kompak)</option>
                    <option value="medium">Medium (Standar)</option>
                    <option value="large">Large (Nyaman Baca)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Gaya Ikon</label>
                  <select
                    value={draftPrefs.iconStyle}
                    onChange={(e) => updateDraft({ iconStyle: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                  >
                    <option value="outline">Outline (Standar)</option>
                    <option value="filled">Filled (Tegas)</option>
                    <option value="duotone">Duotone (Berwarna)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5 flex items-center gap-1"><Zap className="w-3.5 h-3.5" /> Animasi Transisi</label>
                  <select
                    value={draftPrefs.animation}
                    onChange={(e) => updateDraft({ animation: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                  >
                    <option value="off">Off (Cepat Tanpa Animasi)</option>
                    <option value="minimal">Minimal</option>
                    <option value="smooth">Smooth</option>
                  </select>
                </div>
              </div>
            </div>

            {/* 8 & 10. Pengaturan Dashboard Widgets & Tabel */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-800">4. Tampilan Widget Dashboard</h3>
                <div className="space-y-2 text-xs">
                  {[
                    ['kpiCards', 'KPI Cards Utama (Kas, Piutang, Hutang, Pajak)'],
                    ['financialOverview', 'Ringkasan Kinerja Akuntansi (YTD)'],
                    ['chartsAnalytics', 'Analitik & Breakdown Pajak PPh'],
                    ['recentTransactions', 'Pengajuan Pembelian Terbaru'],
                    ['receivablesPayables', 'Panel Hutang & Tagihan Vendor']
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftPrefs.dashboardWidgets?.[key] !== false}
                        onChange={(e) =>
                          updateDraft({
                            dashboardWidgets: {
                              ...draftPrefs.dashboardWidgets,
                              [key]: e.target.checked
                            }
                          })
                        }
                        className="rounded"
                      />
                      <span className="font-medium text-slate-700">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <Table2 className="w-4 h-4 text-blue-600" /> 5. Pengaturan Tabel Transaksi
                </h3>
                <div className="space-y-2 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Kerapatan Baris Tabel</label>
                    <select
                      value={draftPrefs.tableSettings?.rowDensity || 'comfortable'}
                      onChange={(e) =>
                        updateDraft({
                          tableSettings: { ...draftPrefs.tableSettings, rowDensity: e.target.value }
                        })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                    >
                      <option value="compact">Compact Row (Lebih Banyak Baris)</option>
                      <option value="comfortable">Comfortable Row (Lega)</option>
                    </select>
                  </div>
                  {[
                    ['striped', 'Striped Table (Warna Baris Selang-Seling)'],
                    ['hoverHighlight', 'Highlight on Hover (Sorot Baris Saat Kursor Lewat)'],
                    ['stickyHeader', 'Sticky Header (Bekukan Header Tabel Saat Scroll)']
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draftPrefs.tableSettings?.[key])}
                        onChange={(e) =>
                          updateDraft({
                            tableSettings: { ...draftPrefs.tableSettings, [key]: e.target.checked }
                          })
                        }
                        className="rounded"
                      />
                      <span className="font-medium text-slate-700">{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Live Preview & Save Column */}
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 sticky top-24">
              <h3 className="text-sm font-bold text-slate-800">Simulasi Komponen &amp; Status</h3>
              <p className="text-[11px] text-slate-500">
                Status transaksi selalu mempertahankan warna &amp; ikon semantik agar mudah dikenali di semua tema.
              </p>

              {/* Semantic Status Badges */}
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-700 inline-flex items-center gap-1"><Clock className="w-3 h-3" /> Draft</span>
                <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-800 inline-flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Menunggu Persetujuan</span>
                <span className="px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Disetujui / Lunas</span>
                <span className="px-2 py-1 rounded-full bg-orange-100 text-orange-800 inline-flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Belum Lunas</span>
                <span className="px-2 py-1 rounded-full bg-rose-100 text-rose-800 inline-flex items-center gap-1"><XCircle className="w-3 h-3" /> Ditolak / Jatuh Tempo</span>
              </div>

              {/* Action buttons */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handlePreviewDraft}
                  className="w-full py-2.5 px-4 border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Eye className="w-4 h-4" /> Preview Kombinasi Ini
                </button>
                <button
                  type="button"
                  onClick={handleApplyDraft}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" /> Terapkan Personalisasi
                </button>
              </div>

              {/* Save Custom Theme */}
              <form onSubmit={handleSaveCustomTheme} className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-bold text-slate-700">Simpan Sebagai Custom Theme</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customThemeName}
                    onChange={(e) => setCustomThemeName(e.target.value)}
                    placeholder="Contoh: Tema Audit Malam..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                  <button
                    type="submit"
                    disabled={!customThemeName.trim()}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold flex items-center gap-1 disabled:opacity-40"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" /> Simpan
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

