// File: app/static/js/skins.js
/**
 * Skins: an on/off display mode that draws blocks with their in-game art.
 * Buildings have one image per kind; cities need the skin id they were imported with.
 * The choice belongs to the viewer (localStorage), not to the shared board.
 */

import { state } from './state.js';
import { btnSkins } from './dom.js';
import { t } from './i18n.js';

const STORAGE_KEY = 'showSkins';

/**
 * Image size, then the ground of the building in it: its width, center x, and the y of
 * its widest row (as measured by MightPulse). `fill` = ground width / block width.
 */
const BUILDINGS = {
  hq: { w: 200, h: 169, ground: 179, cx: 96, cy: 90, fill: 0.8 },
  banner: { w: 124, h: 160, ground: 99, cx: 51, cy: 125, fill: 0.6 },
  trap: { w: 200, h: 161, ground: 160, cx: 110.5, cy: 82, fill: 0.8 },
  castle: { w: 340, h: 360, ground: 304, cx: 169.5, cy: 227, fill: 0.7 },
  fortress: { w: 240, h: 208, ground: 224, cx: 119.5, cy: 112, fill: 0.8 },
  sanctuary: { w: 224, h: 192, ground: 215, cx: 114, cy: 133, fill: 0.8 },
  turret_xbow_n: { w: 144, h: 180, ground: 108, cx: 77.5, cy: 114, fill: 0.85 },
  turret_xbow_e: { w: 162, h: 164, ground: 113, cx: 77, cy: 104, fill: 0.85 },
  turret_xbow_s: { w: 150, h: 146, ground: 93, cx: 87, cy: 103, fill: 0.85 },
  turret_xbow_w: { w: 157, h: 172, ground: 116, cx: 82.5, cy: 115, fill: 0.85 },
};

/** Every city skin has this format, with the city in the middle. */
const CITY = { w: 288, h: 214, ground: 155, cx: 144, cy: 107, fill: 0.67 };

/** The turrets aim at the castle, so each corner has its own image. */
const TURRETS = {
  'Turret I': 'turret_xbow_n',
  'Turret II': 'turret_xbow_e',
  'Turret III': 'turret_xbow_w',
  'Turret IV': 'turret_xbow_s',
};

/**
 * Image of a block and where it goes: `width` in block sides, and the point of the image
 * (`x`, `y`, as fractions) that sits on the block center. Null if the block has no skin.
 * @param {{kind:string, skin?:number, name?:string}} b
 * @returns {{url:string, width:number, ratio:number, x:number, y:number} | null}
 */
export function skinOf({ kind, skin, name }) {
  const building = { flag: 'banner', turret: TURRETS[name] }[kind] || kind;
  const art = kind === 'city' ? skin && CITY : BUILDINGS[building];
  if (!art) return null;
  return {
    url: kind === 'city' ? `/api/skins/${skin}.png` : `/api/skins/${building}.webp`,
    width: (Math.SQRT2 * art.fill * art.w) / art.ground,
    ratio: art.w / art.h,
    x: art.cx / art.w,
    y: art.cy / art.h,
  };
}

export const skinsShown = () => document.body.classList.contains('show-skins');

function showSkins(on) {
  document.body.classList.toggle('show-skins', on);
  btnSkins?.setAttribute('aria-pressed', String(on));
}

/** Restore the last choice and wire up the toolbar button. */
export function setupSkins() {
  showSkins(localStorage.getItem(STORAGE_KEY) === 'true');
  btnSkins?.addEventListener('click', () => {
    const on = !skinsShown();
    showSkins(on);
    localStorage.setItem(STORAGE_KEY, String(on));
    const cities = state.blocks.filter((b) => b.kind === 'city');
    if (on && cities.length && !cities.some((b) => b.skin)) alert(t('alert.noSkins'));
  });
}

/**
 * Load the given images; the ones that fail are left out.
 * @param {Iterable<string>} urls
 * @returns {Promise<Map<string, HTMLImageElement>>}
 */
export async function loadSkinImages(urls) {
  const images = new Map();
  await Promise.all(
    [...new Set(urls)].map(async (url) => {
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
        images.set(url, img);
      } catch {
        console.warn(`Skin ${url} could not be loaded`);
      }
    }),
  );
  return images;
}
