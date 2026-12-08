import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './authContext';
import {
  DEFAULT_PREFERENCES,
  DESIGN_PRESETS,
  loadUserThemePreferences,
  saveUserThemePreferences,
  loadPreviousThemePreferences,
  loadCustomThemes,
  saveCustomThemeItem,
  deleteCustomThemeItem,
  buildPreferencesFromPreset,
  applyDesignToDocument
} from './themeService';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id || 'guest';

  const [savedPrefs, setSavedPrefs] = useState(() => loadUserThemePreferences(userId));
  const [previewPrefs, setPreviewPrefs] = useState(null);
  const [previousPrefs, setPreviousPrefs] = useState(() => loadPreviousThemePreferences(userId));
  const [customThemes, setCustomThemes] = useState(() => loadCustomThemes(userId));

  // Muat ulang preferensi ketika user login / ganti user / logout
  useEffect(() => {
    const loaded = loadUserThemePreferences(userId);
    setSavedPrefs(loaded);
    setPreviewPrefs(null);
    setPreviousPrefs(loadPreviousThemePreferences(userId));
    setCustomThemes(loadCustomThemes(userId));
  }, [userId]);

  const activePrefs = previewPrefs || savedPrefs;
  const isPreviewing = Boolean(previewPrefs);

  // Terapkan CSS tokens ke document setiap activePrefs berubah atau system dark mode berubah
  useEffect(() => {
    applyDesignToDocument(activePrefs);
    if (activePrefs.themeMode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => applyDesignToDocument(activePrefs);
      mq.addEventListener?.('change', handler);
      return () => mq.removeEventListener?.('change', handler);
    }
  }, [activePrefs]);

  const startPreview = useCallback((prefs) => {
    setPreviewPrefs(prefs);
  }, []);

  const startPresetPreview = useCallback((presetId) => {
    setPreviewPrefs(buildPreferencesFromPreset(presetId, userId));
  }, [userId]);

  const cancelPreview = useCallback(() => {
    setPreviewPrefs(null);
  }, []);

  const applyPrefs = useCallback((nextPrefs) => {
    const saved = saveUserThemePreferences(userId, nextPrefs, savedPrefs);
    setPreviousPrefs(savedPrefs);
    setSavedPrefs(saved);
    setPreviewPrefs(null);
    return saved;
  }, [userId, savedPrefs]);

  const applyPreset = useCallback((presetId) => {
    const next = buildPreferencesFromPreset(presetId, userId);
    return applyPrefs(next);
  }, [userId, applyPrefs]);

  const revertPrevious = useCallback(() => {
    if (!previousPrefs) return null;
    const restored = saveUserThemePreferences(userId, previousPrefs, savedPrefs);
    setPreviousPrefs(savedPrefs);
    setSavedPrefs(restored);
    setPreviewPrefs(null);
    return restored;
  }, [userId, previousPrefs, savedPrefs]);

  const resetToDefault = useCallback(() => {
    const def = { ...DEFAULT_PREFERENCES, userId, updatedAt: new Date().toISOString() };
    return applyPrefs(def);
  }, [userId, applyPrefs]);

  const saveCustomTheme = useCallback((name, prefsToSave) => {
    const nextList = saveCustomThemeItem(userId, name, prefsToSave || activePrefs);
    setCustomThemes(nextList);
    return nextList;
  }, [userId, activePrefs]);

  const deleteCustomTheme = useCallback((id) => {
    const nextList = deleteCustomThemeItem(userId, id);
    setCustomThemes(nextList);
    return nextList;
  }, [userId]);

  const activePreset = DESIGN_PRESETS.find(p => p.id === activePrefs.presetId) || DESIGN_PRESETS[0];

  return (
    <ThemeContext.Provider
      value={{
        savedPrefs,
        previewPrefs,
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
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme harus digunakan di dalam ThemeProvider');
  }
  return ctx;
}

