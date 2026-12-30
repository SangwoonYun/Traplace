// File: app/static/js/render.js
/**
 * Rendering and viewport utilities:
 * - World sizing & centering
 * - Blue paint computation (from painter kinds)
 * - Red tile rendering (user paint)
 * - Preview & outlines
 * - Badge updates
 */

import { cellPx, state, worldCells, BASE_CELLS_X, BASE_CELLS_Y } from './state.js';
import {
  viewport,
  world,
  rot,
  tilesFillPath,
  tilesEdgePath,
  redZoneLayer,
  userTilesPath,
  outlinesLayer,
  outlinePreviewEl,
  areaPreviewEl,
  badgeCoord,
  badgeZoom,
} from './dom.js';
import {
  PAINTER_KINDS,
  cellsForKindAt,
  areaBoundingBox,
  REDZONE_KINDS,
  redZoneCellsForKindAt,
  KIND_REDZONE_RADIUS,
} from './painter.js';
import { posToCell, keyOf, clamp } from './transform.js';

/* ---------------------------------------------
 * World sizing / centering
 * ------------------------------------------- */
/**
 * Set world size in cell units and sync CSS variables used by transforms.
 * @param {number} cols
 * @param {number} rows
 */
export function setWorldSizeCells(cols, rows) {
  const c = cellPx();
  const pxW = cols * c;
  const pxH = rows * c;

  worldCells.cols = cols;
  worldCells.rows = rows;

  world.style.width = `${pxW}px`;
  world.style.height = `${pxH}px`;

  // Update CSS variables consumed by the rotated/translated layer (.rot)
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--world-w', `${pxW}px`);
  rootStyle.setProperty('--world-h', `${pxH}px`);

  // (Keep any layer resize logic here if needed)
}

/**
 * Scroll the viewport so that a given cell (cx, cy) is centered.
 * @param {number} cx
 * @param {number} cy
 */
export function centerToCell(cx, cy) {
  const m = new DOMMatrixReadOnly(getComputedStyle(rot).transform);
  const c = cellPx();
  const p = new DOMPoint(cx * c, cy * c).matrixTransform(m);

  const maxLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
  const maxTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
  const targetLeft = clamp(p.x - viewport.clientWidth / 2, 0, maxLeft);
  const targetTop = clamp(p.y - viewport.clientHeight / 2, 0, maxTop);

  viewport.scrollLeft = targetLeft;
  viewport.scrollTop = targetTop;
}

/** Center the view to the geometric center of the world. */
export function centerToWorldCenter() {
  const c = cellPx();
  const cols = Math.round(world.clientWidth / c);
  const rows = Math.round(world.clientHeight / c);

  // Center cell (0-indexed). Example: 1200×1200 → 599,599
  const cx = Math.floor(cols / 2) - 1;
  const cy = Math.floor(rows / 2) - 1;

  centerToCell(cx, cy);
}

/**
 * Center view with priority: HQ -> Trap -> World Center
 */
export function centerToInitialPosition() {
  const hqBlocks = state.blocks.filter((b) => b.kind === 'hq');
  const trapBlocks = state.blocks.filter((b) => b.kind === 'trap');

  if (hqBlocks.length > 0) {
    // Center on first HQ
    const hq = hqBlocks[0];
    const { cx, cy } = posToCell(hq.left, hq.top);
    centerToCell(cx + hq.size / 2, cy + hq.size / 2);
  } else if (trapBlocks.length > 0) {
    // Center on first Trap
    const trap = trapBlocks[0];
    const { cx, cy } = posToCell(trap.left, trap.top);
    centerToCell(cx + trap.size / 2, cy + trap.size / 2);
  } else {
    // Default: center of the world
    centerToWorldCenter();
  }
}

/* ---------------------------------------------
 * Core painters
 * ------------------------------------------- */

/** Integer cell key: much cheaper to build, look up and decode than "x,y". */
const packCell = (x, y) => y * 0x10000 + x;

/**
 * Build one SVG path covering a set of cells, merging horizontal neighbours.
 * One path per layer (instead of one element per cell) keeps the DOM small.
 * @param {Set<number>} cells packCell() keys
 * @returns {string}
 */
function cellsPath(cells) {
  const c = cellPx();
  let d = '';
  for (const k of cells) {
    if (cells.has(k - 1)) continue; // covered by the run starting further left
    let w = 1;
    while (cells.has(k + w)) w++;
    d += rectPath((k & 0xffff) * c, (k >> 16) * c, w * c, c);
  }
  return d;
}

/**
 * Build one SVG path for the border drawn inside the perimeter of a set of cells.
 * @param {Set<number>} cells packCell() keys
 * @returns {string}
 */
function perimeterPath(cells) {
  const c = cellPx();
  const t = 2; // border thickness (px)
  let d = '';
  for (const k of cells) {
    const px = (k & 0xffff) * c;
    const py = (k >> 16) * c;
    if (!cells.has(k - 0x10000)) d += rectPath(px, py, c, t);
    if (!cells.has(k + 1)) d += rectPath(px + c - t, py, t, c);
    if (!cells.has(k + 0x10000)) d += rectPath(px, py + c - t, c, t);
    if (!cells.has(k - 1)) d += rectPath(px, py, t, c);
  }
  return d;
}

const rectPath = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;

/** Position an absolutely positioned element over an inclusive cell range. */
function placeOverCells(el, { minx, miny, maxx, maxy }) {
  const c = cellPx();
  el.style.left = `${minx * c}px`;
  el.style.top = `${miny * c}px`;
  el.style.width = `${(maxx - minx + 1) * c}px`;
  el.style.height = `${(maxy - miny + 1) * c}px`;
}

/**
 * Render red zone as simple CSS rectangles for each castle/fortress/sanctuary.
 * Each block gets one rectangle covering its entire red zone area.
 */
export function renderRedZone() {
  redZoneLayer.innerHTML = '';
  const cpx = cellPx();

  for (const b of state.blocks) {
    if (!REDZONE_KINDS.has(b.kind)) continue;

    const { cx, cy } = posToCell(b.left, b.top);
    const centerCx = cx + Math.floor(b.size / 2);
    const centerCy = cy + Math.floor(b.size / 2);

    // Get red zone radius from painter config
    const edgeRange = KIND_REDZONE_RADIUS[b.kind] ?? 0;
    const halfSize = Math.floor(b.size / 2);

    // Calculate red zone bounding box
    const minX = centerCx - halfSize - edgeRange;
    const minY = centerCy - halfSize - edgeRange;
    const width = b.size + 2 * edgeRange;
    const height = b.size + 2 * edgeRange;

    // Create single rectangle for this red zone
    const rect = document.createElement('div');
    rect.className = 'redzone-rect';
    rect.style.cssText = `left:${minX * cpx}px;top:${minY * cpx}px;width:${width * cpx}px;height:${height * cpx}px`;
    redZoneLayer.appendChild(rect);
  }
}

/** Render user-painted red tiles. */
export function renderUserTiles() {
  const cells = new Set();
  for (const k of state.userPaint) {
    const [x, y] = k.split(',').map(Number);
    cells.add(packCell(x, y));
  }
  userTilesPath.setAttribute('d', cellsPath(cells));
}

/** Render dashed bounding boxes for painter areas (HQ/Flag). */
export function renderOutlines() {
  outlinesLayer.innerHTML = '';
  for (const b of state.blocks) {
    if (!PAINTER_KINDS.has(b.kind)) continue;

    const { cx, cy } = posToCell(b.left, b.top);
    const centerCx = cx + Math.floor(b.size / 2);
    const centerCy = cy + Math.floor(b.size / 2);

    const el = document.createElement('div');
    el.className = 'area-outline';
    placeOverCells(el, areaBoundingBox(b.kind, centerCx, centerCy));
    outlinesLayer.appendChild(el);
  }
}

/**
 * Recompute blue painted set from painter kinds and render tiles + outlines.
 * Block validity check is performed elsewhere (blocks.validateAllObjects).
 */
export function recomputePaint() {
  state.paintedSet = new Set();
  const cells = new Set();

  for (const b of state.blocks) {
    if (!PAINTER_KINDS.has(b.kind)) continue;

    const { cx, cy } = posToCell(b.left, b.top);
    const centerCx = cx + Math.floor(b.size / 2);
    const centerCy = cy + Math.floor(b.size / 2);

    for (const c of cellsForKindAt(b.kind, centerCx, centerCy)) {
      state.paintedSet.add(keyOf(c.x, c.y));
      cells.add(packCell(c.x, c.y));
    }
  }

  tilesFillPath.setAttribute('d', cellsPath(cells));
  tilesEdgePath.setAttribute('d', perimeterPath(cells));
  renderOutlines();
}

/**
 * Recompute red zone coverage from all castle/fortress/sanctuary blocks.
 * Similar to recomputePaint but for redZone.
 */
export function recomputeRedZone() {
  state.redZone = new Set();

  for (const b of state.blocks) {
    if (!REDZONE_KINDS.has(b.kind)) continue;

    const { cx, cy } = posToCell(b.left, b.top);
    const centerCx = cx + Math.floor(b.size / 2);
    const centerCy = cy + Math.floor(b.size / 2);

    for (const c of redZoneCellsForKindAt(b.kind, centerCx, centerCy, b.size)) {
      state.redZone.add(keyOf(c.x, c.y));
    }
  }
}

/* ---------------------------------------------
 * Preview
 * ------------------------------------------- */
/**
 * Show painter preview for a kind positioned at a snapped top-left point.
 * @param {'flag'|'hq'} kind
 * @param {number} snappedLeft
 * @param {number} snappedTop
 * @param {number} size
 */
export function showPreview(kind, snappedLeft, snappedTop, size) {
  const { cx, cy } = posToCell(snappedLeft, snappedTop);
  const centerCx = cx + Math.floor(size / 2);
  const centerCy = cy + Math.floor(size / 2);
  const box = areaBoundingBox(kind, centerCx, centerCy);

  for (const el of [areaPreviewEl, outlinePreviewEl]) {
    placeOverCells(el, box);
    el.style.display = 'block';
  }
}

/** Clear any active preview overlays. */
export function clearPreview() {
  areaPreviewEl.style.display = 'none';
  outlinePreviewEl.style.display = 'none';
}

/* ---------------------------------------------
 * Badge / HUD
 * ------------------------------------------- */
/** Update the floating badge with cursor cell and zoom percentage. */
export function updateBadge() {
  const { x, y } = state.cursorCell || { x: 599, y: 599 };
  const zoomPct = (state.zoom || 1) * 100;

  if (badgeCoord) {
    badgeCoord.textContent = `x:${x}, y:${y}`;
  }
  if (badgeZoom) {
    badgeZoom.textContent = `${zoomPct.toFixed(zoomPct < 10 ? 1 : 0)}%`;
  }
}

/* ---------------------------------------------
 * Initial layout
 * ------------------------------------------- */
/** Apply initial world size, center the view, and update badge. */
export function initialLayout() {
  setWorldSizeCells(BASE_CELLS_X, BASE_CELLS_Y);
  centerToWorldCenter();
  updateBadge();
}
