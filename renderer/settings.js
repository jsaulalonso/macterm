// Settings persistence (main-process store) and the settings panel UI.
import { DEFAULTS, dom, state, sanitizeSettings, clampNumber } from './state.js';
import {
  applyChromeTheme, applyFontToAll, applyThemeToAllPanes,
  applyOptionAsMeta, applyCursorStyle, applyBlur, applyPanePadding,
} from './theme.js';
import { scheduleFitAll } from './terminal.js';

const api = window.terminalAPI;

const themeSelect = document.getElementById('theme-select');
const fontFamilyInput = document.getElementById('font-family');
const fontSizeInput = document.getElementById('font-size');
const fontSizeValue = document.getElementById('font-size-value');
const opacityInput = document.getElementById('opacity');
const opacityValue = document.getElementById('opacity-value');
const blurBackgroundInput = document.getElementById('blur-background');
const paddingInput = document.getElementById('padding');
const paddingValue = document.getElementById('padding-value');
const cursorStyleSelect = document.getElementById('cursor-style');
const copyOnSelectInput = document.getElementById('copy-on-select');
const quitOnLastTabInput = document.getElementById('quit-on-last-tab');
const optionAsMetaInput = document.getElementById('option-as-meta');
const verticalTabsInput = document.getElementById('vertical-tabs');

for (const [key, theme] of Object.entries(THEMES)) {
  const option = document.createElement('option');
  option.value = key;
  option.textContent = theme.label;
  themeSelect.appendChild(option);
}

function readLegacySettings() {
  try {
    const raw = localStorage.getItem('macterm.settings');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function initSettings() {
  let stored = {};
  try {
    stored = await api.getSettings();
  } catch (error) {
    console.error('Failed to load settings:', error);
  }

  const hasStored = stored && typeof stored === 'object' && Object.keys(stored).length > 0;
  const legacy = hasStored ? null : readLegacySettings();
  state.settings = sanitizeSettings(hasStored ? stored : (legacy || {}), DEFAULTS, Object.keys(THEMES));

  // One-time migration from the old localStorage-based settings.
  if (!hasStored && legacy) saveSettings();

  applyAllSettings();
  syncSettingsControls();

  api.onSettingsChanged((next) => {
    state.settings = sanitizeSettings(next, DEFAULTS, Object.keys(THEMES));
    applyAllSettings();
    syncSettingsControls();
  });
}

export function saveSettings() {
  try {
    api.saveSettings(state.settings);
  } catch (error) {
    console.error('Failed to save settings:', error);
  }
}

export function applyAllSettings() {
  applyChromeTheme();
  applyThemeToAllPanes();
  applyFontToAll();
  applyOptionAsMeta();
  applyCursorStyle();
  applyBlur();
  applyPanePadding();
  applyTabLayout();
}

export function applyTabLayout() {
  document.body.classList.toggle('tabs-vertical', state.settings.verticalTabs);
  scheduleFitAll();
}

export function syncSettingsControls() {
  themeSelect.value = state.settings.theme;
  fontFamilyInput.value = state.settings.fontFamily;
  fontSizeInput.value = String(state.settings.fontSize);
  fontSizeValue.textContent = String(state.settings.fontSize);
  opacityInput.value = String(Math.round(state.settings.opacity * 100));
  opacityValue.textContent = String(Math.round(state.settings.opacity * 100));
  blurBackgroundInput.checked = state.settings.blurBackground;
  paddingInput.value = String(state.settings.padding);
  paddingValue.textContent = String(state.settings.padding);
  cursorStyleSelect.value = state.settings.cursorStyle;
  copyOnSelectInput.checked = state.settings.copyOnSelect;
  quitOnLastTabInput.checked = state.settings.quitOnLastTab;
  optionAsMetaInput.checked = state.settings.macOptionIsMeta;
  verticalTabsInput.checked = state.settings.verticalTabs;
}

export function setFontSize(size) {
  state.settings.fontSize = Math.round(clampNumber(size, 9, 28, DEFAULTS.fontSize));
  syncSettingsControls();
  applyFontToAll();
  scheduleFitAll();
  saveSettings();
}

export function toggleSettings(force) {
  const open = typeof force === 'boolean' ? force : dom.settingsPanel.hidden;
  dom.settingsPanel.hidden = !open;
  if (open) syncSettingsControls();
}

export function initSettingsUI() {
  themeSelect.addEventListener('change', () => {
    state.settings.theme = themeSelect.value;
    applyChromeTheme();
    applyThemeToAllPanes();
    saveSettings();
  });

  fontFamilyInput.addEventListener('change', () => {
    state.settings.fontFamily = fontFamilyInput.value.trim() || DEFAULTS.fontFamily;
    applyFontToAll();
    scheduleFitAll();
    saveSettings();
  });

  fontSizeInput.addEventListener('input', () => {
    state.settings.fontSize = clampNumber(fontSizeInput.value, 9, 28, DEFAULTS.fontSize);
    fontSizeValue.textContent = String(state.settings.fontSize);
    applyFontToAll();
    scheduleFitAll();
  });
  // Persist once the slider is released instead of on every tick.
  fontSizeInput.addEventListener('change', saveSettings);

  opacityInput.addEventListener('input', () => {
    state.settings.opacity = clampNumber(Number(opacityInput.value) / 100, 0.1, 1, DEFAULTS.opacity);
    opacityValue.textContent = String(Math.round(state.settings.opacity * 100));
    applyChromeTheme();
    applyThemeToAllPanes();
    applyBlur();
  });
  opacityInput.addEventListener('change', saveSettings);

  // Fill the track up to the thumb (the CSS gradient reads this variable).
  const paintRange = (input) => {
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const value = Number(input.value);
    const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
    input.style.setProperty('--range-progress', `${percent}%`);
  };
  for (const input of [fontSizeInput, opacityInput, paddingInput]) {
    input.addEventListener('input', () => paintRange(input));
    paintRange(input);
  }

  blurBackgroundInput.addEventListener('change', () => {
    state.settings.blurBackground = blurBackgroundInput.checked;
    applyBlur();
    saveSettings();
  });

  paddingInput.addEventListener('input', () => {
    state.settings.padding = clampNumber(paddingInput.value, 0, 32, DEFAULTS.padding);
    paddingValue.textContent = String(state.settings.padding);
    applyPanePadding();
    scheduleFitAll();
  });
  paddingInput.addEventListener('change', saveSettings);

  cursorStyleSelect.addEventListener('change', () => {
    state.settings.cursorStyle = cursorStyleSelect.value;
    applyCursorStyle();
    saveSettings();
  });

  copyOnSelectInput.addEventListener('change', () => {
    state.settings.copyOnSelect = copyOnSelectInput.checked;
    saveSettings();
  });

  quitOnLastTabInput.addEventListener('change', () => {
    state.settings.quitOnLastTab = quitOnLastTabInput.checked;
    saveSettings();
  });

  optionAsMetaInput.addEventListener('change', () => {
    state.settings.macOptionIsMeta = optionAsMetaInput.checked;
    applyOptionAsMeta();
    saveSettings();
  });

  verticalTabsInput.addEventListener('change', () => {
    state.settings.verticalTabs = verticalTabsInput.checked;
    applyTabLayout();
    saveSettings();
  });

  dom.settingsBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleSettings();
  });

  document.getElementById('settings-close').addEventListener('click', () => toggleSettings(false));

  document.addEventListener('click', (event) => {
    if (dom.settingsPanel.hidden) return;
    if (dom.settingsPanel.contains(event.target) || dom.settingsBtn.contains(event.target)) return;
    toggleSettings(false);
  });
}
