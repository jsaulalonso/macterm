// Tabs, pane layout and PTY lifecycle.
import {
  state, dom, getActiveTab,
  replaceLeaf, removeLeaf, firstLeaf,
} from './state.js';
import {
  createPane, destroyPane, fitTabPanes, scheduleFitAll,
  startPtyForPane, queuePaneData, flushPaneWrites,
} from './terminal.js';

const api = window.terminalAPI;
let draggedTabId = null;

export function initWorkspace() {
  api.onPtyData((ptyId, data) => {
    const pane = state.ptyToPane.get(ptyId);
    if (pane && !pane.closed && typeof data === 'string') queuePaneData(pane, data);
  });

  api.onPtyExit((ptyId, exitCode) => {
    const pane = state.ptyToPane.get(ptyId);
    if (!pane || pane.closed) return;
    state.ptyToPane.delete(ptyId);
    pane.ptyId = null;

    const code = typeof exitCode === 'number' ? exitCode : 0;
    const note = code === 0
      ? '\r\n\x1b[90m[process exited]\x1b[0m\r\n'
      : `\r\n\x1b[31m[process exited with code ${code}]\x1b[0m\r\n`;

    // Let pending output drain before disposing the terminal.
    flushPaneWrites(pane);
    try {
      pane.term.write(note, () => closePane(pane));
    } catch {
      closePane(pane);
    }
  });

  // Horizontal wheel scrolls the tab strip when it overflows.
  dom.tabs.addEventListener('wheel', (event) => {
    if (document.body.classList.contains('tabs-vertical')) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    dom.tabs.scrollLeft += event.deltaY;
    event.preventDefault();
  }, { passive: false });

  window.addEventListener('resize', () => scheduleFitAll());
}

/* ---------- Layout tree ---------- */

function buildLayoutNode(tab, node) {
  if (node.type === 'leaf') {
    const pane = tab.panes.get(node.paneId);
    if (!pane) {
      console.warn('Layout references a missing pane:', node.paneId);
      return document.createElement('div');
    }
    // The parent split sets the real value; avoid leaking it into a new layout.
    pane.element.style.flexGrow = '';
    return pane.element;
  }

  const el = document.createElement('div');
  el.className = 'split ' + (node.direction === 'row' ? 'split-row' : 'split-column');

  const first = buildLayoutNode(tab, node.children[0]);
  const second = buildLayoutNode(tab, node.children[1]);
  const ratio = typeof node.ratio === 'number' ? node.ratio : 0.5;
  first.style.flexGrow = String(ratio);
  second.style.flexGrow = String(1 - ratio);

  const divider = document.createElement('div');
  divider.className = 'split-divider';
  divider.title = 'Drag to resize';
  divider.addEventListener('mousedown', (event) => {
    startSplitDrag(event, node, el, first, second);
  });
  divider.addEventListener('dblclick', () => {
    node.ratio = 0.5;
    first.style.flexGrow = '0.5';
    second.style.flexGrow = '0.5';
    scheduleFitAll();
  });

  el.append(first, divider, second);
  return el;
}

function startSplitDrag(event, node, container, first, second) {
  if (event.button !== 0) return;
  event.preventDefault();

  const rect = container.getBoundingClientRect();
  const horizontal = node.direction === 'row';
  const total = horizontal ? rect.width : rect.height;
  if (total <= 0) return;

  document.body.classList.add('resizing', horizontal ? 'resizing-col' : 'resizing-row');

  const onMove = (moveEvent) => {
    const position = horizontal ? moveEvent.clientX - rect.left : moveEvent.clientY - rect.top;
    const ratio = Math.min(0.9, Math.max(0.1, position / total));
    node.ratio = ratio;
    first.style.flexGrow = String(ratio);
    second.style.flexGrow = String(1 - ratio);
    scheduleFitAll();
  };

  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('blur', onUp);
    document.body.classList.remove('resizing', 'resizing-col', 'resizing-row');
    scheduleFitAll();
  };

  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('blur', onUp);
}

function relayout(tab) {
  tab.container.textContent = '';
  tab.container.appendChild(buildLayoutNode(tab, tab.layout));
  tab.container.classList.toggle('multiple-panes', tab.panes.size > 1);
}

/* ---------- Tabs ---------- */

function renderTabs() {
  if ([...state.tabs.values()].some((tab) => tab.renaming)) return;

  dom.tabs.textContent = '';
  for (const tab of state.tabs.values()) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === state.activeTabId ? ' active' : '');
    el.draggable = true;

    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title;
    title.addEventListener('dblclick', (event) => {
      event.stopPropagation();
      startRenameTab(tab);
    });

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.textContent = '×';
    close.title = 'Close tab';
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      closeTab(tab.id);
    });

    el.append(title, close);
    el.addEventListener('click', () => activateTab(tab.id));
    el.addEventListener('dragstart', (event) => onDragStart(event, tab, el));
    el.addEventListener('dragend', () => onDragEnd(el));
    el.addEventListener('dragover', (event) => onDragOver(event, tab, el));
    el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
    el.addEventListener('drop', (event) => onDrop(event, tab, el));

    tab.element = el;
    tab.titleEl = title;
    dom.tabs.appendChild(el);
  }
  scrollActiveTabIntoView();
}

function updateTabTitle(tab) {
  if (tab.titleEl && !tab.renaming) tab.titleEl.textContent = tab.title;
}

function scrollActiveTabIntoView() {
  const tab = getActiveTab();
  if (!tab || !tab.element) return;
  const el = tab.element;
  if (document.body.classList.contains('tabs-vertical')) {
    if (el.offsetTop < dom.tabs.scrollTop) dom.tabs.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > dom.tabs.scrollTop + dom.tabs.clientHeight) {
      dom.tabs.scrollTop = el.offsetTop + el.offsetHeight - dom.tabs.clientHeight;
    }
    return;
  }
  if (el.offsetLeft < dom.tabs.scrollLeft) dom.tabs.scrollLeft = el.offsetLeft;
  else if (el.offsetLeft + el.offsetWidth > dom.tabs.scrollLeft + dom.tabs.clientWidth) {
    dom.tabs.scrollLeft = el.offsetLeft + el.offsetWidth - dom.tabs.clientWidth;
  }
}

function onDragStart(event, tab, el) {
  if (tab.renaming) {
    event.preventDefault();
    return;
  }
  draggedTabId = tab.id;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', tab.id);
  el.classList.add('dragging');
}

function onDragEnd(el) {
  draggedTabId = null;
  el.classList.remove('dragging');
  clearDropHints();
}

function onDragOver(event, tab, el) {
  if (!draggedTabId || draggedTabId === tab.id) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const rect = el.getBoundingClientRect();
  const before = document.body.classList.contains('tabs-vertical')
    ? event.clientY < rect.top + rect.height / 2
    : event.clientX < rect.left + rect.width / 2;
  clearDropHints();
  el.classList.add(before ? 'drop-before' : 'drop-after');
}

function onDrop(event, tab, el) {
  event.preventDefault();
  const sourceId = event.dataTransfer.getData('text/plain') || draggedTabId;
  const before = el.classList.contains('drop-before');
  clearDropHints();
  if (sourceId) reorderTab(sourceId, tab.id, before);
}

function clearDropHints() {
  for (const tab of state.tabs.values()) {
    if (tab.element) tab.element.classList.remove('drop-before', 'drop-after');
  }
}

function reorderTab(sourceId, targetId, before) {
  if (sourceId === targetId) return;
  const entries = [...state.tabs.entries()];
  const sourceIndex = entries.findIndex(([id]) => id === sourceId);
  if (sourceIndex === -1) return;

  const [entry] = entries.splice(sourceIndex, 1);
  let targetIndex = entries.findIndex(([id]) => id === targetId);
  if (targetIndex === -1) targetIndex = entries.length;
  else if (!before) targetIndex += 1;
  entries.splice(targetIndex, 0, entry);

  state.tabs.clear();
  for (const [id, tab] of entries) state.tabs.set(id, tab);
  renderTabs();
}

function activateTab(id) {
  const tab = state.tabs.get(id);
  if (!tab) return;
  state.activeTabId = id;
  for (const t of state.tabs.values()) t.container.classList.toggle('active', t.id === id);
  renderTabs();
  requestAnimationFrame(() => {
    if (state.tabs.get(id) !== tab) return;
    fitTabPanes(tab);
    const pane = tab.panes.get(tab.activePaneId);
    if (pane && !pane.closed) pane.term.focus();
    scrollActiveTabIntoView();
  });
}

export async function createTab() {
  const tab = {
    id: String(state.nextTabId++),
    container: document.createElement('div'),
    layout: null,
    panes: new Map(),
    activePaneId: null,
    title: 'Terminal',
    customTitle: false,
    zoomed: false,
    renaming: false,
    element: null,
    titleEl: null,
  };
  tab.container.className = 'tab-page active';
  for (const t of state.tabs.values()) t.container.classList.remove('active');
  dom.terminals.appendChild(tab.container);
  state.tabs.set(tab.id, tab);
  state.activeTabId = tab.id;

  const pane = createPane(tab, (target) => activatePane(tab, target.id));
  tab.layout = { type: 'leaf', paneId: pane.id };
  relayout(tab);
  activatePane(tab, pane.id);
  renderTabs();
  await startPtyForPane(pane);
}

export function closeTab(id) {
  const tab = state.tabs.get(id);
  if (!tab) return;

  for (const pane of tab.panes.values()) destroyPane(pane);
  tab.panes.clear();
  tab.container.remove();
  state.tabs.delete(id);

  if (state.activeTabId === id) {
    state.activeTabId = null;
    const remaining = [...state.tabs.keys()];
    if (remaining.length) activateTab(remaining[remaining.length - 1]);
    else handleLastTabClosed();
  }
  renderTabs();
}

function handleLastTabClosed() {
  if (state.settings.quitOnLastTab) {
    api.quitApp();
  } else {
    window.close();
  }
}

/* ---------- Panes ---------- */

export function activatePane(tab, paneId) {
  const pane = tab.panes.get(paneId);
  if (!pane || pane.closed) return;
  tab.activePaneId = paneId;
  if (!tab.customTitle) tab.title = pane.title;

  for (const p of tab.panes.values()) {
    p.element.classList.toggle('active', p.id === paneId);
    p.element.classList.toggle('zoomed', tab.zoomed && p.id === paneId);
  }
  renderTabs();
  pane.term.focus();
}

export async function splitActivePane(direction) {
  const tab = getActiveTab();
  if (!tab) return;
  const active = tab.panes.get(tab.activePaneId);
  if (!active) return;

  const pane = createPane(tab, (target) => activatePane(tab, target.id));
  tab.layout = replaceLeaf(tab.layout, active.id, {
    type: 'split',
    direction,
    ratio: 0.5,
    children: [
      { type: 'leaf', paneId: active.id },
      { type: 'leaf', paneId: pane.id },
    ],
  });
  relayout(tab);
  activatePane(tab, pane.id);
  await startPtyForPane(pane);
}

export function closePane(pane) {
  if (!pane || pane.closed) return;
  const tab = state.tabs.get(pane.tabId);
  if (!tab) return;

  const wasZoomed = tab.zoomed && tab.activePaneId === pane.id;
  destroyPane(pane);
  tab.panes.delete(pane.id);

  if (wasZoomed) {
    tab.zoomed = false;
    tab.container.classList.remove('pane-zoomed');
  }

  if (!tab.panes.size) {
    closeTab(tab.id);
    return;
  }

  tab.layout = removeLeaf(tab.layout, pane.id);
  if (tab.activePaneId === pane.id) tab.activePaneId = firstLeaf(tab.layout);
  relayout(tab);
  activatePane(tab, tab.activePaneId);
}

export function selectTab(index) {
  const ids = [...state.tabs.keys()];
  const id = ids[Number(index)];
  if (id) activateTab(id);
}

export function clearActivePane() {
  const tab = getActiveTab();
  const pane = tab && tab.panes.get(tab.activePaneId);
  if (pane && !pane.closed) pane.term.clear();
}

/* ---------- Rename ---------- */

export function startRenameTab(tab = getActiveTab()) {
  if (!tab || !tab.titleEl || tab.renaming) return;
  tab.renaming = true;

  const input = document.createElement('input');
  input.className = 'tab-rename';
  input.value = tab.title;
  input.spellcheck = false;
  tab.titleEl.replaceWith(input);
  input.focus();
  input.select();

  const finish = (commit) => {
    if (!tab.renaming) return;
    tab.renaming = false;
    const value = input.value.trim();
    if (commit) {
      if (value) {
        tab.customTitle = true;
        tab.title = value;
      } else {
        tab.customTitle = false;
        const pane = tab.panes.get(tab.activePaneId);
        tab.title = pane ? pane.title : 'Terminal';
      }
    }
    renderTabs();
  };

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (event) => event.stopPropagation());
  input.addEventListener('mousedown', (event) => event.stopPropagation());
  input.addEventListener('dblclick', (event) => event.stopPropagation());
}

/* ---------- Pane navigation and zoom ---------- */

export function navigatePane(direction) {
  const tab = getActiveTab();
  if (!tab) return;

  if (tab.zoomed) {
    toggleZoom(tab);
    requestAnimationFrame(() => navigatePane(direction));
    return;
  }

  const active = tab.panes.get(tab.activePaneId);
  if (!active || active.closed) return;
  const from = active.element.getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;

  let best = null;
  let bestScore = Infinity;
  for (const pane of tab.panes.values()) {
    if (pane === active || pane.closed) continue;
    const rect = pane.element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const dx = x - fx;
    const dy = y - fy;

    const inDirection =
      direction === 'left' ? dx < -1 :
      direction === 'right' ? dx > 1 :
      direction === 'up' ? dy < -1 :
      direction === 'down' ? dy > 1 : false;
    if (!inDirection) continue;

    const along =
      direction === 'left' ? -dx :
      direction === 'right' ? dx :
      direction === 'up' ? -dy : dy;
    const perpendicular = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
    const score = along + perpendicular * 2;
    if (score < bestScore) {
      bestScore = score;
      best = pane;
    }
  }

  if (best) activatePane(tab, best.id);
}

export function toggleZoom(tab = getActiveTab()) {
  if (!tab) return;
  const pane = tab.panes.get(tab.activePaneId);
  if (!pane) return;

  tab.zoomed = !tab.zoomed;
  tab.container.classList.toggle('pane-zoomed', tab.zoomed);
  for (const p of tab.panes.values()) {
    p.element.classList.toggle('zoomed', tab.zoomed && p.id === pane.id);
  }
  scheduleFitAll();
}

export { updateTabTitle };
