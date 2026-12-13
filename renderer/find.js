// In-terminal search bar backed by @xterm/addon-search.
import { dom, getActivePane } from './state.js';

const statusListeners = new WeakMap();

function searchOptions(incremental) {
  return { caseSensitive: false, regex: false, wholeWord: false, incremental };
}

function ensureStatusListener(pane) {
  if (statusListeners.has(pane)) return;
  const disposable = pane.searchAddon.onDidChangeResults(({ resultIndex, resultCount }) => {
    if (getActivePane() !== pane || dom.findBar.hidden) return;
    dom.findStatus.textContent = resultCount ? `${resultIndex + 1}/${resultCount}` : 'No results';
  });
  statusListeners.set(pane, disposable);
}

export function initFind() {
  document.getElementById('find-next').addEventListener('click', () => findNext(false));
  document.getElementById('find-prev').addEventListener('click', () => findPrevious());
  document.getElementById('find-close').addEventListener('click', () => closeFind());

  dom.findInput.addEventListener('input', () => findNext(true));
  dom.findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) findPrevious();
      else findNext(false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeFind();
    }
  });
}

export function openFind() {
  dom.findBar.hidden = false;
  const pane = getActivePane();
  const selection = pane && !pane.closed ? pane.term.getSelection() : '';
  if (selection && !selection.includes('\n')) dom.findInput.value = selection;
  dom.findInput.focus();
  dom.findInput.select();
}

export function closeFind() {
  dom.findBar.hidden = true;
  dom.findStatus.textContent = '';
  const pane = getActivePane();
  if (pane && !pane.closed) {
    pane.searchAddon.clearDecorations();
    pane.term.focus();
  }
}

export function findNext(incremental = true) {
  const pane = getActivePane();
  if (!pane || pane.closed) return;
  const query = dom.findInput.value;
  if (!query) {
    pane.searchAddon.clearDecorations();
    dom.findStatus.textContent = '';
    return;
  }
  ensureStatusListener(pane);
  const found = pane.searchAddon.findNext(query, searchOptions(incremental));
  if (!found) dom.findStatus.textContent = 'No results';
}

export function findPrevious() {
  const pane = getActivePane();
  if (!pane || pane.closed) return;
  const query = dom.findInput.value;
  if (!query) {
    pane.searchAddon.clearDecorations();
    dom.findStatus.textContent = '';
    return;
  }
  ensureStatusListener(pane);
  const found = pane.searchAddon.findPrevious(query, searchOptions(false));
  if (!found) dom.findStatus.textContent = 'No results';
}
