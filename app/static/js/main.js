// File: app/static/js/main.js
/**
 * App bootstrap:
 * - Initialize layout, i18n, counters
 * - Restore state from URL
 * - Wire up interactions (drag/pan/zoom/tile toggle/cursor/info)
 * - Kick off initial render + history snapshot
 */

import {
  initialLayout,
  renderUserTiles,
  renderRedZone,
  recomputePaint,
  updateBadge,
  setWorldSizeCells,
  centerToInitialPosition,
} from './render.js';
import { setupPaletteDrag, makeMovable } from './interactions/drag.js';
import { setupPan } from './interactions/pan.js';
import { setupZoom } from './interactions/zoom.js';
import { setupTileToggle } from './interactions/tileToggle.js';
import { setupCursorBadge } from './interactions/cursor.js';
import { setupCoordJump } from './interactions/coordJump.js';
import { setupRemoteControl } from './interactions/remote.js';
import { validateAllObjects, createBlock } from './blocks.js';
import { expand } from './interactions/expand.js';
import {
  parseFromURL,
  saveToURLImmediate,
  expandHash,
  updateURLWithSerialized,
} from './urlState.js';
import { state, cellPx, refreshCellPx, blockByEl, BASE_CELLS_X, BASE_CELLS_Y } from './state.js';
import { setupActions, setTitles } from './actions.js';
import { setupAllianceImport } from './allianceImport.js';
import { setupSkins } from './skins.js';
import { setupViewToggle } from './viewToggle.js';
import { btnCoords, btnTerrain } from './dom.js';
import { initHistoryWithCurrent } from './history.js';
import {
  detectPreferredLang,
  loadLanguageOnline,
  currentLang,
  t,
  updateBlockLabelsForLocale,
} from './i18n.js';
import { WORLD_LAYOUT } from './worldBlocks.js';
import { initCounters, updateAllCounts } from './counters.js';
import { enableDragScroll } from './interactions/hscroll.js';
import { initContextMenu } from './interactions/contextMenu.js';

/* ---------------------------------------------
 * Helper Functions
 * ------------------------------------------- */

/**
 * Update legal page links with current language parameter
 * @param {string} lang - Current language code
 */
function updateLegalLinks(lang) {
  const privacyLink = document.querySelector('a[data-i18n="ui.footer.privacy"]');
  const termsLink = document.querySelector('a[data-i18n="ui.footer.terms"]');

  if (privacyLink) {
    const privacyUrl = new URL(privacyLink.href);
    privacyUrl.searchParams.set('lang', lang);
    privacyLink.href = privacyUrl.toString();
  }

  if (termsLink) {
    const termsUrl = new URL(termsLink.href);
    termsUrl.searchParams.set('lang', lang);
    termsLink.href = termsUrl.toString();
  }
}

/* ---------------------------------------------
 * Bootstrap
 * ------------------------------------------- */

/** Initialize app once the DOM is ready (don't wait for images or analytics). */
document.addEventListener('DOMContentLoaded', async () => {
  /* ---------------------------------------------
   * Initial layout + counters
   * ------------------------------------------- */
  initialLayout();
  initCounters();

  /* ---------------------------------------------
   * i18n (temporarily disable palette hit-testing)
   * ------------------------------------------- */
  const palette = document.getElementById('palette');
  const prevPointerEvents = palette?.style.pointerEvents;
  try {
    if (palette) palette.style.pointerEvents = 'none';

    const lang = detectPreferredLang();
    await loadLanguageOnline(lang);
    updateBlockLabelsForLocale(state);
  } finally {
    if (palette) palette.style.pointerEvents = prevPointerEvents ?? '';
  }

  enableDragScroll(palette);

  // Bind language selector
  const sel = document.getElementById('langSelect');
  if (sel) {
    // Make sure currentLang is reflected in the selector
    sel.value = currentLang();
    sel.addEventListener('change', async () => {
      await loadLanguageOnline(sel.value);
      updateBlockLabelsForLocale(state);
      setTitles(); // refresh tooltips / shortcut labels
      updateLegalLinks(currentLang()); // Update footer legal links
    });
  }

  // Initial update of legal links
  updateLegalLinks(currentLang());

  /* ---------------------------------------------
   * Setup usage section toggle
   * ------------------------------------------- */
  const usageToggle = document.getElementById('usageToggle');
  const usageContent = document.getElementById('usageContent');

  if (usageToggle && usageContent) {
    // Load saved state from localStorage (default: collapsed)
    const savedState = localStorage.getItem('usageExpanded');

    // If user previously expanded it, restore that state
    if (savedState === 'true') {
      usageContent.classList.remove('collapsed');
      usageToggle.setAttribute('aria-expanded', 'true');
    }

    usageToggle.addEventListener('click', () => {
      const isExpanded = usageToggle.getAttribute('aria-expanded') === 'true';
      const newExpandedState = !isExpanded;

      usageToggle.setAttribute('aria-expanded', newExpandedState);
      usageContent.classList.toggle('collapsed');

      // Save expanded state to localStorage
      localStorage.setItem('usageExpanded', newExpandedState);
    });
  }

  /* ---------------------------------------------
   * Create fixed world landmarks
   * ------------------------------------------- */
  state._restoring = true;
  const c = cellPx();
  for (const { kind, size, cx, cy, name } of WORLD_LAYOUT) {
    const wrap = kind === 'outpost'; // long names on a small block
    createBlock(kind, size, cx * c, cy * c, undefined, undefined, true, name, 14, wrap);
  }
  state._restoring = false;

  // Apply i18n to the newly created blocks (castle, turret, fortress, sanctuary, outpost)
  updateBlockLabelsForLocale(state);

  /* ---------------------------------------------
   * Restore from URL (blocks + red tiles)
   * ------------------------------------------- */
  // Compressed links become ordinary v2 ones here, so nothing else has to know them
  const hash = location.hash.slice(1);
  try {
    const expanded = await expandHash(hash);
    if (expanded !== hash) updateURLWithSerialized(expanded);
  } catch (err) {
    console.error('Compressed link error:', err);
    alert(t('msg.linkOpenFailed'));
  }

  const parsed = parseFromURL();

  // Track if we converted any legacy blocks
  let hasLegacyBlocks = false;

  if (parsed?.blocks?.length) {
    state._restoring = true;
    for (const it of parsed.blocks) {
      // Check if this was a legacy block (converted to custom)
      if (it.kind === 'custom' && it.width === it.height && !it.label) {
        hasLegacyBlocks = true;
      }

      const c = cellPx();
      const left = it.cx * c;
      const top = it.cy * c;
      const el = createBlock(
        it.kind,
        it.size,
        left,
        top,
        it.width,
        it.height,
        false,
        null,
        it.fontSize,
        it.wordWrap,
        it.skin,
      );

      // Restore city and custom block labels if present
      if ((it.kind === 'city' || it.kind === 'custom') && it.label) {
        const lbl = el.querySelector('.label');
        if (lbl) lbl.textContent = it.label;
        if (it.kind === 'custom') blockByEl.get(el).customLabel = true;
      }

      makeMovable(el);
    }
    state._restoring = false;
  }

  if (parsed?.red?.length) {
    state.userPaint = new Set(parsed.red);
    renderUserTiles();
  }

  updateAllCounts();

  // If we converted legacy blocks, update the URL to reflect the conversion
  if (hasLegacyBlocks) {
    saveToURLImmediate();
  }

  // Center view based on priority: HQ -> Trap -> World Center
  centerToInitialPosition();

  /* ---------------------------------------------
   * Interactions
   * ------------------------------------------- */
  setupPaletteDrag();
  setupPan(expand);
  setupZoom(expand);
  setupTileToggle();
  setupCursorBadge();
  setupCoordJump();
  setupActions();
  setupAllianceImport();
  setupSkins();
  setupViewToggle(btnCoords, 'show-coords', 'showCoords');
  setupViewToggle(btnTerrain, 'show-terrain', 'showTerrain');
  setupRemoteControl();
  initContextMenu();

  /* ---------------------------------------------
   * Initial render & validation
   * ------------------------------------------- */
  recomputePaint();
  renderRedZone();
  renderUserTiles();
  validateAllObjects();

  /* ---------------------------------------------
   * History: initial snapshot
   * ------------------------------------------- */
  initHistoryWithCurrent();
});

/* ---------------------------------------------
 * Visual viewport height variable (--app-vh)
 *  - Prevents 100vh white mask under mobile browser toolbars
 *  - Always stores px (e.g., "734px")
 * ------------------------------------------- */
function updateAppVhVar() {
  const vv = window.visualViewport;
  const h = Math.max(0, Math.floor(vv?.height || window.innerHeight));
  document.documentElement.style.setProperty('--app-vh', `${h}px`);
}

// Initialize once on load
updateAppVhVar();

// Keep in sync with viewport/toolbars movement
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    updateAppVhVar();
    // Layout depends on viewport height; keep world & overlays consistent
    requestAnimationFrame(relayoutForCellChange);
  });
  window.visualViewport.addEventListener('scroll', () => {
    // Some browsers change visual viewport on scroll (address bar hides/shows)
    updateAppVhVar();
    requestAnimationFrame(relayoutForCellChange);
  });
}

/* ---------------------------------------------
 * Resize / orientationchange reflow
 *  - Keep world pixel size in sync with dynamic --cell
 *  - Prevent stale scroll clamp after media query changes
 * ------------------------------------------- */
let resizeTimeout = null;
function relayoutForCellChange() {
  // Everything below depends only on the cell size; skip the repaint if unchanged
  const prevCell = cellPx();
  if (refreshCellPx() === prevCell) return;

  // Recompute world px size against the latest cellPx()
  setWorldSizeCells(BASE_CELLS_X, BASE_CELLS_Y);
  // Repaint overlays
  renderRedZone();
  renderUserTiles();
  recomputePaint();
  // Keep badge up to date
  updateBadge();
}

window.addEventListener('resize', () => {
  // Debounce to avoid excessive reflows
  if (resizeTimeout) clearTimeout(resizeTimeout);
  resizeTimeout = setTimeout(() => {
    requestAnimationFrame(relayoutForCellChange);
  }, 150);
});

window.addEventListener('orientationchange', () => {
  // Some mobile browsers fire resize later; do one pass immediately
  updateAppVhVar();
  if (resizeTimeout) clearTimeout(resizeTimeout);
  requestAnimationFrame(relayoutForCellChange);
});
