/**
 * Design Studio & Theme Token Engine
 * 10 Konsep Desain UI/UX + 10 Dimensi Personalisasi per User ID.
 * Tidak mengubah logika bisnis, akuntansi, maupun struktur transaksi.
 */

export const ACCENT_PALETTES = {
  emerald: { label: 'Emerald', hex: '#059669', hover: '#047857', soft: '#ecfdf5', text: '#065f46' },
  blue:    { label: 'Blue',    hex: '#2563eb', hover: '#1d4ed8', soft: '#eff6ff', text: '#1e40af' },
  navy:    { label: 'Navy',    hex: '#1e3a8a', hover: '#172554', soft: '#eef2ff', text: '#1e3a8a' },
  purple:  { label: 'Purple',  hex: '#7c3aed', hover: '#6d28d9', soft: '#f5f3ff', text: '#5b21b6' },
  orange:  { label: 'Orange',  hex: '#ea580c', hover: '#c2410c', soft: '#fff7ed', text: '#9a3412' },
  red:     { label: 'Red',     hex: '#dc2626', hover: '#b91c1c', soft: '#fef2f2', text: '#991b1b' },
  teal:    { label: 'Teal',    hex: '#0d9488', hover: '#0f766e', soft: '#f0fdfa', text: '#115e59' },
  gold:    { label: 'Gold',    hex: '#d97706', hover: '#b45309', soft: '#fffbeb', text: '#92400e' }
};

export const DESIGN_PRESETS = [
  {
    id: 'modern-minimalist',
    name: 'Modern Minimalist',
    tagline: 'Bersih, sederhana, elegan & nyaman untuk operasional harian',
    description: 'Latar belakang putih bersih, garis pemisah tipis, whitespace lega, dan aksen emerald yang tenang.',
    defaults: {
      themeMode: 'light',
      accentColor: 'emerald',
      density: 'comfortable',
      shape: 'rounded',
      fontSize: 'medium',
      iconStyle: 'outline',
      animation: 'minimal',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: false, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#f8fafc',
      surface: '#ffffff',
      surfaceAlt: '#f8fafc',
      text: '#0f172a',
      textMuted: '#64748b',
      border: '#e2e8f0',
      sidebarBg: '#0f172a',
      sidebarText: '#cbd5e1',
      sidebarBorder: '#1e293b',
      topbarBg: '#ffffff',
      cardShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#f8fafc', sidebar: '#0f172a', card: '#ffffff', accent: '#059669', secondary: '#e2e8f0' }
  },
  {
    id: 'corporate-professional',
    name: 'Corporate Professional',
    tagline: 'Formal, tegas & terstruktur ala sistem perbankan enterprise',
    description: 'Dominasi navy formal, abu-abu korporat, header tabel tegas, dan bentuk komponen konsisten.',
    defaults: {
      themeMode: 'light',
      accentColor: 'navy',
      density: 'comfortable',
      shape: 'square',
      fontSize: 'medium',
      iconStyle: 'outline',
      animation: 'minimal',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: true, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#eef2f6',
      surface: '#ffffff',
      surfaceAlt: '#f1f5f9',
      text: '#0f172a',
      textMuted: '#475569',
      border: '#cbd5e1',
      sidebarBg: '#0b1d3a',
      sidebarText: '#cbd5e1',
      sidebarBorder: '#172e54',
      topbarBg: '#ffffff',
      cardShadow: '0 1px 3px rgba(11, 29, 58, 0.08)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#eef2f6', sidebar: '#0b1d3a', card: '#ffffff', accent: '#1e3a8a', secondary: '#cbd5e1' }
  },
  {
    id: 'glassmorphism',
    name: 'Glassmorphism',
    tagline: 'Modern, futuristik dengan efek kaca buram yang terukur',
    description: 'Latar gradasi lembut dengan kartu semi-transparan, efek blur seimbang, dan kontras teks terjaga.',
    defaults: {
      themeMode: 'light',
      accentColor: 'blue',
      density: 'comfortable',
      shape: 'pill',
      fontSize: 'medium',
      iconStyle: 'duotone',
      animation: 'smooth',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: false, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: 'linear-gradient(135deg, #e0f2fe 0%, #ede9fe 50%, #ecfeff 100%)',
      surface: 'rgba(255, 255, 255, 0.78)',
      surfaceAlt: 'rgba(248, 250, 252, 0.72)',
      text: '#0f172a',
      textMuted: '#475569',
      border: 'rgba(255, 255, 255, 0.65)',
      sidebarBg: 'rgba(15, 23, 42, 0.88)',
      sidebarText: '#e2e8f0',
      sidebarBorder: 'rgba(255, 255, 255, 0.12)',
      topbarBg: 'rgba(255, 255, 255, 0.78)',
      cardShadow: '0 8px 28px rgba(37, 99, 235, 0.08)',
      backdropBlur: '12px',
      surfaceOpacity: '0.82'
    },
    previewPalette: { bg: '#e0f2fe', sidebar: '#1e293b', card: '#ffffffcc', accent: '#2563eb', secondary: '#c7d2fe' }
  },
  {
    id: 'soft-colorful',
    name: 'Soft Colorful',
    tagline: 'Ramah, pastel lembut, dinamis namun tetap profesional',
    description: 'Sentuhan warna pastel lembut pada kartu ringkasan dan ikon agar aktivitas pembukuan terasa ringan.',
    defaults: {
      themeMode: 'light',
      accentColor: 'teal',
      density: 'comfortable',
      shape: 'rounded',
      fontSize: 'medium',
      iconStyle: 'duotone',
      animation: 'smooth',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: true, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#f5f7fb',
      surface: '#ffffff',
      surfaceAlt: '#f0fdfa',
      text: '#1e293b',
      textMuted: '#64748b',
      border: '#dbeafe',
      sidebarBg: '#132a3e',
      sidebarText: '#cbd5e1',
      sidebarBorder: '#1e3a52',
      topbarBg: '#ffffff',
      cardShadow: '0 4px 14px rgba(13, 148, 136, 0.06)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#f5f7fb', sidebar: '#132a3e', card: '#ffffff', accent: '#0d9488', secondary: '#bae6fd' }
  },
  {
    id: 'dark-executive',
    name: 'Dark Executive',
    tagline: 'Mode gelap eksklusif, kontras tinggi & nyaman di malam hari',
    description: 'Latar charcoal gelap dengan kartu terangkat, teks kontras tinggi, serta aksen emerald yang elegan.',
    defaults: {
      themeMode: 'dark',
      accentColor: 'emerald',
      density: 'comfortable',
      shape: 'rounded',
      fontSize: 'medium',
      iconStyle: 'outline',
      animation: 'minimal',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: true, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#0b1120',
      surface: '#111827',
      surfaceAlt: '#1e293b',
      text: '#f1f5f9',
      textMuted: '#94a3b8',
      border: '#1f2937',
      sidebarBg: '#070b14',
      sidebarText: '#cbd5e1',
      sidebarBorder: '#1e293b',
      topbarBg: '#111827',
      cardShadow: '0 4px 18px rgba(0, 0, 0, 0.4)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#0b1120', sidebar: '#070b14', card: '#111827', accent: '#10b981', secondary: '#1f2937' }
  },
  {
    id: 'data-focus',
    name: 'Data Focus / Analytical',
    tagline: 'Mengutamakan angka, akurasi tabel & hierarki analisis laporan',
    description: 'Tipografi angka tabular tajam, garis grid jelas, dan struktur padat untuk laporan keuangan & rasio.',
    defaults: {
      themeMode: 'light',
      accentColor: 'blue',
      density: 'compact',
      shape: 'square',
      fontSize: 'small',
      iconStyle: 'outline',
      animation: 'off',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'compact', striped: true, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#f1f5f9',
      surface: '#ffffff',
      surfaceAlt: '#f8fafc',
      text: '#0f172a',
      textMuted: '#475569',
      border: '#cbd5e1',
      sidebarBg: '#1e293b',
      sidebarText: '#cbd5e1',
      sidebarBorder: '#334155',
      topbarBg: '#ffffff',
      cardShadow: 'none',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#f1f5f9', sidebar: '#1e293b', card: '#ffffff', accent: '#2563eb', secondary: '#94a3b8' }
  },
  {
    id: 'modern-fintech',
    name: 'Modern Fintech',
    tagline: 'Dinamis, interaktif & cepat seperti platform fintech masa kini',
    description: 'Kartu saldo dinamis, sudut membulat modern, transisi halus, dan warna teal-emerald berenergi.',
    defaults: {
      themeMode: 'light',
      accentColor: 'purple',
      density: 'comfortable',
      shape: 'pill',
      fontSize: 'medium',
      iconStyle: 'filled',
      animation: 'smooth',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: false, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#f6f5ff',
      surface: '#ffffff',
      surfaceAlt: '#faf5ff',
      text: '#1e1b4b',
      textMuted: '#64748b',
      border: '#e9d5ff',
      sidebarBg: '#1e1b4b',
      sidebarText: '#e0e7ff',
      sidebarBorder: '#312e81',
      topbarBg: '#ffffff',
      cardShadow: '0 6px 20px rgba(124, 58, 237, 0.08)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#f6f5ff', sidebar: '#1e1b4b', card: '#ffffff', accent: '#7c3aed', secondary: '#ddd6fe' }
  },
  {
    id: 'compact-productivity',
    name: 'Compact Productivity',
    tagline: 'Padat & efisien untuk input ribuan transaksi setiap hari',
    description: 'Sidebar ringkas, baris tabel lebih rapat agar lebih banyak data tampil sekaligus tanpa scroll berlebih.',
    defaults: {
      themeMode: 'light',
      accentColor: 'emerald',
      density: 'compact',
      shape: 'square',
      fontSize: 'small',
      iconStyle: 'outline',
      animation: 'off',
      sidebarMode: 'collapsed',
      tableSettings: { rowDensity: 'compact', striped: true, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#f3f4f6',
      surface: '#ffffff',
      surfaceAlt: '#f9fafb',
      text: '#111827',
      textMuted: '#4b5563',
      border: '#d1d5db',
      sidebarBg: '#111827',
      sidebarText: '#d1d5db',
      sidebarBorder: '#1f2937',
      topbarBg: '#ffffff',
      cardShadow: '0 1px 2px rgba(0,0,0,0.05)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#f3f4f6', sidebar: '#111827', card: '#ffffff', accent: '#059669', secondary: '#d1d5db' }
  },
  {
    id: 'soft-neumorphism',
    name: 'Soft Neumorphism',
    tagline: 'Permukaan lembut dengan kedalaman visual yang modern',
    description: 'Kartu menyatu halus dengan latar netral melalui bayangan dua arah yang lembut dan tetap kontras.',
    defaults: {
      themeMode: 'light',
      accentColor: 'blue',
      density: 'spacious',
      shape: 'pill',
      fontSize: 'medium',
      iconStyle: 'duotone',
      animation: 'smooth',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: false, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#e9eef4',
      surface: '#eef2f7',
      surfaceAlt: '#e3e8ef',
      text: '#1e293b',
      textMuted: '#475569',
      border: '#d6dee8',
      sidebarBg: '#1e293b',
      sidebarText: '#e2e8f0',
      sidebarBorder: '#334155',
      topbarBg: '#eef2f7',
      cardShadow: '6px 6px 14px rgba(148, 163, 184, 0.28), -6px -6px 14px rgba(255, 255, 255, 0.85)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#e9eef4', sidebar: '#1e293b', card: '#eef2f7', accent: '#2563eb', secondary: '#cbd5e1' }
  },
  {
    id: 'premium-executive',
    name: 'Premium Executive Dashboard',
    tagline: 'Mewah, berwibawa dengan kombinasi charcoal, navy & gold',
    description: 'Dirancang untuk Direksi & CFO: kartu KPI eksklusif dengan aksen emas hangat di atas fondasi charcoal-navy.',
    defaults: {
      themeMode: 'dark',
      accentColor: 'gold',
      density: 'spacious',
      shape: 'rounded',
      fontSize: 'medium',
      iconStyle: 'filled',
      animation: 'smooth',
      sidebarMode: 'expanded',
      tableSettings: { rowDensity: 'comfortable', striped: false, hoverHighlight: true, stickyHeader: true }
    },
    tokens: {
      bg: '#0f172a',
      surface: '#162033',
      surfaceAlt: '#1e293b',
      text: '#f8fafc',
      textMuted: '#94a3b8',
      border: '#293548',
      sidebarBg: '#090f1d',
      sidebarText: '#cbd5e1',
      sidebarBorder: '#1e293b',
      topbarBg: '#111a2e',
      cardShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
      backdropBlur: '0px',
      surfaceOpacity: '1'
    },
    previewPalette: { bg: '#0f172a', sidebar: '#090f1d', card: '#162033', accent: '#d97706', secondary: '#334155' }
  }
];

export const DEFAULT_PREFERENCES = {
  presetId: 'modern-minimalist',
  themeMode: 'light', // 'light' | 'dark' | 'system'
  accentColor: 'emerald', // key of ACCENT_PALETTES or 'custom'
  customAccentHex: '#059669',
  sidebarMode: 'expanded', // 'expanded' | 'collapsed' | 'icon-only'
  density: 'comfortable', // 'compact' | 'comfortable' | 'spacious'
  shape: 'rounded', // 'square' | 'rounded' | 'pill'
  fontSize: 'medium', // 'small' | 'medium' | 'large'
  iconStyle: 'outline', // 'outline' | 'filled' | 'duotone'
  animation: 'minimal', // 'off' | 'minimal' | 'smooth'
  dashboardWidgets: {
    kpiCards: true,
    financialOverview: true,
    chartsAnalytics: true,
    recentTransactions: true,
    receivablesPayables: true
  },
  tableSettings: {
    rowDensity: 'comfortable', // 'compact' | 'comfortable'
    striped: false,
    hoverHighlight: true,
    stickyHeader: true
  },
  updatedAt: null
};

export function buildPreferencesFromPreset(presetId, currentUserId = null) {
  const preset = DESIGN_PRESETS.find(p => p.id === presetId) || DESIGN_PRESETS[0];
  return {
    ...DEFAULT_PREFERENCES,
    presetId: preset.id,
    ...preset.defaults,
    tableSettings: {
      ...DEFAULT_PREFERENCES.tableSettings,
      ...(preset.defaults.tableSettings || {})
    },
    dashboardWidgets: {
      ...DEFAULT_PREFERENCES.dashboardWidgets
    },
    userId: currentUserId || 'guest',
    updatedAt: new Date().toISOString()
  };
}

function getStorageKey(userId) {
  return `erp_design_prefs_${userId || 'guest'}`;
}

function getPrevStorageKey(userId) {
  return `erp_design_prefs_prev_${userId || 'guest'}`;
}

function getCustomThemesKey(userId) {
  return `erp_design_custom_themes_${userId || 'guest'}`;
}

export function loadUserThemePreferences(userId) {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      dashboardWidgets: {
        ...DEFAULT_PREFERENCES.dashboardWidgets,
        ...(parsed.dashboardWidgets || {})
      },
      tableSettings: {
        ...DEFAULT_PREFERENCES.tableSettings,
        ...(parsed.tableSettings || {})
      }
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveUserThemePreferences(userId, prefs, previousPrefs = null) {
  try {
    if (previousPrefs) {
      localStorage.setItem(getPrevStorageKey(userId), JSON.stringify(previousPrefs));
    }
    const toSave = { ...prefs, userId: userId || 'guest', updatedAt: new Date().toISOString() };
    localStorage.setItem(getStorageKey(userId), JSON.stringify(toSave));
    return toSave;
  } catch (err) {
    console.warn('Gagal menyimpan preferensi tema:', err);
    return prefs;
  }
}

export function loadPreviousThemePreferences(userId) {
  try {
    const raw = localStorage.getItem(getPrevStorageKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadCustomThemes(userId) {
  try {
    const raw = localStorage.getItem(getCustomThemesKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomThemeItem(userId, name, prefs) {
  const list = loadCustomThemes(userId);
  const item = {
    id: `ct-${Date.now()}`,
    name: String(name || 'Custom Theme').trim(),
    prefs: { ...prefs },
    createdAt: new Date().toISOString()
  };
  const next = [item, ...list.slice(0, 11)];
  localStorage.setItem(getCustomThemesKey(userId), JSON.stringify(next));
  return next;
}

export function deleteCustomThemeItem(userId, id) {
  const list = loadCustomThemes(userId).filter(t => t.id !== id);
  localStorage.setItem(getCustomThemesKey(userId), JSON.stringify(list));
  return list;
}

function darkenHex(hex, factor = 0.16) {
  const clean = String(hex || '#059669').replace('#', '');
  if (clean.length !== 6) return '#047857';
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - factor)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - factor)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - factor)));
  return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

export function resolveEffectiveMode(themeMode) {
  if (themeMode === 'dark') return 'dark';
  if (themeMode === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

/**
 * Terapkan seluruh design token ke document.documentElement (:root).
 */
export function applyDesignToDocument(prefs = DEFAULT_PREFERENCES) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const preset = DESIGN_PRESETS.find(p => p.id === prefs.presetId) || DESIGN_PRESETS[0];
  const effectiveMode = resolveEffectiveMode(prefs.themeMode || preset.defaults.themeMode);

  // Tentukan token warna berdasarkan preset + override dark/light
  const darkTokens = DESIGN_PRESETS.find(p => p.id === 'dark-executive').tokens;
  const useDarkOverrides = effectiveMode === 'dark' && preset.defaults.themeMode !== 'dark';
  const tokens = useDarkOverrides
    ? { ...preset.tokens, ...darkTokens }
    : (effectiveMode === 'light' && preset.defaults.themeMode === 'dark'
      ? DESIGN_PRESETS[0].tokens
      : preset.tokens);

  // Accent palette
  const accent = prefs.accentColor === 'custom'
    ? {
        hex: prefs.customAccentHex || '#059669',
        hover: darkenHex(prefs.customAccentHex || '#059669', 0.15),
        soft: effectiveMode === 'dark' ? 'rgba(16, 185, 129, 0.16)' : '#ecfdf5',
        text: prefs.customAccentHex || '#059669'
      }
    : (ACCENT_PALETTES[prefs.accentColor] || ACCENT_PALETTES.emerald);

  // Shape radius
  const shapeMap = {
    square: { radius: '0.375rem', btnRadius: '0.25rem' },
    rounded: { radius: '0.875rem', btnRadius: '0.625rem' },
    pill: { radius: '1.25rem', btnRadius: '9999px' }
  };
  const shapeVal = shapeMap[prefs.shape] || shapeMap.rounded;

  // Font scale
  const fontScaleMap = { small: '14px', medium: '15.5px', large: '17px' };
  const fontScale = fontScaleMap[prefs.fontSize] || '15.5px';

  // Density
  const densityPadMap = { compact: '0.75rem', comfortable: '1.25rem', spacious: '1.65rem' };
  const tablePadMap = { compact: '0.45rem', comfortable: '0.75rem' };

  root.setAttribute('data-erp-preset', preset.id);
  root.setAttribute('data-erp-mode', effectiveMode);
  root.setAttribute('data-erp-density', prefs.density || 'comfortable');
  root.setAttribute('data-erp-shape', prefs.shape || 'rounded');
  root.setAttribute('data-erp-animation', prefs.animation || 'minimal');
  root.setAttribute('data-erp-icon-style', prefs.iconStyle || 'outline');
  root.setAttribute('data-erp-table-striped', prefs.tableSettings?.striped ? 'true' : 'false');
  root.setAttribute('data-erp-table-hover', prefs.tableSettings?.hoverHighlight !== false ? 'true' : 'false');
  root.setAttribute('data-erp-table-sticky', prefs.tableSettings?.stickyHeader !== false ? 'true' : 'false');

  root.style.setProperty('--erp-bg', tokens.bg);
  root.style.setProperty('--erp-surface', tokens.surface);
  root.style.setProperty('--erp-surface-alt', tokens.surfaceAlt);
  root.style.setProperty('--erp-text', tokens.text);
  root.style.setProperty('--erp-text-muted', tokens.textMuted);
  root.style.setProperty('--erp-border', tokens.border);
  root.style.setProperty('--erp-sidebar-bg', tokens.sidebarBg);
  root.style.setProperty('--erp-sidebar-text', tokens.sidebarText);
  root.style.setProperty('--erp-sidebar-border', tokens.sidebarBorder);
  root.style.setProperty('--erp-topbar-bg', tokens.topbarBg);
  root.style.setProperty('--erp-card-shadow', tokens.cardShadow);
  root.style.setProperty('--erp-backdrop-blur', tokens.backdropBlur);
  root.style.setProperty('--erp-accent', accent.hex);
  root.style.setProperty('--erp-accent-hover', accent.hover);
  root.style.setProperty('--erp-accent-soft', effectiveMode === 'dark' ? `${accent.hex}24` : accent.soft);
  root.style.setProperty('--erp-radius', shapeVal.radius);
  root.style.setProperty('--erp-btn-radius', shapeVal.btnRadius);
  root.style.setProperty('--erp-card-pad', densityPadMap[prefs.density] || '1.25rem');
  root.style.setProperty('--erp-table-pad-y', tablePadMap[prefs.tableSettings?.rowDensity] || '0.75rem');
  root.style.fontSize = fontScale;
}

