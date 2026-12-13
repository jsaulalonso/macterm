// Renderer entry point.
import { dom, state } from './state.js';
import { initSettings, initSettingsUI, toggleSettings } from './settings.js';
import { initWorkspace, createTab } from './workspace.js';
import { initFind, closeFind } from './find.js';
import { initMenuActions } from './menu.js';

async function boot() {
  if (!window.terminalAPI) {
    document.body.textContent = 'macterm failed to load the preload API.';
    return;
  }

  await initSettings();
  initSettingsUI();
  initFind();
  initMenuActions();
  initWorkspace();

  await createTab();
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!dom.findBar.hidden) {
    event.stopPropagation();
    closeFind();
    return;
  }
  if (!dom.settingsPanel.hidden) {
    event.stopPropagation();
    toggleSettings(false);
  }
});

window.addEventListener('beforeunload', () => {
  for (const tab of state.tabs.values()) {
    for (const pane of tab.panes.values()) {
      if (!pane.closed && pane.ptyId) window.terminalAPI.killPty(pane.ptyId);
    }
  }
});

document.getElementById('new-tab').addEventListener('click', () => {
  createTab().catch((error) => console.error('Failed to create tab:', error));
});

boot().catch((error) => {
  console.error('Failed to start macterm:', error);
  document.body.textContent = `macterm failed to start: ${error.message}`;
});
