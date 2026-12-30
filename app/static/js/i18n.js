// File: app/static/js/i18n.js
/**
 * Online i18n loader with origin-based base URLs, language detection,
 * safe HTML rendering, and DOM applicator.
 *
 * Usage:
 * - Use data-i18n for plain text (textContent).
 * - Use data-i18n-html for HTML-enabled strings (innerHTML with sanitizer).
 * - Existing data-i18n-id mappings are preserved; usageBody is treated as HTML.
 */

/* ---------------------------------------------
 * Config / Globals
 * ------------------------------------------- */
const FALLBACK_LANG = 'en';
export const SUPPORTED_LANGS = [
  'en',
  'ko',
  'zh-CN',
  'zh-TW',
  'ja',
  'fr',
  'de',
  'es',
  'it',
  'pl',
  'pt',
  'tr',
  // 'ar',
  'th',
  'id',
];

/** @type {Record<string, any> | null} */
let DICT = null; // Active dictionary
/** @type {string} */
let CUR_LANG = FALLBACK_LANG; // Active language code

// Built-in EN dictionary as the last-resort safety net
const BUILTIN_EN = {
  app: { title: 'Alliance Placement Simulator' },
  ui: {
    usageTitle: 'How to use',
    usage:
      '• <b>Drag & drop</b>: place items from the left palette (grid snap).<br>' +
      '• <b>Middle-button drag</b>: pan the view.<br>' +
      '• <b>Ctrl/⌘ + Mouse wheel</b>: zoom in/out (½ sensitivity).<br>' +
      '• <b>Trackpad pinch</b>: zoom in/out (½ sensitivity).<br>' +
      '• <b>Click a cell</b>: toggle red paint on floor.<br>' +
      '• <b>City</b> label: double-click → edit (Enter save / Esc cancel).<br>' +
      '• Bottom <b>🗑 area</b>: drag an item here to delete.<br>' +
      '※ Blue paint is created by <b>Alliance Flag (7×7)</b> and <b>HQ (15×15)</b>.',
    paletteTitle: 'Palette',
    toolbar: {
      undo: 'Undo',
      redo: 'Redo',
      reset: 'Reset',
      copy: 'Copy URL',
      export: 'Export PNG',
      dist2label: 'Set City label to distance from Traps',
      lang: 'Language',
      home: 'Go to center',
    },
    footer: {
      credit: 'Created by #159 [TCA] 방구석개발자',
      bmc: 'Buy me a coffee',
      toss: 'Toss',
    },
  },
  palette: {
    hq: 'HQ',
    flag: 'Alliance Flag',
    trap: 'Hunting Trap',
    city: 'City',
    resource: 'Alliance Resource',
    block1: '1×1',
    block2: '2×2',
    block3: '3×3',
    turret_directions: ['South', 'West', 'East', 'North'],
  },
  alert: {
    noCities: 'No cities.',
    noTraps: 'No traps.',
    resetConfirm: 'Reset everything? (All objects and red tiles will be removed)',
    exportFail: 'Failed to export PNG.',
  },
};

/* ---------------------------------------------
 * Base URL resolution
 * ------------------------------------------- */
/**
 * Compute i18n base directories in priority order.
 * Priority:
 * 1) window.I18N_BASES if provided (array of base URLs)
 * 2) Fallback to origin-based defaults:
 *    - ../i18n relative to this module
 *    - {origin}/static/i18n
 *    - {origin}/i18n
 * @returns {string[]}
 */
function getBases() {
  const g = typeof window !== 'undefined' ? window : {};
  if (Array.isArray(g.I18N_BASES) && g.I18N_BASES.length) {
    return g.I18N_BASES;
  }
  const origin = location.origin; // e.g., https://example.com[:port]
  // Versioned (long-cached) copy next to this module first; it disappears after a
  // deploy, so tabs opened before that fall back to the unversioned path.
  const versioned = new URL('../i18n', import.meta.url).href;
  return [versioned, `${origin}/static/i18n`, `${origin}/i18n`];
}

/* ---------------------------------------------
 * Language detection & fetching
 * ------------------------------------------- */

/**
 * Normalize browser/lang codes to our supported set.
 */
function normalizeLang(raw) {
  if (!raw) return FALLBACK_LANG;
  const lc = raw.trim().toLowerCase();
  if (lc.startsWith('zh-hans')) return 'zh-CN';
  if (lc.startsWith('zh-hant')) return 'zh-TW';
  // exact match
  const exact = SUPPORTED_LANGS.find((s) => s.toLowerCase() === lc);
  if (exact) return exact;
  // base match (e.g., "pt-br" -> "pt")
  const base = lc.split('-')[0];
  const baseHit = SUPPORTED_LANGS.find((s) => s.split('-')[0] === base);
  return baseHit || FALLBACK_LANG;
}

const RTL_BASES = new Set(['ar', 'fa', 'ur', 'he']);

function setDirByLang(lang) {
  const base = lang.split('-')[0];
  const isRTL = RTL_BASES.has(base);
  document.documentElement.lang = lang;
  document.documentElement.dir = isRTL ? 'rtl' : 'ltr';
  document.body && document.body.classList.toggle('rtl', isRTL);
}

/**
 * Detect preferred language:
 * 1) URL ?lang=xx
 * 2) localStorage 'lang'
 * 3) navigator.language: ko → 'ko', otherwise 'en'
 * @returns {string}
 */
export function detectPreferredLang() {
  const url = new URL(location.href);
  const qp = url.searchParams.get('lang') || '';
  if (qp) return normalizeLang(qp);

  try {
    const saved = localStorage.getItem('lang');
    if (saved) return normalizeLang(saved);
  } catch {
    // ignore storage access errors
  }

  const nav = navigator.language || FALLBACK_LANG;
  return normalizeLang(nav);
}

/**
 * Try to fetch JSON dict for a given language from each base URL.
 * Returns parsed JSON or null if all attempts fail.
 * @param {string} lang
 * @returns {Promise<Record<string, any> | null>}
 */
async function fetchJsonFromBases(lang) {
  const bases = getBases();
  for (const base of bases) {
    const u = `${base}/${lang}.json`;
    try {
      const r = await fetch(u, { cache: 'default', mode: 'cors' });
      if (r.ok) return await r.json();
    } catch {
      // try next base
    }
  }
  return null;
}

/**
 * Load a language:
 * - First try requested lang from bases
 * - Fallback to 'en' from bases
 * - Fallback to built-in EN
 * Also updates URL (?lang=...) and localStorage.
 * @param {string} lang
 */
export async function loadLanguageOnline(lang) {
  CUR_LANG = normalizeLang(lang);

  // Temporary DICT to avoid flash of empty content
  if (!DICT) DICT = BUILTIN_EN;

  // 1) Requested language
  let dict = await fetchJsonFromBases(CUR_LANG);
  let appliedLang = CUR_LANG;

  // 2) Fallback to EN
  if (!dict && CUR_LANG !== FALLBACK_LANG) {
    dict = await fetchJsonFromBases(FALLBACK_LANG);
    appliedLang = FALLBACK_LANG;
  }

  // 3) Built-in EN
  if (!dict) {
    dict = BUILTIN_EN;
    appliedLang = FALLBACK_LANG;
  }

  DICT = dict;
  CUR_LANG = appliedLang;

  // Persist language in URL and localStorage
  const url = new URL(location.href);
  url.searchParams.set('lang', appliedLang);
  history.replaceState(null, '', url.toString());
  try {
    localStorage.setItem('lang', appliedLang);
  } catch {
    // ignore storage access errors
  }

  // Update directionality for RTL/LTR
  setDirByLang(CUR_LANG);

  applyI18nToDOM();
}

/* ---------------------------------------------
 * Lookup helpers
 * ------------------------------------------- */
/**
 * Safe lookup: "a.b.c" → DICT[a][b][c] (or returns path if missing)
 * @param {string} path
 * @returns {any}
 */
/**
 * Extract Roman numeral suffix from a label (e.g., "Turret IV" -> "IV")
 * @param {string} label
 * @returns {string | null}
 */
function extractRomanNumeral(label) {
  const match = label.match(/\b([IVX]+)$/);
  return match ? match[1] : null;
}

const ROMAN_TO_INDEX = { I: 0, II: 1, III: 2, IV: 3 };

// Extract turret index (0-based) from a label that may contain any language's direction suffix or Roman numeral
function extractTurretIndex(label) {
  if (!label) return null;
  const roman = extractRomanNumeral(label);
  if (roman && ROMAN_TO_INDEX[roman] != null) return ROMAN_TO_INDEX[roman];
  // Try all loaded dictionaries to find a matching direction suffix
  for (const dict of [DICT, BUILTIN_EN]) {
    const suffixes = dict?.palette?.turret_directions;
    if (!Array.isArray(suffixes)) continue;
    for (let i = 0; i < suffixes.length; i++) {
      if (label.includes(suffixes[i])) return i;
    }
  }
  return null;
}

export function t(path, label = null) {
  const segs = path.split('.');
  let cur = DICT || BUILTIN_EN;
  for (const s of segs) {
    cur = (cur || {})[s];
    if (cur == null) return path; // fall back to key path
  }

  // For turret, use directional suffix instead of Roman numeral
  if (path === 'palette.turret' && label) {
    const idx = extractTurretIndex(label);
    if (idx != null) {
      const suffixes = (DICT || BUILTIN_EN)?.palette?.turret_directions;
      if (Array.isArray(suffixes) && suffixes[idx] != null) {
        return `${suffixes[idx]} ${cur}`;
      }
    }
  }

  // For fortress and sanctuary, append Roman numeral if label contains one
  if ((path === 'palette.fortress' || path === 'palette.sanctuary') && label) {
    const roman = extractRomanNumeral(label);
    if (roman) {
      return `${cur} ${roman}`;
    }
  }

  return cur;
}

/** @returns {string} current language code */
export function currentLang() {
  return CUR_LANG;
}

/* ---------------------------------------------
 * Sanitizer for HTML-enabled i18n strings
 * ------------------------------------------- */
/**
 * Allowlist-based sanitizer:
 * - First escape everything
 * - Then restore a small set of safe tags/attributes:
 *   Tags: b, i, em, strong, br, code, small, sup, sub, u, a
 *   <a> attributes: href (http/https/mailto/tel only), target (_self/_blank/_parent/_top),
 *                   rel (noopener noreferrer for _blank)
 * @param {string} input
 * @returns {string}
 */
function sanitizeHtml(input) {
  if (typeof input !== 'string') return '';

  // 1) escape all
  const escaped = input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // 2) restore allowlisted tags
  const unescapeAllowed = escaped
    // <br> (with optional self-closing)
    .replace(/&lt;br\s*\/?&gt;/gi, '<br>')
    // simple paired tags
    .replace(/&lt;(\/?)(b|i|em|strong|code|small|sup|sub|u)&gt;/gi, '<$1$2>')
    // <a ...>...</a>
    .replace(/&lt;a\s+([^&]*)&gt;/gi, (m, attrs) => {
      const hrefMatch = attrs.match(/href\s*=\s*"(.*?)"/i);
      const targetMatch = attrs.match(/target\s*=\s*"(.*?)"/i);
      const relMatch = attrs.match(/rel\s*=\s*"(.*?)"/i);

      let href = hrefMatch ? hrefMatch[1] : '';
      let target = targetMatch ? targetMatch[1] : '';
      let rel = relMatch ? relMatch[1] : '';

      // allow only safe schemes
      const ok = /^(https?:|mailto:|tel:)/i.test(href);
      if (!ok) href = '#';

      // normalize target and rel
      if (target && !/^(?:_self|_blank|_parent|_top)$/i.test(target)) {
        target = '_self';
      }
      if (target.toLowerCase() === '_blank' && !rel) {
        rel = 'noopener noreferrer';
      }

      const safeAttrs = [
        href ? `href="${href}"` : null,
        target ? `target="${target}"` : null,
        rel ? `rel="${rel}"` : null,
      ]
        .filter(Boolean)
        .join(' ');

      return `<a ${safeAttrs}>`;
    })
    .replace(/&lt;\/a&gt;/gi, '</a>');

  return unescapeAllowed;
}

/* ---------------------------------------------
 * DOM application
 * ------------------------------------------- */
/**
 * Check if a string contains allowlisted HTML tags.
 * Tags: b, i, em, strong, br, code, small, sup, sub, u, a
 * @param {string} s
 * @returns {boolean}
 */
function hasAllowedHtml(s) {
  if (typeof s !== 'string') return false;
  return /<(br|b|i|em|strong|code|small|sup|sub|u|a)\b|<\/(b|i|em|strong|code|small|sup|sub|u|a)>/i.test(
    s,
  );
}

/**
 * Render a key into an element, auto-detecting whether to use HTML or text.
 * If the developer wants to force HTML usage, add `data-i18n-html` to the element.
 * @param {HTMLElement} el
 * @param {string} key
 */
function renderI18n(el, key) {
  const val = t(key);
  const forceHtml = el.hasAttribute('data-i18n-html');
  if (forceHtml || hasAllowedHtml(val)) {
    el.innerHTML = sanitizeHtml(val);
  } else {
    el.textContent = val;
  }
}

/**
 * Apply i18n to the DOM:
 * - [data-i18n] → textContent or sanitized innerHTML (auto)
 * - [data-i18n-title] → title (plain text)
 * - [data-i18n-id] (legacy mapping) → auto (usageBody is HTML)
 * - Palette item labels are updated as plain text
 */
export function applyI18nToDOM() {
  // [data-i18n] : auto-detect HTML vs text
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    renderI18n(el, el.getAttribute('data-i18n'));
  });

  // [data-i18n-title] : title is always text
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.getAttribute('data-i18n-title'));
  });

  // [data-i18n-aria] : arbitrary attributes mapping: "aria-label:ui.trash.label,title:ui.trash.title"
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const pairs = (el.getAttribute('data-i18n-aria') || '').split(',');
    for (const pair of pairs) {
      const [attr, key] = pair.split(':').map((s) => s && s.trim());
      if (!attr || !key) continue;
      const val = t(key);
      if (val && typeof val === 'string') el.setAttribute(attr, val);
    }
  });

  // [data-i18n-id] : legacy mapping (unified to auto-detect)
  document.querySelectorAll('[data-i18n-id]').forEach((el) => {
    const id = el.getAttribute('data-i18n-id');
    const mapId = {
      usageTitle: 'ui.usageTitle',
      usageBody: 'ui.usage', // contains HTML
      footer_bmc: 'ui.footer.bmc',
      footer_toss: 'ui.footer.toss',
      footer_credit: 'ui.footer.credit',
    }[id];
    if (mapId) renderI18n(el, mapId);
  });

  // Palette items (plain text)
  const map = {
    hq: t('palette.hq'),
    flag: t('palette.flag'),
    trap: t('palette.trap'),
    city: t('palette.city'),
    resource: t('palette.resource'),
  };
  document.querySelectorAll('.palette-item').forEach((el) => {
    const kind = el.getAttribute('data-kind');
    const size = Number(el.getAttribute('data-size'));
    const label = map[kind] || (size ? `${size}×${size}` : '');
    const span = el.querySelector('.pi-text') || el;
    span.textContent = label;
    el.setAttribute('role', 'option');
    el.setAttribute('aria-label', label);
  });
}

/* ---------------------------------------------
 * Block label updater for locale switching
 * ------------------------------------------- */
/**
 * Update block labels to current locale.
 * - Non-editable labels are always replaced with current default.
 * - City labels: keep user-edited labels (b.customLabel === true).
 *   Replace only when the label is empty or looks like a previous default.
 * @param {{blocks?: Array<{el?:HTMLElement, kind:string, size:number, customLabel?:boolean}>}} state
 */
export function updateBlockLabelsForLocale(state) {
  if (!state?.blocks) return;

  const defaultTextFor = (kind, size, currentLabel = null) => {
    if (kind === 'hq') return t('palette.hq');
    if (kind === 'flag') return t('palette.flag');
    if (kind === 'trap') return t('palette.trap');
    if (kind === 'city') return t('palette.city');
    if (kind === 'resource') return t('palette.resource');
    if (kind === 'castle') return t('palette.castle');
    if (kind === 'turret') return t('palette.turret', currentLabel);
    if (kind === 'fortress') return t('palette.fortress', currentLabel);
    if (kind === 'sanctuary') return t('palette.sanctuary', currentLabel);
    if (kind === 'block') return `${size}×${size}`;
    return '';
  };

  // Defaults we want to auto-replace on locale switch (all palette.city translations)
  const PREV_DEFAULTS = new Set([
    'Town', // en
    '도시', // ko
    '城市', // zh-CN, zh-TW
    '都市', // ja
    'Ville', // fr
    'Stadt', // de
    'Ciudad', // es
    'Città', // it
    'Miasto', // pl
    'Cidade', // pt
    'Şehir', // tr
    'المدينة', // ar
    'เมือง', // th
    'Kota', // id
  ]);

  // Update turret labels specifically
  if (window.__turrets) {
    const turretRomans = {
      turret1: 'I',
      turret2: 'II',
      turret3: 'III',
      turret4: 'IV',
    };

    for (const [key, el] of Object.entries(window.__turrets)) {
      const labelEl = el?.querySelector?.('.label');
      if (labelEl) {
        const roman = turretRomans[key];
        labelEl.textContent = t('palette.turret', `Turret ${roman}`);
      }
    }
  }

  // Update fortress labels if they exist
  if (window.__fortresses) {
    const fortressRomans = {
      fortress1: 'I',
      fortress2: 'II',
      fortress3: 'III',
      fortress4: 'IV',
    };

    for (const [key, el] of Object.entries(window.__fortresses)) {
      const labelEl = el?.querySelector?.('.label');
      if (labelEl) {
        const roman = fortressRomans[key];
        labelEl.textContent = t('palette.fortress', `Fortress ${roman}`);
      }
    }
  }

  // Update sanctuary labels if they exist
  if (window.__sanctuaries) {
    const sanctuaryRomans = {
      sanctuary1: 'I',
      sanctuary2: 'II',
      sanctuary3: 'III',
      sanctuary4: 'IV',
      sanctuary5: 'V',
      sanctuary6: 'VI',
      sanctuary7: 'VII',
      sanctuary8: 'VIII',
      sanctuary9: 'IX',
      sanctuary10: 'X',
      sanctuary11: 'XI',
      sanctuary12: 'XII',
    };

    for (const [key, el] of Object.entries(window.__sanctuaries)) {
      const labelEl = el?.querySelector?.('.label');
      if (labelEl) {
        const roman = sanctuaryRomans[key];
        labelEl.textContent = t('palette.sanctuary', `Sanctuary ${roman}`);
      }
    }
  }

  for (const b of state.blocks) {
    const labelEl = b.el?.querySelector?.('.label');
    if (!labelEl) continue;

    // Skip turret, fortress, and sanctuary blocks - they're handled separately above
    if (b.kind === 'turret' || b.kind === 'fortress' || b.kind === 'sanctuary') continue;

    // Custom blocks show a user-given name or "W×H"; neither depends on locale
    if (b.kind === 'custom') continue;

    const next = defaultTextFor(b.kind, b.size);

    if (b.kind === 'city') {
      // Preserve user edits
      if (b.customLabel === true) continue;

      const cur = (labelEl.textContent || '').trim();
      if (!cur || PREV_DEFAULTS.has(cur)) {
        labelEl.textContent = next;
      }
    } else {
      // Always sync non-editable labels to current language
      labelEl.textContent = next;
    }
  }
}

/* ---------------------------------------------
 * Convenience: init helper (optional)
 * ------------------------------------------- */
/**
 * Optionally call this on boot:
 *   await initI18n(); // detect → load → apply
 */
export async function initI18n() {
  const lang = detectPreferredLang();
  setDirByLang(lang);
  await loadLanguageOnline(lang);
}
