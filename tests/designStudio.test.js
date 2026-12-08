import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESIGN_PRESETS,
  ACCENT_PALETTES,
  DEFAULT_PREFERENCES,
  buildPreferencesFromPreset,
  loadUserThemePreferences,
  saveUserThemePreferences,
  loadPreviousThemePreferences,
  saveCustomThemeItem,
  deleteCustomThemeItem
} from '../src/lib/themeService.js';

// Mock localStorage for Node.js environment
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

test('Design Studio: 10 konsep desain tersedia & memiliki identitas visual unik', () => {
  assert.equal(DESIGN_PRESETS.length, 10);
  const ids = new Set(DESIGN_PRESETS.map(p => p.id));
  assert.equal(ids.size, 10);

  const expectedIds = [
    'modern-minimalist',
    'corporate-professional',
    'glassmorphism',
    'soft-colorful',
    'dark-executive',
    'data-focus',
    'modern-fintech',
    'compact-productivity',
    'soft-neumorphism',
    'premium-executive'
  ];
  for (const id of expectedIds) {
    const preset = DESIGN_PRESETS.find(p => p.id === id);
    assert.ok(preset, `Preset ${id} harus tersedia`);
    assert.ok(preset.tokens.bg && preset.tokens.surface && preset.tokens.sidebarBg);
    assert.ok(preset.previewPalette.accent);
  }
  assert.ok(Object.keys(ACCENT_PALETTES).length >= 8);
});

test('Design Studio: Preferensi tersimpan terpisah per User ID & mendukung Undo + Custom Theme', () => {
  localStorage.clear();

  const userAPrefs = buildPreferencesFromPreset('dark-executive', 'user-a');
  const userBPrefs = buildPreferencesFromPreset('glassmorphism', 'user-b');

  saveUserThemePreferences('user-a', userAPrefs, DEFAULT_PREFERENCES);
  saveUserThemePreferences('user-b', userBPrefs, DEFAULT_PREFERENCES);

  const loadedA = loadUserThemePreferences('user-a');
  const loadedB = loadUserThemePreferences('user-b');
  const loadedPrevA = loadPreviousThemePreferences('user-a');

  assert.equal(loadedA.presetId, 'dark-executive');
  assert.equal(loadedA.themeMode, 'dark');
  assert.equal(loadedB.presetId, 'glassmorphism');
  assert.equal(loadedB.shape, 'pill');
  assert.equal(loadedPrevA.presetId, 'modern-minimalist');

  // Custom theme save & delete per user
  const listAfterSave = saveCustomThemeItem('user-a', 'Audit Malam', {
    ...loadedA,
    accentColor: 'gold',
    fontSize: 'large'
  });
  assert.equal(listAfterSave.length, 1);
  assert.equal(listAfterSave[0].name, 'Audit Malam');
  assert.equal(loadUserThemePreferences('user-b').presetId, 'glassmorphism');

  const listAfterDelete = deleteCustomThemeItem('user-a', listAfterSave[0].id);
  assert.equal(listAfterDelete.length, 0);
});

