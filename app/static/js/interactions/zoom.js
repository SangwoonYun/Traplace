// File: app/static/js/interactions/zoom.js
/**
 * Zoom interactions for the rotated world.
 * - Ctrl/⌘ + Wheel: zoom with ~5% steps (½ sensitivity)
 * - Two-finger pinch: zoom (½ sensitivity)
 * - Keeps the pointer/pinch center fixed by adjusting scroll position
 * - Zoom menu on the badge: fit width, fit page and fixed levels
 * - Zooms out until the whole world fits the screen, and centers it there
 */

import { state, cellPx, worldCells } from '../state.js';
import { viewport, world, rot, trash, badgeZoom, zoomMenu } from '../dom.js';
import { clamp } from '../transform.js';
import { updateBadge } from '../render.js';

const ZOOM_MAX = 3.0;
const ZOOMED_OUT = 0.2; // below this, see .zoomed-out in base.css
const NO_GRID = 0.08; // below this, cells are smaller than 4px

/**
 * Last pivot and the local point under it. Scrolling rounds to whole pixels, which is more
 * than a cell when zoomed out, so successive steps on one spot must not measure it again.
 */
let lastPivot = null;

/** Client-space box of the viewport that no bar covers. */
function visibleBox() {
  const r = viewport.getBoundingClientRect();
  const top = Math.max(
    r.top + parseFloat(getComputedStyle(viewport).paddingTop),
    document.querySelector('.toolbar').getBoundingClientRect().bottom,
  );
  const height = Math.min(r.bottom, trash.getBoundingClientRect().top) - top;
  return { left: r.left, top, width: viewport.clientWidth, height };
}

/** Zooms at which the world (a square standing on its corner) fits the width, or entirely. */
function fitZooms() {
  const { width, height } = visibleBox();
  const diagonal = (worldCells.cols + worldCells.rows) * cellPx() * Math.SQRT1_2;
  return { width: width / diagonal, page: Math.min(width, height) / diagonal };
}

/** Scroll the center of the world to the center of the visible box. */
function centerWorld() {
  const box = visibleBox();
  const r = rot.getBoundingClientRect();
  viewport.scrollLeft += r.left + r.width / 2 - (box.left + box.width / 2);
  viewport.scrollTop += r.top + r.height / 2 - (box.top + box.height / 2);
}

/**
 * Set zoom while keeping a given client-space pivot fixed on screen.
 * @param {number} newZoom
 * @param {number} pivotClientX
 * @param {number} pivotClientY
 * @param {() => void} expand
 */
function setZoom(newZoom, pivotClientX, pivotClientY, expand) {
  const minZoom = fitZooms().page;
  newZoom = clamp(newZoom, minZoom, ZOOM_MAX);
  if (newZoom === state.zoom) return;

  // 1) Map pivot from client → local(.rot) BEFORE zoom
  const style = getComputedStyle(rot);
  const m = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
  const worldRect = world.getBoundingClientRect();
  const T = new DOMMatrix().translateSelf(worldRect.left, worldRect.top).multiply(m);
  const inv = T.inverse();
  const isSamePivot =
    lastPivot?.x === pivotClientX &&
    lastPivot.y === pivotClientY &&
    lastPivot.scrollLeft === viewport.scrollLeft &&
    lastPivot.scrollTop === viewport.scrollTop;
  const localBefore = isSamePivot
    ? lastPivot.local
    : new DOMPoint(pivotClientX, pivotClientY).matrixTransform(inv);

  // Read before zooming: the browser moves the scroll position when the world shrinks
  const { scrollLeft: prevLeft, scrollTop: prevTop } = viewport;

  // 2) Apply zoom (CSS variable)
  state.zoom = newZoom;
  world.style.setProperty('--zoom', String(state.zoom));
  rot.classList.toggle('zoomed-out', state.zoom < ZOOMED_OUT);
  rot.classList.toggle('no-grid', state.zoom < NO_GRID);
  updateBadge();

  // 3) Re-project the same local point AFTER zoom, then scroll to keep it fixed
  const m2 = new DOMMatrixReadOnly(getComputedStyle(rot).transform);
  const T2 = new DOMMatrix().translateSelf(worldRect.left, worldRect.top).multiply(m2);
  const projected = new DOMPoint(localBefore.x, localBefore.y).matrixTransform(T2);
  const dx = pivotClientX - projected.x;
  const dy = pivotClientY - projected.y;

  const left = prevLeft - dx;
  const top = prevTop - dy;
  viewport.scrollLeft = clamp(left, 0, world.scrollWidth - viewport.clientWidth);
  viewport.scrollTop = clamp(top, 0, world.scrollHeight - viewport.clientHeight);

  const { scrollLeft, scrollTop } = viewport;
  const reached = Math.abs(scrollLeft - left) <= 1 && Math.abs(scrollTop - top) <= 1;
  lastPivot = reached
    ? { x: pivotClientX, y: pivotClientY, local: localBefore, scrollLeft, scrollTop }
    : null;
  if (newZoom === minZoom) centerWorld();

  expand();
}

/**
 * Open the zoom menu from the badge and apply the chosen level.
 * @param {() => void} expand
 */
function setupZoomMenu(expand) {
  const show = (on) => {
    zoomMenu.hidden = !on;
    badgeZoom.setAttribute('aria-expanded', String(on));
  };

  badgeZoom.addEventListener('click', () => show(zoomMenu.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!zoomMenu.contains(e.target) && !badgeZoom.contains(e.target)) show(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') show(false);
  });

  zoomMenu.addEventListener('click', (e) => {
    const level = e.target.closest('button')?.dataset.zoom;
    if (!level) return;
    show(false);

    const box = visibleBox();
    const fit = fitZooms()[level];
    setZoom(fit ?? Number(level), box.left + box.width / 2, box.top + box.height / 2, expand);
    if (fit) centerWorld();
  });
}

/**
 * Wire up zoom handlers (wheel + pinch + menu).
 * @param {() => void} expand Callback to attempt auto-expansion when near edges
 */
export function setupZoom(expand) {
  setupZoomMenu(expand);

  /* ---------------- Ctrl/⌘ + Wheel zoom ---------------- */
  viewport.addEventListener(
    'wheel',
    (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();

      // ~5% step per wheel notch, half sensitivity
      const factor = Math.pow(1.05, -Math.sign(e.deltaY));
      setZoom(state.zoom * factor, e.clientX, e.clientY, expand);
    },
    { passive: false },
  );

  /* ---------------- Two-finger pinch zoom ---------------- */
  const touches = new Map(); // pointerId -> {x,y}
  let pinchStart = null; // {dist, zoom, centerX, centerY}

  function lockTouchAction() {
    if (viewport.dataset.taSaved !== '1') {
      viewport.dataset.taSaved = '1';
      viewport.dataset.taPrev = viewport.style.touchAction || '';
    }
    viewport.style.touchAction = 'none';
  }

  function restoreTouchAction() {
    if (touches.size <= 1 && viewport.dataset.taSaved === '1') {
      viewport.style.touchAction = viewport.dataset.taPrev || '';
      delete viewport.dataset.taPrev;
      delete viewport.dataset.taSaved;
    }
  }

  function updatePinchZoom() {
    if (touches.size !== 2) return;

    const pts = [...touches.values()];
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    const dist = Math.hypot(dx, dy);
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;

    if (!pinchStart) {
      pinchStart = { dist, zoom: state.zoom, centerX: cx, centerY: cy };
      return;
    }

    // Convert raw scale to half sensitivity
    const raw = dist / (pinchStart.dist || 1);
    const scaled = 1 + (raw - 1) * 0.5;

    setZoom(pinchStart.zoom * scaled, cx, cy, expand);
  }

  function endTouch(e) {
    if (touches.has(e.pointerId)) {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinchStart = null;
      restoreTouchAction();
    }
  }

  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        window.__cancelPan?.();
        pinchStart = null;
        lockTouchAction();
      }
      updatePinchZoom();
    }
  });

  viewport.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        e.preventDefault();
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        updatePinchZoom();
      }
    },
    { passive: false },
  );

  viewport.addEventListener('pointerup', endTouch);
  viewport.addEventListener('pointercancel', endTouch);
  viewport.addEventListener('pointerout', endTouch);
  viewport.addEventListener('pointerleave', endTouch);
}
