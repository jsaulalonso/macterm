// Handles actions sent by the native application menu and context menu.
import { DEFAULTS, state, getActiveTab } from './state.js';
import {
  createTab, closePane, splitActivePane, selectTab,
  clearActivePane, startRenameTab, navigatePane, toggleZoom,
} from './workspace.js';
import { openFind, findNext, findPrevious } from './find.js';
import { setFontSize, toggleSettings } from './settings.js';

const api = window.terminalAPI;

function report(label, error) {
  console.error(`${label}:`, error);
}

export function initMenuActions() {
  api.onMenuAction((action, payload) => {
    switch (action) {
      case 'new-tab':
        createTab().catch((error) => report('Failed to create tab', error));
        break;
      case 'close-pane': {
        const tab = getActiveTab();
        if (tab) closePane(tab.panes.get(tab.activePaneId));
        break;
      }
      case 'split-right':
        splitActivePane('row').catch((error) => report('Failed to split pane', error));
        break;
      case 'split-down':
        splitActivePane('column').catch((error) => report('Failed to split pane', error));
        break;
      case 'settings':
        toggleSettings();
        break;
      case 'find':
        openFind();
        break;
      case 'find-next':
        findNext(false);
        break;
      case 'find-prev':
        findPrevious();
        break;
      case 'clear':
        clearActivePane();
        break;
      case 'font-increase':
        setFontSize(state.settings.fontSize + 1);
        break;
      case 'font-decrease':
        setFontSize(state.settings.fontSize - 1);
        break;
      case 'font-reset':
        setFontSize(DEFAULTS.fontSize);
        break;
      case 'select-tab':
        selectTab(Number(payload));
        break;
      case 'navigate-pane':
        navigatePane(payload);
        break;
      case 'toggle-zoom':
        toggleZoom();
        break;
      case 'rename-tab':
        startRenameTab();
        break;
      default:
        break;
    }
  });
}
