// File: app/static/js/worldBlocks.js
/**
 * Fixed landmarks of the game world (castle, turrets, fortresses, sanctuaries).
 * `cx`/`cy` is the top-left cell. Names are placeholders whose Roman numeral
 * i18n uses to build the localized label. Order matters for stacking.
 */
export const WORLD_LAYOUT = [
  { kind: 'castle', size: 12, cx: 594, cy: 594 },

  // Castle corners
  { kind: 'turret', size: 2, cx: 594, cy: 594, name: 'Turret I' }, // 6 o'clock
  { kind: 'turret', size: 2, cx: 604, cy: 594, name: 'Turret II' }, // 9 o'clock
  { kind: 'turret', size: 2, cx: 594, cy: 604, name: 'Turret III' }, // 3 o'clock
  { kind: 'turret', size: 2, cx: 604, cy: 604, name: 'Turret IV' }, // 12 o'clock

  { kind: 'fortress', size: 6, cx: 800, cy: 597, name: 'Fortress I' }, // 12 o'clock
  { kind: 'fortress', size: 6, cx: 597, cy: 400, name: 'Fortress II' }, // 3 o'clock
  { kind: 'fortress', size: 6, cx: 400, cy: 597, name: 'Fortress III' }, // 6 o'clock
  { kind: 'fortress', size: 6, cx: 597, cy: 800, name: 'Fortress IV' }, // 9 o'clock

  { kind: 'sanctuary', size: 6, cx: 828, cy: 237, name: 'Sanctuary I' },
  { kind: 'sanctuary', size: 6, cx: 606, cy: 237, name: 'Sanctuary II' },
  { kind: 'sanctuary', size: 6, cx: 348, cy: 237, name: 'Sanctuary III' },
  { kind: 'sanctuary', size: 6, cx: 237, cy: 366, name: 'Sanctuary IV' },
  { kind: 'sanctuary', size: 6, cx: 237, cy: 588, name: 'Sanctuary V' },
  { kind: 'sanctuary', size: 6, cx: 237, cy: 846, name: 'Sanctuary VI' },
  { kind: 'sanctuary', size: 6, cx: 348, cy: 957, name: 'Sanctuary VII' },
  { kind: 'sanctuary', size: 6, cx: 606, cy: 957, name: 'Sanctuary VIII' },
  { kind: 'sanctuary', size: 6, cx: 828, cy: 957, name: 'Sanctuary IX' },
  { kind: 'sanctuary', size: 6, cx: 957, cy: 846, name: 'Sanctuary X' },
  { kind: 'sanctuary', size: 6, cx: 957, cy: 606, name: 'Sanctuary XI' },
  { kind: 'sanctuary', size: 6, cx: 957, cy: 366, name: 'Sanctuary XII' },
];
