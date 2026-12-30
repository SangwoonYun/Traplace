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

describe('recomputePaint', () => {
  it('does not read world size from the DOM (forces layout per painter)', () => {
    createBlock('hq', 3, 4800, 4800);
    createBlock('flag', 1, 9600, 9600);
    const width = vi.spyOn(world, 'clientWidth', 'get');

    render.recomputePaint();
    expect(width).not.toHaveBeenCalled();
    expect(state.paintedSet.size).toBe(15 * 15 + 7 * 7);
  });

  it('runs only when a painter block changes', () => {
    createBlock('flag', 1, 9600, 9600);
    const before = state.paintedSet;

    const city = createBlock('city', 2, 9600, 9600);
    updateBlockPosition(city, 48, 48);
    expect(city.style.background).toBe('var(--warn-bg)');
    updateBlockPosition(city, 9600, 9600);
    expect(city.style.background).toBe('var(--city-bg)');
    deleteBlock(city);
    expect(state.paintedSet).toBe(before);

    deleteBlock(state.blocks[0].el);
    expect(state.paintedSet.size).toBe(0);
  });

  it('clips paint to the current world size', () => {
    render.setWorldSizeCells(20, 20);
    createBlock('flag', 1, 19 * 48, 19 * 48);
    expect(state.paintedSet.size).toBe(4 * 4);
    render.setWorldSizeCells(1200, 1200);
  });
});

describe('alliance import', () => {
  const layout = {
    name: 'Example',
    updated_at: 1798599617,
    blocks: [
      { kind: 'hq', x: 748, y: 612 },
      { kind: 'city', x: 750, y: 610, label: '어른~;*50%!' },
    ],
  };

  it('replaces the board, swaps the axes, keeps names, and can be undone', async () => {
    const { setupAllianceImport } = await import('../../app/static/js/allianceImport.js');
    createBlock('flag', 1, 960, 960);
    history.initHistoryWithCurrent();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => layout }));
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('DOMMatrixReadOnly', class {});
    vi.stubGlobal(
      'DOMPoint',
      class {
        matrixTransform() {
          return { x: 0, y: 0 };
        }
      },
    );

    setupAllianceImport();
    const form = document.getElementById('allianceForm');
    form.elements.kid.value = '347';
    form.elements.tag.value = 'KIW';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() =>
      expect(document.getElementById('allianceStatus').textContent).toContain('Example'),
    );

    expect(fetch).toHaveBeenCalledWith('/api/alliance-layout?kid=347&tag=KIW');
    const check = () => {
      expect(state.blocks.map((b) => [b.kind, b.size, b.left / 48, b.top / 48])).toEqual([
        ['hq', 3, 612, 748],
        ['city', 2, 610, 750],
      ]);
      expect(labelOf(state.blocks[1])).toBe('어른~;*50%!');
    };
    check();
    history.undo();
    expect(state.blocks.map((b) => b.kind)).toEqual(['flag']);
    history.redo();
    check();
    vi.unstubAllGlobals();
  });
});
