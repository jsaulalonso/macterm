const test = require('node:test');
const assert = require('node:assert/strict');

const {
  clampNumber,
  sanitizeSettings,
  replaceLeaf,
  removeLeaf,
  firstLeaf,
} = require('../renderer/core.js');

const DEFAULTS = {
  theme: 'macterm-dark',
  fontFamily: 'Menlo',
  fontSize: 13,
  copyOnSelect: true,
  quitOnLastTab: true,
  opacity: 1,
  blurBackground: false,
  padding: 8,
  cursorStyle: 'block',
  macOptionIsMeta: false,
  verticalTabs: false,
};

const THEMES = ['macterm-dark', 'macterm-light', 'dracula'];

test('clampNumber clamps and falls back on non-numbers', () => {
  assert.equal(clampNumber(20, 9, 28, 13), 20);
  assert.equal(clampNumber(100, 9, 28, 13), 28);
  assert.equal(clampNumber(-3, 9, 28, 13), 9);
  assert.equal(clampNumber('12', 9, 28, 13), 12);
  assert.equal(clampNumber('abc', 9, 28, 13), 13);
  assert.equal(clampNumber(undefined, 9, 28, 13), 13);
});

test('sanitizeSettings keeps valid persisted values', () => {
  const result = sanitizeSettings({
    theme: 'dracula',
    fontFamily: 'JetBrains Mono',
    fontSize: 16,
    opacity: 0.8,
    padding: 12,
    cursorStyle: 'bar',
    copyOnSelect: false,
    verticalTabs: true,
    blurBackground: true,
  }, DEFAULTS, THEMES);

  assert.equal(result.theme, 'dracula');
  assert.equal(result.fontFamily, 'JetBrains Mono');
  assert.equal(result.fontSize, 16);
  assert.equal(result.opacity, 0.8);
  assert.equal(result.padding, 12);
  assert.equal(result.cursorStyle, 'bar');
  assert.equal(result.copyOnSelect, false);
  assert.equal(result.verticalTabs, true);
  assert.equal(result.blurBackground, true);
});

test('sanitizeSettings rejects unknown themes and out-of-range numbers', () => {
  const result = sanitizeSettings({
    theme: 'not-a-theme',
    fontSize: 999,
    opacity: 12,
    padding: 999,
    cursorStyle: 'beam',
  }, DEFAULTS, THEMES);

  assert.equal(result.theme, DEFAULTS.theme);
  assert.equal(result.fontSize, 28);
  assert.equal(result.opacity, 1);
  assert.equal(result.padding, 32);
  assert.equal(result.cursorStyle, DEFAULTS.cursorStyle);

  assert.equal(sanitizeSettings({ fontSize: 13.7 }, DEFAULTS, THEMES).fontSize, 14);
  assert.equal(sanitizeSettings({ opacity: 0.01 }, DEFAULTS, THEMES).opacity, 0.1);
});

test('sanitizeSettings ignores wrong types and non-object input', () => {
  const fromJunk = sanitizeSettings({ fontSize: 'huge', padding: 'huge', copyOnSelect: 'yes' }, DEFAULTS, THEMES);
  assert.equal(fromJunk.fontSize, DEFAULTS.fontSize);
  assert.equal(fromJunk.padding, DEFAULTS.padding);
  assert.equal(fromJunk.copyOnSelect, DEFAULTS.copyOnSelect);

  for (const raw of [null, undefined, 42, 'nope', []]) {
    assert.deepEqual(sanitizeSettings(raw, DEFAULTS, THEMES), DEFAULTS);
  }
});

test('replaceLeaf swaps only the matching pane', () => {
  const tree = {
    type: 'split',
    direction: 'row',
    children: [
      { type: 'leaf', paneId: '1' },
      { type: 'leaf', paneId: '2' },
    ],
  };

  const replaced = replaceLeaf(tree, '2', { type: 'split', direction: 'column', children: [
    { type: 'leaf', paneId: '2' },
    { type: 'leaf', paneId: '3' },
  ] });

  assert.equal(firstLeaf(replaced), '1');
  assert.equal(firstLeaf(replaced.children[1]), '2');
  assert.equal(firstLeaf(replaced.children[1].children[1]), '3');
  // The original tree is not mutated.
  assert.equal(tree.children[1].type, 'leaf');
});

test('removeLeaf collapses the split when one side disappears', () => {
  const tree = {
    type: 'split',
    direction: 'row',
    children: [
      { type: 'leaf', paneId: '1' },
      { type: 'leaf', paneId: '2' },
    ],
  };

  assert.deepEqual(removeLeaf(tree, '1'), { type: 'leaf', paneId: '2' });
  assert.deepEqual(removeLeaf(tree, '2'), { type: 'leaf', paneId: '1' });
  assert.equal(removeLeaf({ type: 'leaf', paneId: '1' }, '1'), null);
  // Removing an unknown pane leaves the tree untouched.
  assert.deepEqual(removeLeaf(tree, '9'), tree);
});

test('removeLeaf preserves the split ratio', () => {
  const tree = {
    type: 'split',
    direction: 'row',
    ratio: 0.3,
    children: [
      { type: 'split', direction: 'column', children: [
        { type: 'leaf', paneId: '1' },
        { type: 'leaf', paneId: '2' },
      ] },
      { type: 'leaf', paneId: '3' },
    ],
  };

  assert.deepEqual(removeLeaf(tree, '9'), tree);
  const result = removeLeaf(tree, '2');
  assert.equal(result.ratio, 0.3);
  assert.equal(firstLeaf(result), '1');
});

test('removeLeaf keeps the tree valid with nested splits', () => {
  const tree = {
    type: 'split',
    direction: 'row',
    children: [
      { type: 'split', direction: 'column', children: [
        { type: 'leaf', paneId: '1' },
        { type: 'leaf', paneId: '2' },
      ] },
      { type: 'leaf', paneId: '3' },
    ],
  };

  const result = removeLeaf(tree, '2');
  assert.equal(result.type, 'split');
  assert.equal(result.direction, 'row');
  assert.equal(firstLeaf(result), '1');
  assert.equal(firstLeaf(result.children[1]), '3');
});
