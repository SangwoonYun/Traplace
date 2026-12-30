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

describe('tile layers', () => {
  const pathOf = (id) => document.getElementById(id).getAttribute('d');

  it('draw painted cells as merged paths instead of one element per cell', () => {
    const count = () => document.querySelectorAll('#tiles *, #tilesUser *').length;
    const before = count();
    createBlock('flag', 1, 10 * 48, 10 * 48);
    createBlock('flag', 1, 17 * 48, 10 * 48); // touches the first area

    expect(count()).toBe(before);
    const fill = pathOf('tilesFill');
    expect(fill.match(/M/g)).toHaveLength(7); // one run per row, spanning both areas
    expect(fill).toContain(`M${7 * 48} ${7 * 48}h${14 * 48}v48h${-14 * 48}z`);
    expect(pathOf('tilesEdge').match(/M/g)).toHaveLength(2 * (14 + 7)); // no inner border

    deleteBlock(state.blocks[1].el);
    deleteBlock(state.blocks[0].el);
    expect(pathOf('tilesFill')).toBe('');
    expect(pathOf('tilesEdge')).toBe('');
  });

  it('draw and clear the user tiles', () => {
    state.userPaint = new Set(['6,5', '5,5', '5,6']);
    render.renderUserTiles();
    expect(pathOf('tilesUserFill')).toBe('M240 240h96v48h-96zM240 288h48v48h-48z');

    state.userPaint = new Set();
    render.renderUserTiles();
    expect(pathOf('tilesUserFill')).toBe('');
  });
});

describe('alliance import', () => {
  const layout = {
    name: 'Example',
    updated_at: 1798599617,
    blocks: [
      { kind: 'hq', x: 748, y: 612 },
      { kind: 'city', x: 750, y: 610, label: '어른~;*50%!', skin: 6000010 },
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
    document.getElementById('btnAlliance').click();
    const modal = document.getElementById('allianceModal');
    expect(modal.style.display).toBe('flex');
    const form = document.getElementById('allianceForm');
    form.elements.kid.value = '347';
    form.elements.tag.value = 'KIW';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(modal.style.display).toBe('none'));

    expect(fetch).toHaveBeenCalledWith('/api/alliance-layout?kid=347&tag=KIW');
    const check = () => {
      expect(state.blocks.map((b) => [b.kind, b.size, b.left / 48, b.top / 48])).toEqual([
        ['hq', 3, 612, 748],
        ['city', 2, 610, 750],
      ]);
      expect(labelOf(state.blocks[1])).toBe('어른~;*50%!');
      expect(state.blocks.map((b) => b.skin)).toEqual([undefined, 6000010]);
    };
    check();
    history.undo();
    expect(state.blocks.map((b) => b.kind)).toEqual(['flag']);
    history.redo();
    check();
    vi.unstubAllGlobals();
  });
});

describe('city skins', () => {
  it('toggle without changing the board, and remember the choice', async () => {
    const { setupSkins, skinsShown } = await import('../../app/static/js/skins.js');
    const { serializeState } = await import('../../app/static/js/urlState.js');
    createBlock('city', 2, 480, 480, undefined, undefined, false, null, 14, false, 6000010);
    const before = serializeState();
    expect(before).toContain('C2.3klmy@a,a');

    const stored = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, value),
    });
    setupSkins();
    const button = document.getElementById('btnSkins');
    expect(skinsShown()).toBe(false);
    button.click();
    expect(skinsShown()).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(stored.get('showSkins')).toBe('true');
    expect(serializeState()).toBe(before);
    button.click();
    expect(skinsShown()).toBe(false);

    vi.stubGlobal('alert', vi.fn());
    button.click();
    expect(alert).not.toHaveBeenCalled();
    button.click();
    delete state.blocks[0].skin;
    button.click(); // no city skin to show: say why
    expect(alert).toHaveBeenCalledOnce();
    button.click();
    expect(alert).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});

describe('city coordinates', () => {
  it('follow the city in game axes, without becoming part of its name', async () => {
    const { serializeState } = await import('../../app/static/js/urlState.js');
    const el = createBlock('city', 2, 610 * 48, 750 * 48);
    const label = el.querySelector('.label');
    expect(label.dataset.coord).toBe('750,610');
    updateBlockPosition(el, 612 * 48, 750 * 48);
    expect(label.dataset.coord).toBe('750,612');
    expect(serializeState()).not.toContain('~');
  });
});

describe('march times', () => {
  it('follow the city and the traps, without becoming part of the name', async () => {
    const { serializeState } = await import('../../app/static/js/urlState.js');
    const city = createBlock('city', 2, 480, 480);
    const { dataset } = city.querySelector('.label');
    expect(dataset.march).toBeUndefined();

    // Centers: city (11, 11), trap (21.5, 11.5)
    const trap = createBlock('trap', 3, 20 * 48, 480);
    expect(dataset.march).toBe(`(${Math.round(Math.hypot(10.5, 0.5) * 3.19)})`);
    createBlock('trap', 3, 480, 40 * 48);
    expect(dataset.march).toBe('(34,97)');
    updateBlockPosition(trap, 30 * 48, 480);
    expect(dataset.march).toBe('(65,97)');
    deleteBlock(trap);
    expect(dataset.march).toBe('(97)');
    expect(serializeState()).not.toContain('~');
  });
});

describe('PNG export area', () => {
  it('is the surroundings of the traps, or the whole board without traps', async () => {
    const { exportBounds } = await import('../../app/static/js/exportPNG.js');
    const none = new Set();
    expect(exportBounds(none)).toBeNull();

    createBlock('city', 2, 100 * 48, 900 * 48);
    const whole = { minx: 100, miny: 900, maxx: 101, maxy: 901 };
    expect(exportBounds(none)).toEqual({ view: whole, draw: whole });

    createBlock('trap', 3, 600 * 48, 700 * 48);
    createBlock('trap', 3, 610 * 48, 700 * 48);
    expect(exportBounds(none)).toEqual({
      view: { minx: 588, miny: 688, maxx: 624, maxy: 714 },
      draw: { minx: 574, miny: 669, maxx: 638, maxy: 733 },
    });
  });
});

describe('building skins', () => {
  it('depend on the kind only, except turrets and cities', async () => {
    const { skinOf } = await import('../../app/static/js/skins.js');
    const url = (b) => skinOf(b)?.url;
    expect(url({ kind: 'hq' })).toBe('/api/skins/hq.webp');
    expect(url({ kind: 'flag' })).toBe('/api/skins/banner.webp');
    expect(url({ kind: 'turret', name: 'Turret III' })).toBe('/api/skins/turret_xbow_w.webp');
    expect(url({ kind: 'city', skin: 6000010 })).toBe('/api/skins/6000010.png');
    expect(['city', 'resource', 'custom'].map((kind) => skinOf({ kind }))).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('shared links', () => {
  it('read the skin of a city only when it has one', async () => {
    const { deserializeState } = await import('../../app/static/js/urlState.js');
    const { blocks } = deserializeState('v=2&b=C2.3klmy@a,a;C2@c,c;F1@1,2');
    expect(blocks.map((b) => b.skin)).toEqual([6000010, undefined, undefined]);
  });

  it('still opens links written before the shorter v2 encoding', async () => {
    const { expandHash, deserializeState } = await import('../../app/static/js/urlState.js');
    // Old links escaped the label twice and "@", "," and ";" once
    const old = 'v=2&b=C2%40gy%2Cku%7E%25EB%258F%2584%25EC%258B%259C%3BF1%401%2C2&r=1%3A2-4';
    expect(await expandHash(old)).toBe(old);
    const parsed = deserializeState(old);
    expect(parsed.blocks.map((b) => [b.kind, b.cx, b.cy, b.label])).toEqual([
      ['city', 610, 750, '도시'],
      ['flag', 1, 2, undefined],
    ]);
    expect(parsed.red).toEqual(['2,1', '3,1', '4,1']);

    const v1 = 'v=1&b=C2@10,20~My%20City';
    expect(await expandHash(v1)).toBe(v1);
    expect(deserializeState(v1).blocks[0]).toMatchObject({ cx: 10, cy: 20, label: 'My City' });
  });

  it('compresses a board and expands it to the identical v2 hash', async () => {
    const { compressHash, expandHash, serializeState, deserializeState } = await import(
      '../../app/static/js/urlState.js'
    );
    const el = createBlock('city', 2, 610 * 48, 750 * 48);
    el.querySelector('.label').textContent = '어른~;*50%!';
    state._restoring = true; // skip the repaint per block
    for (let i = 0; i < 200; i++) createBlock('flag', 1, i * 7 * 48, 480);
    state._restoring = false;
    state.userPaint = new Set(['5,5', '6,5']);
    const v2 = serializeState();
    state.userPaint = new Set();

    const v3 = await compressHash(v2);
    expect(v3).toMatch(/^v=3&z=[\w-]+$/);
    expect(v3.length).toBeLessThan(v2.length / 2);
    expect(await expandHash(v3)).toBe(v2);
    expect(deserializeState(v2).blocks[0]).toMatchObject({
      kind: 'city',
      cx: 610,
      cy: 750,
      label: '어른~;*50%!',
    });
    await expect(expandHash(v3.slice(0, -20))).rejects.toThrow();
  });
});

describe('outposts', () => {
  it('are on the map at their game coordinates, named by type and level', async () => {
    const { WORLD_LAYOUT } = await import('../../app/static/js/worldBlocks.js');
    const outposts = WORLD_LAYOUT.filter((b) => b.kind === 'outpost');
    expect(outposts).toHaveLength(74);
    expect(new Set(outposts.map(({ cx, cy }) => `${cx},${cy}`)).size).toBe(74);
    // Harvest Altar at X1068, Y237 in the game
    expect(outposts).toContainEqual({
      kind: 'outpost',
      size: 3,
      cx: 237,
      cy: 1068,
      name: 'harvest 1',
    });

    const { readFileSync, readdirSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const dir = resolve(import.meta.dirname, '../../app/static/i18n');
    const types = new Set(outposts.map((b) => b.name.split(' ')[0]));
    for (const file of readdirSync(dir).filter((f) => !f.startsWith('legal_'))) {
      const { palette } = JSON.parse(readFileSync(resolve(dir, file), 'utf-8'));
      expect(new Set(Object.keys(palette.outpost)), file).toEqual(types);
    }
  });
});
