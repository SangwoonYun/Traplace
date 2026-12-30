// File: app/static/js/worldBlocks.js
/**
 * Outposts (3×3) by "type level", at their coordinates in the game: x is our `cy`, y our `cx`.
 */
const OUTPOSTS = {
  'builder 1': [
    [1068, 138],
    [537, 138],
    [138, 138],
    [138, 666],
    [138, 1038],
    [666, 1068],
    [1068, 567],
    [1068, 1068],
  ],
  'builder 3': [
    [486, 327],
    [768, 867],
    [867, 567],
    [327, 666],
  ],
  'scholar 1': [
    [957, 237],
    [666, 267],
    [237, 237],
    [267, 537],
    [237, 957],
    [537, 936],
    [936, 537],
    [957, 957],
  ],
  'scholar 3': [
    [867, 327],
    [327, 327],
    [327, 867],
    [867, 867],
  ],
  'drill 2': [
    [237, 486],
    [138, 747],
    [486, 957],
    [768, 1038],
    [957, 747],
    [1068, 486],
    [486, 138],
    [768, 237],
  ],
  'harvest 1': [
    [1068, 237],
    [768, 138],
    [237, 138],
    [138, 327],
    [138, 957],
    [327, 1038],
    [1068, 747],
    [957, 1068],
  ],
  'forager 1': [
    [957, 138],
    [537, 87],
    [138, 237],
    [87, 666],
    [267, 1068],
    [636, 1137],
    [1137, 567],
    [1068, 936],
  ],
  'frontier 3': [
    [768, 327],
    [327, 567],
    [486, 867],
    [867, 666],
  ],
  'arsenal 2': [
    [867, 138],
    [366, 138],
    [138, 438],
    [138, 867],
    [438, 1068],
    [1068, 327],
    [1068, 867],
    [867, 1068],
  ],
  'arsenal 4': [
    [816, 486],
    [387, 486],
    [588, 867],
  ],
  'armory 2': [
    [666, 138],
    [438, 267],
    [138, 537],
    [237, 768],
    [537, 1038],
    [738, 957],
    [1068, 666],
    [957, 438],
  ],
  'armory 4': [
    [816, 717],
    [387, 717],
    [588, 327],
  ],
};

/**
 * Fixed landmarks of the game world (castle, turrets, fortresses, sanctuaries, outposts).
 * `cx`/`cy` is the top-left cell. Names are placeholders whose Roman numeral
 * i18n uses to build the localized label (outposts: their type and level). Order matters for stacking.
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

  ...Object.entries(OUTPOSTS).flatMap(([name, spots]) =>
    spots.map(([x, y]) => ({ kind: 'outpost', size: 3, cx: y, cy: x, name })),
  ),
];
