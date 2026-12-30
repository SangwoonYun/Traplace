// @vitest-environment jsdom
/**
 * tests/js/blocks.dom.test.js
 *
 * DOM-level regression tests for custom block names and paint rendering.
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

let state,
  blockByEl,
  createBlock,
  updateBlockSize,
  updateBlockPosition,
  deleteBlock,
  history,
  i18n,
  render,
  world;

const labelOf = (b) => b.el.querySelector('.label').textContent;
const customBlock = () => state.blocks.find((b) => b.kind === 'custom');

beforeAll(async () => {
  // dom.js looks elements up at import time, so the markup must exist first
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const html = readFileSync(
    resolve(import.meta.dirname, '../../app/templates/index.html'),
    'utf-8',
  );
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parsed.querySelectorAll('script, noscript, img, link').forEach((el) => el.remove());
  document.body.innerHTML = parsed.body.innerHTML;

  ({ state, blockByEl } = await import('../../app/static/js/state.js'));
  ({ createBlock, updateBlockSize, updateBlockPosition, deleteBlock } = await import(
    '../../app/static/js/blocks.js'
  ));
  history = await import('../../app/static/js/history.js');
  i18n = await import('../../app/static/js/i18n.js');
  render = await import('../../app/static/js/render.js');
  ({ world } = await import('../../app/static/js/dom.js'));
});

beforeEach(() => {
  state.blocks.forEach((b) => b.el.remove());
  state.blocks = [];
});

function addNamedCustomBlock() {
  const el = createBlock('custom', 3, 480, 480, 2, 3);
  el.querySelector('.label').textContent = 'Mine';
  blockByEl.get(el).customLabel = true;
}

describe('custom block names', () => {
  it('survive undo and redo, and a resize afterwards', () => {
    addNamedCustomBlock();
    history.initHistoryWithCurrent();
    createBlock('flag', 1, 960, 960);

    history.undo();
    expect(labelOf(customBlock())).toBe('Mine');
    history.redo();
    expect(labelOf(customBlock())).toBe('Mine');

    updateBlockSize(customBlock().el, 4, 4);
    expect(labelOf(customBlock())).toBe('Mine');
  });

  it('survive a language switch, as do default W×H labels', () => {
    addNamedCustomBlock();
    createBlock('custom', 2, 960, 960, 2, 2);

    i18n.updateBlockLabelsForLocale(state);
    expect(state.blocks.map(labelOf)).toEqual(['Mine', '2×2']);
  });
});
