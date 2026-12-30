// File: app/static/js/exportPNG.js
/**
 * Export the current world view to a PNG that matches the on-screen projection.
 *
 * Pipeline:
 *  1) Determine the cells to show: the traps and their surroundings, or the whole board
 *  2) Compute canvas bbox in projected screen space (matching CSS transform without zoom)
 *  3) Draw terrain (if shown), grid, red paint, blue paint + outlines, painter dashed areas, blocks + labels
 *  4) Return a PNG Blob
 */

import { state, cellPx, worldCells } from './state.js';
import { world } from './dom.js';
import { PAINTER_KINDS, cellsForKindAt, areaBoundingBox } from './painter.js';
import { recomputeRedZone } from './render.js';
import { posToCell } from './transform.js';
import { defaultLabel } from './i18n.js';
import { skinOf, skinsShown, loadSkinImages } from './skins.js';
import { isShown } from './viewToggle.js';

/* ================= PNG metadata utils ================= */

/**
 * Add a tEXt chunk to PNG data with a keyword-text pair.
 * @param {ArrayBuffer} pngData Original PNG file data
 * @param {string} keyword Metadata keyword (e.g., "URI")
 * @param {string} text Metadata text value
 * @returns {ArrayBuffer} New PNG with tEXt chunk inserted
 */
function addPngTextChunk(pngData, keyword, text) {
  const view = new Uint8Array(pngData);

  // PNG signature: 8 bytes
  const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  // Verify PNG signature
  for (let i = 0; i < 8; i++) {
    if (view[i] !== PNG_SIGNATURE[i]) {
      throw new Error('Invalid PNG signature');
    }
  }

  // Encode keyword and text as Latin-1
  const keywordBytes = new TextEncoder().encode(keyword);
  const textBytes = new TextEncoder().encode(text);

  // tEXt chunk: keyword + null separator + text
  const chunkData = new Uint8Array(keywordBytes.length + 1 + textBytes.length);
  chunkData.set(keywordBytes, 0);
  chunkData[keywordBytes.length] = 0; // null separator
  chunkData.set(textBytes, keywordBytes.length + 1);

  // Chunk type "tEXt"
  const chunkType = new Uint8Array([116, 69, 88, 116]); // "tEXt"

  // Calculate CRC32 for type + data
  const crc = crc32(new Uint8Array([...chunkType, ...chunkData]));

  // Build tEXt chunk: length (4) + type (4) + data + crc (4)
  const chunkLength = chunkData.length;
  const chunk = new Uint8Array(4 + 4 + chunkLength + 4);
  const dv = new DataView(chunk.buffer);

  dv.setUint32(0, chunkLength, false); // big-endian length
  chunk.set(chunkType, 4);
  chunk.set(chunkData, 8);
  dv.setUint32(8 + chunkLength, crc, false); // big-endian CRC

  // Insert tEXt chunk after IHDR (which is always first chunk after signature)
  // PNG structure: signature (8) + IHDR chunk (25 typically)
  // We'll insert after the first chunk (IHDR)

  const pos = 8; // skip signature
  const ihdrLength = new DataView(view.buffer).getUint32(pos, false);
  const afterIHDR = pos + 4 + 4 + ihdrLength + 4; // length + type + data + crc

  // Build new PNG: signature + IHDR + tEXt + rest
  const result = new Uint8Array(view.length + chunk.length);
  result.set(view.subarray(0, afterIHDR), 0);
  result.set(chunk, afterIHDR);
  result.set(view.subarray(afterIHDR), afterIHDR + chunk.length);

  return result.buffer;
}

/**
 * Calculate CRC32 checksum (PNG uses this for chunk integrity).
 * @param {Uint8Array} data
 * @returns {number}
 */
function crc32(data) {
  const table = getCRC32Table();
  let crc = 0xffffffff;

  for (let i = 0; i < data.length; i++) {
    const byte = data[i];
    const index = (crc ^ byte) & 0xff;
    crc = (crc >>> 8) ^ table[index];
  }

  return crc ^ 0xffffffff;
}

/**
 * Generate CRC32 lookup table (cached).
 */
let crcTable = null;
function getCRC32Table() {
  if (crcTable) return crcTable;

  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c;
  }
  return crcTable;
}

/* ================= Common utils ================= */

const k = Math.SQRT1_2; // √2/2

/**
 * Read a CSS variable from :root, with a fallback.
 * @param {string} name CSS var name (e.g., "--bg")
 * @param {string} fallback Fallback value if var is empty
 */
function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Resolve CSS color string to [r,g,b,a] using a tiny canvas. */
function cssColorToRgbaTuple(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a]; // a is 0..255
}

/** Trim outer edges that are exactly the background color; returns a new canvas if trimmed. */
function trimCanvasByBackground(inCanvas, bgColor) {
  const w = inCanvas.width;
  const h = inCanvas.height;
  if (!w || !h) return inCanvas;

  const ctx = inCanvas.getContext('2d');

  // Try to get image data - this can fail if canvas is too large
  let data;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch (e) {
    // If getImageData fails (e.g., out of memory), return the original canvas without trimming
    console.warn('Failed to trim canvas (likely too large):', e.message);
    return inCanvas;
  }

  const [br, bg, bb, ba] = cssColorToRgbaTuple(bgColor);

  // Helper: test pixel at (x, y) equals background
  const isBg = (x, y) => {
    const i = (y * w + x) * 4;
    return data[i + 0] === br && data[i + 1] === bg && data[i + 2] === bb && data[i + 3] === ba;
  };

  // Find bounds (minX, minY, maxX, maxY) where pixel != background
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;

  // Scan rows/cols; early breaks keep it linear-ish in practice
  for (let y = 0; y < h; y++) {
    let rowHasInk = false;
    for (let x = 0; x < w; x++) {
      if (!isBg(x, y)) {
        rowHasInk = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    if (rowHasInk) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  // If nothing drawn (shouldn't happen), return original
  if (maxX < 0 || maxY < 0) return inCanvas;

  // Add a tiny 1px safety padding
  minX = Math.max(0, minX - 1);
  minY = Math.max(0, minY - 1);
  maxX = Math.min(w - 1, maxX + 1);
  maxY = Math.min(h - 1, maxY + 1);

  const outW = maxX - minX + 1;
  const outH = maxY - minY + 1;

  // If already tight, return original
  if (outW === w && outH === h) return inCanvas;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  octx.drawImage(inCanvas, minX, minY, outW, outH, 0, 0, outW, outH);
  return out;
}

/** Compute blue painted union (flag/HQ) in real-time, excluding immutable blocks. */
function computePaintedSet() {
  const set = new Set();
  for (const b of state.blocks) {
    // Skip immutable blocks
    if (b.immutable) continue;
    if (!PAINTER_KINDS.has(b.kind)) continue;
    const { cx, cy } = posToCell(b.left, b.top);
    const centerCx = cx + Math.floor(b.size / 2);
    const centerCy = cy + Math.floor(b.size / 2);
    for (const c of cellsForKindAt(b.kind, centerCx, centerCy)) {
      set.add(`${c.x},${c.y}`);
    }
  }
  return set;
}

/**
 * Collect all cells covered by placed blocks (their footprint), excluding immutable blocks.
 * @returns {Set<string>}
 */
function cellsCoveredByBlocks() {
  const out = new Set();
  for (const b of state.blocks) {
    // Skip immutable blocks
    if (b.immutable) continue;
    const { cx, cy } = posToCell(b.left, b.top);
    const width = b.kind === 'custom' ? b.width || b.size : b.size;
    const height = b.kind === 'custom' ? b.height || b.size : b.size;
    for (let y = cy; y < cy + height; y++) {
      for (let x = cx; x < cx + width; x++) {
        out.add(`${x},${y}`);
      }
    }
  }
  return out;
}

/**
 * Bounding box of all used cells (painter union, block coverage), excluding red paint
 * (userPaint) and immutable blocks. Null if nothing is used.
 * @param {Set<string>} painted
 */
function usedCellsBBox(painted) {
  const used = new Set([...painted, ...cellsCoveredByBlocks()]);
  if (!used.size) return null;

  let minx = Infinity,
    miny = Infinity,
    maxx = -Infinity,
    maxy = -Infinity;
  for (const key of used) {
    const [x, y] = key.split(',').map(Number);
    if (x < minx) minx = x;
    if (y < miny) miny = y;
    if (x > maxx) maxx = x;
    if (y > maxy) maxy = y;
  }
  return { minx, miny, maxx, maxy };
}

/** Cells shown around the traps; nearly all cities of an alliance are this close. */
const TRAP_MARGIN = 12;

/** Bounding box of the traps with their surroundings, or null without traps. */
function trapsBBox() {
  const traps = state.blocks.filter((b) => b.kind === 'trap');
  if (!traps.length) return null;
  const cells = traps.map((b) => ({ ...posToCell(b.left, b.top), size: b.size }));
  return {
    minx: Math.min(...cells.map(({ cx }) => cx)) - TRAP_MARGIN,
    miny: Math.min(...cells.map(({ cy }) => cy)) - TRAP_MARGIN,
    maxx: Math.max(...cells.map(({ cx, size }) => cx + size - 1)) + TRAP_MARGIN,
    maxy: Math.max(...cells.map(({ cy, size }) => cy + size - 1)) + TRAP_MARGIN,
  };
}

/**
 * Decide what the image shows. Null if the board is empty.
 * - `view`: the cells the image is fitted to: the traps, or the whole board without traps
 * - `draw`: the cells to draw. `view` is a diamond in the image, so with traps this also
 *   covers the corners around it.
 * @param {Set<string>} painted
 */
export function exportBounds(painted) {
  const view = trapsBBox();
  if (!view) {
    const used = usedCellsBBox(painted);
    return used && { view: used, draw: used };
  }
  const cornerX = Math.ceil((view.maxy - view.miny + 1) / 2);
  const cornerY = Math.ceil((view.maxx - view.minx + 1) / 2);
  const draw = {
    minx: Math.max(0, view.minx - cornerX),
    miny: Math.max(0, view.miny - cornerY),
    maxx: Math.min(worldCells.cols - 1, view.maxx + cornerX),
    maxy: Math.min(worldCells.rows - 1, view.maxy + cornerY),
  };
  return { view, draw };
}

/** Immutable blocks (landmarks) that overlap the given cells. */
function immutableBlocksIn({ minx, miny, maxx, maxy }) {
  return state.blocks.filter((b) => {
    if (!b.immutable) return false;
    const { cx, cy } = posToCell(b.left, b.top);
    return cx <= maxx && cx + b.size > minx && cy <= maxy && cy + b.size > miny;
  });
}

/* ---------------------------------------------
 * Stroke helpers & block style
 * ------------------------------------------- */

/**
 * Stroke only the outer perimeter of a painted cell (blue region),
 * i.e., draw edges that have no neighbor in the set.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Set<string>} set painted set (x,y as "x,y")
 * @param {number} x cell x
 * @param {number} y cell y
 * @param {string} color stroke color
 * @param {number} [lineWidth=2]
 * @param {boolean} [dashed=false]
 */
function strokeCellPerimeter(ctx, set, x, y, color, lineWidth = 2, dashed = false) {
  const has = (xx, yy) => set.has(`${xx},${yy}`);
  const c = cellPx();
  const px = x * c,
    py = y * c;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([6, 6]);

  if (!has(x, y - 1)) {
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + c, py);
    ctx.stroke();
  }
  if (!has(x + 1, y)) {
    ctx.beginPath();
    ctx.moveTo(px + c, py);
    ctx.lineTo(px + c, py + c);
    ctx.stroke();
  }
  if (!has(x, y + 1)) {
    ctx.beginPath();
    ctx.moveTo(px, py + c);
    ctx.lineTo(px + c, py + c);
    ctx.stroke();
  }
  if (!has(x - 1, y)) {
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px, py + c);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Return block fill/stroke styles based on validity against the painted set.
 * @param {{left:number, top:number, size:number, kind:string, el?:HTMLElement}} b
 * @param {Set<string>} paintedSet
 * @returns {{fill:string, stroke:string}}
 */
function styleForBlock(b, paintedSet) {
  // If block element exists, read actual computed styles
  if (b.el) {
    const computed = getComputedStyle(b.el);
    return {
      fill: computed.backgroundColor || cssVar('--ok-bg', '#fafafa'),
      stroke: computed.borderColor || cssVar('--ok-border', '#555'),
    };
  }

  // Fallback: use CSS variables based on kind and validity
  if (b.kind === 'resource') {
    return {
      fill: cssVar('--resource-bg', '#ffe5e5'),
      stroke: cssVar('--resource-border', '#d00000'),
    };
  }
  const { cx, cy } = posToCell(b.left, b.top);
  let invalid = false;
  for (let y = cy; y < cy + b.size && !invalid; y++) {
    for (let x = cx; x < cx + b.size; x++) {
      if (!paintedSet.has(`${x},${y}`)) {
        invalid = true;
        break;
      }
    }
  }
  if (invalid) {
    return {
      fill: cssVar('--warn-bg', '#ffe9e9'),
      stroke: cssVar('--warn-border', '#cc1e1e'),
    };
  }
  return {
    fill: cssVar('--ok-bg', '#fafafa'),
    stroke: cssVar('--ok-border', '#555'),
  };
}

/* ===== Same transform as screen (excluding zoom) =====
 * CSS: translate(W·k, (W+H)·k) rotate(45deg) scale(-1)
 * Linear part L = -R = [[-k, +k], [-k, -k]]
 */
function linearForWorld() {
  return { a: -k, b: -k, c: +k, d: -k };
}

/**
 * Raw projection (without additional shift) from world coords (X,Y) to canvas coords.
 * @param {number} W world width in px
 * @param {number} H world height in px
 * @param {number} X world x
 * @param {number} Y world y
 */
function projectRaw(W, H, X, Y) {
  const { a, b, c, d } = linearForWorld();
  const e = W * k;
  const f = (W + H) * k;
  return { x: a * X + c * Y + e, y: b * X + d * Y + f };
}

/**
 * Given a crop rectangle in un-rotated world coords, project the 4 corners,
 * compute the screen-space bbox, and the shift offsets to place minX/minY at (margin, margin).
 * @param {number} offX
 * @param {number} offY
 * @param {number} widthPx
 * @param {number} heightPx
 * @returns {{boxW:number,boxH:number,shiftX:number,shiftY:number,W:number,H:number}}
 */
function computeCanvasBoxAndShift(offX, offY, widthPx, heightPx) {
  const W = world.clientWidth;
  const H = world.clientHeight;

  const P = [
    [offX, offY],
    [offX + widthPx, offY],
    [offX, offY + heightPx],
    [offX + widthPx, offY + heightPx],
  ];

  const proj = P.map(([x, y]) => projectRaw(W, H, x, y));

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of proj) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  // Slight margin to avoid AA clipping
  const margin = 1;

  const boxW = Math.ceil(maxX - minX) + margin * 2;
  const boxH = Math.ceil(maxY - minY) + margin * 2;

  const shiftX = margin - minX;
  const shiftY = margin - minY;

  return { boxW, boxH, shiftX, shiftY, W, H };
}

/**
 * Project a point using the world linear transform with the computed shift applied.
 * Useful to render labels horizontally (resetting the canvas transform).
 */
function projectWithShift(W, H, shiftX, shiftY, X, Y) {
  const { a, b, c, d } = linearForWorld();
  const e = W * k + shiftX;
  const f = (W + H) * k + shiftY;
  return { x: a * X + c * Y + e, y: b * X + d * Y + f };
}

/** Text shown on the block, which is already localized and includes user edits. */
function labelText(b) {
  const shown = (b.el?.querySelector('.label')?.textContent || '').trim();
  return shown || defaultLabel(b.kind, b.size);
}

/**
 * Draw label text with support for font size and word wrap.
 * With `skinH` (block height in px) it sits at the bottom of the block, outlined,
 * like the label of a city shown with its skin (see blocks.css).
 * `info` are extra, smaller lines below the text.
 */
function drawLabel(
  ctx,
  text,
  x,
  y,
  maxWidth,
  fontSize = 14,
  wordWrap = false,
  dpr = 1,
  skinH = 0,
  info = [],
) {
  if (!text) return;

  ctx.save();
  // Ensure we are working in logical pixels for coordinates and content
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Use a slightly larger line height and explicit font stack
  const fSize = Number(fontSize) || 14;
  const labelFont = (px) =>
    `bold ${px}px system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif`;
  ctx.font = labelFont(fSize);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = skinH ? '#fff' : '#333';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';

  const lineHeight = fSize * 1.3;
  const drawLine = (line, lineY) => {
    if (skinH) ctx.strokeText(line, x, lineY);
    ctx.fillText(line, x, lineY);
  };

  const lines = [];
  if (!wordWrap) {
    lines.push(text);
  } else {
    // Robust multi-line wrapping with word breaking
    const words = text.split(/\s+/);
    let currentLine = '';

    const maxW = Math.max(20, maxWidth - 4); // some padding

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const testLine = currentLine ? currentLine + ' ' + word : word;

      if (ctx.measureText(testLine).width <= maxW) {
        currentLine = testLine;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          // Word itself is too wide, must break it character by character
          let fragment = '';
          for (const char of word) {
            if (ctx.measureText(fragment + char).width <= maxW) {
              fragment += char;
            } else {
              if (fragment) lines.push(fragment);
              fragment = char;
            }
          }
          currentLine = fragment;
        }

        // Final check for the new currentLine
        if (ctx.measureText(currentLine).width > maxW) {
          // should not happen with character breaking, but for safety:
          lines.push(currentLine);
          currentLine = '';
        }
      }
    }
    if (currentLine) lines.push(currentLine);
  }

  const totalHeight = (lines.length + info.length) * lineHeight;
  const padding = wordWrap ? 4 : 0;
  const top = skinH ? y + skinH / 2 - padding - totalHeight : y - totalHeight / 2;
  let lineY = top + lineHeight / 2;

  for (const line of lines) {
    drawLine(line, lineY);
    lineY += lineHeight;
  }
  ctx.font = labelFont(fSize * 0.85);
  for (const line of info) {
    drawLine(line, lineY);
    lineY += lineHeight;
  }
  ctx.restore();
}

/** Terrain as inclusive cell ranges on both axes, stacked from the bottom, as in grid.css. */
const TERRAIN = [
  { min: 0, max: 1199, color: '--paint-barren' },
  { min: 300, max: 899, color: '--paint-plain' },
  { min: 450, max: 749, color: '--paint-rich' },
  { min: 552, max: 647, color: '--paint-ruins' },
];

/** Fill the terrain within the drawn cells. */
function drawTerrain(ctx, { minx, miny, maxx, maxy }) {
  const c = cellPx();
  for (const { min, max, color } of TERRAIN) {
    const x = Math.max(min, minx);
    const y = Math.max(min, miny);
    const w = Math.min(max, maxx) - x + 1;
    const h = Math.min(max, maxy) - y + 1;
    if (w <= 0 || h <= 0) continue;
    ctx.fillStyle = cssVar(color, '#fff');
    ctx.fillRect(x * c, y * c, w * c, h * c);
  }
}

/* ---------------------------------------------
 * Main: PNG export
 * ------------------------------------------- */

export async function exportPNG() {
  const painted = computePaintedSet(); // blue (from non-immutable painters)
  const bounds = exportBounds(painted);
  if (!bounds) throw new Error('No used grid. Place objects or paint before exporting.');

  const { view, draw } = bounds;
  const { minx, miny, maxx, maxy } = draw;
  const immutableBlocks = immutableBlocksIn(draw);
  const cellSize = cellPx();

  const gridColor = cssVar('--grid-bold', '#d0d0d0');
  const bgColor = cssVar('--bg', '#ffffff');
  const blueFill = cssVar('--paint-blue', 'rgba(66,133,244,0.25)');
  const blueEdge = cssVar('--paint-blue-border', 'rgba(66,133,244,0.9)');
  const redFill = cssVar('--paint-red', 'rgba(220,20,60,0.35)');

  // Drawn region in unrotated space
  const offX = minx * cellSize;
  const offY = miny * cellSize;
  const widthCells = maxx - minx + 1;
  const heightCells = maxy - miny + 1;
  const widthPx = widthCells * cellSize;
  const heightPx = heightCells * cellSize;

  // Canvas box & shift
  const { boxW, boxH, shiftX, shiftY, W, H } = computeCanvasBoxAndShift(
    view.minx * cellSize,
    view.miny * cellSize,
    (view.maxx - view.minx + 1) * cellSize,
    (view.maxy - view.miny + 1) * cellSize,
  );

  const dpr = window.devicePixelRatio || 1;

  // Calculate canvas dimensions with DPR, capped to avoid memory spikes on
  // retina displays with large layouts (e.g. DPR=2 + huge map → 10k+ px).
  const MAX_CANVAS_PX = 4096;
  const rawWidth = Math.max(1, Math.floor(boxW * dpr));
  const rawHeight = Math.max(1, Math.floor(boxH * dpr));
  const scaleFactor = Math.min(1, MAX_CANVAS_PX / Math.max(rawWidth, rawHeight));
  const canvasWidth = Math.max(1, Math.floor(rawWidth * scaleFactor));
  const canvasHeight = Math.max(1, Math.floor(rawHeight * scaleFactor));
  const effectiveDpr = dpr * scaleFactor;

  // Draw on a work canvas first (we may trim it later)
  const work = document.createElement('canvas');
  work.width = canvasWidth;
  work.height = canvasHeight;
  const ctx = work.getContext('2d');

  // Check if context creation failed (can happen with very large canvases)
  if (!ctx) {
    throw new Error('Failed to create canvas context. Export area may be too large.');
  }

  ctx.scale(effectiveDpr, effectiveDpr);

  // Background
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, boxW, boxH);

  // Apply same transform as screen + shift, multiplied by effective DPR
  const { a, b, c, d } = linearForWorld();
  const e = W * k + shiftX;
  const f = (W + H) * k + shiftY;
  ctx.setTransform(
    a * effectiveDpr,
    b * effectiveDpr,
    c * effectiveDpr,
    d * effectiveDpr,
    e * effectiveDpr,
    f * effectiveDpr,
  );

  if (isShown('show-terrain')) drawTerrain(ctx, draw);

  /* 1) Grid major lines */
  ctx.save();
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  for (let x = offX; x <= offX + widthPx + 0.1; x += cellSize) {
    ctx.beginPath();
    ctx.moveTo(x, offY);
    ctx.lineTo(x, offY + heightPx);
    ctx.stroke();
  }
  for (let y = offY; y <= offY + heightPx + 0.1; y += cellSize) {
    ctx.beginPath();
    ctx.moveTo(offX, y);
    ctx.lineTo(offX + widthPx, y);
    ctx.stroke();
  }
  ctx.restore();

  /* 2) Blue paint + perimeters */
  ctx.save();
  ctx.fillStyle = blueFill;
  for (const key of painted) {
    const [x, y] = key.split(',').map(Number);
    if (x < minx || x > maxx || y < miny || y > maxy) continue;
    ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
  }
  for (const key of painted) {
    const [x, y] = key.split(',').map(Number);
    if (x < minx || x > maxx || y < miny || y > maxy) continue;
    strokeCellPerimeter(ctx, painted, x, y, blueEdge, 2, false);
  }
  ctx.restore();

  /* 3) Red zone (castle/fortress/sanctuary areas) - overlapping parts only */
  ctx.save();
  ctx.fillStyle = redFill;
  recomputeRedZone(); // only the export needs per-cell red zone data
  for (const key of state.redZone) {
    const [x, y] = key.split(',').map(Number);
    // Only render red zone that falls within the bounding box
    if (x < minx || x > maxx || y < miny || y > maxy) continue;
    ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
  }
  ctx.restore();

  /* 4) User red paint (manually painted tiles) - overlapping parts only */
  ctx.save();
  ctx.fillStyle = redFill;
  for (const key of state.userPaint) {
    const [x, y] = key.split(',').map(Number);
    // Only render red paint that falls within the bounding box
    if (x < minx || x > maxx || y < miny || y > maxy) continue;
    ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
  }
  ctx.restore();

  /* 5) Painter area dashed boxes (flag/HQ) - excluding immutable blocks */
  ctx.save();
  ctx.strokeStyle = blueEdge;
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 2;
  for (const b of state.blocks) {
    // Skip immutable blocks
    if (b.immutable) continue;
    if (!PAINTER_KINDS.has(b.kind)) continue;
    const { cx, cy } = posToCell(b.left, b.top);
    const centerCx = cx + Math.floor(b.size / 2);
    const centerCy = cy + Math.floor(b.size / 2);
    const { minx: ax, miny: ay, maxx: bx, maxy: by } = areaBoundingBox(b.kind, centerCx, centerCy);
    const x = ax * cellSize,
      y = ay * cellSize,
      w = (bx - ax + 1) * cellSize,
      h = (by - ay + 1) * cellSize;
    const inX = !(x + w < offX || x > offX + widthPx);
    const inY = !(y + h < offY || y > offY + heightPx);
    if (inX && inY) ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();

  const drawn = []; // blocks whose skin and label come on top of every box

  /* 5) Immutable blocks (only overlapping parts) */
  for (const b of immutableBlocks) {
    const st = styleForBlock(b, painted);
    const { cx, cy } = posToCell(b.left, b.top);
    const width = b.kind === 'custom' ? b.width || b.size : b.size;
    const height = b.kind === 'custom' ? b.height || b.size : b.size;
    const x = cx * cellSize,
      y = cy * cellSize,
      w = width * cellSize,
      h = height * cellSize;

    // Calculate the clipped region (only the overlapping part)
    const clipLeft = Math.max(x, offX);
    const clipTop = Math.max(y, offY);
    const clipRight = Math.min(x + w, offX + widthPx);
    const clipBottom = Math.min(y + h, offY + heightPx);

    // Skip if completely outside
    if (clipRight <= clipLeft || clipBottom <= clipTop) continue;

    const clipW = clipRight - clipLeft;
    const clipH = clipBottom - clipTop;

    // Draw only the clipped portion
    ctx.save();
    ctx.fillStyle = st.fill;
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = 1.5;
    ctx.fillRect(clipLeft, clipTop, clipW, clipH);
    ctx.strokeRect(clipLeft, clipTop, clipW, clipH);
    ctx.restore();

    // Skin and label of immutable blocks (only if center is within crop area)
    const centerX = x + w / 2;
    const centerY = y + h / 2;
    const centerInCrop =
      centerX >= offX && centerX <= offX + widthPx && centerY >= offY && centerY <= offY + heightPx;

    if (centerInCrop) {
      drawn.push({ b, w, p: projectWithShift(W, H, shiftX, shiftY, centerX, centerY) });
    }
  }

  /* 6) User blocks - excluding immutable blocks */
  for (const b of state.blocks) {
    // Skip immutable blocks
    if (b.immutable) continue;

    const st = styleForBlock(b, painted);
    const { cx, cy } = posToCell(b.left, b.top);
    const width = b.kind === 'custom' ? b.width || b.size : b.size;
    const height = b.kind === 'custom' ? b.height || b.size : b.size;
    const x = cx * cellSize,
      y = cy * cellSize,
      w = width * cellSize,
      h = height * cellSize;

    // Skip outside crop
    if (x > offX + widthPx || x + w < offX || y > offY + heightPx || y + h < offY) continue;

    // Box
    ctx.save();
    ctx.fillStyle = st.fill;
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = 1.5;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();

    // Skins and labels are drawn horizontally in projected coordinates
    drawn.push({ b, w, p: projectWithShift(W, H, shiftX, shiftY, x + w / 2, y + h / 2) });
  }

  /* 7) Skins, above every box */
  if (skinsShown()) {
    for (const item of drawn) item.art = skinOf(item.b);
  }
  const images = await loadSkinImages(drawn.flatMap(({ art }) => (art ? [art.url] : [])));
  ctx.save();
  ctx.setTransform(effectiveDpr, 0, 0, effectiveDpr, 0, 0);
  for (const { w, p, art } of drawn) {
    const img = images.get(art?.url);
    if (!img) continue;
    const imgW = w * art.width;
    const imgH = imgW / art.ratio;
    ctx.drawImage(img, p.x - imgW * art.x, p.y - imgH * art.y, imgW, imgH);
  }
  ctx.restore();

  /* 8) Labels (localized via i18n) */
  for (const { b, w, p, art } of drawn) {
    // Alliance buildings have no name in skin mode, as in blocks.css
    if (art && ['hq', 'flag', 'trap'].includes(b.kind)) continue;
    // The castle's name stays clear of the south turret, as in blocks.css
    const labelBox = b.kind === 'castle' ? w * 0.7 : w;
    const skinH = images.has(art?.url) ? labelBox : 0;
    const { march, coord } = b.el.querySelector('.label').dataset;
    const info = [isShown('show-march') && march, isShown('show-coords') && coord].filter(Boolean);
    drawLabel(
      ctx,
      labelText(b),
      p.x,
      p.y,
      w,
      b.fontSize || 14,
      !!b.wordWrap,
      effectiveDpr,
      skinH,
      info,
    );
  }

  // Tight-trim: remove right/bottom (and any) extra background margins
  const trimmed = trimCanvasByBackground(work, bgColor);

  // Convert canvas to PNG blob
  const blob = await new Promise((resolve) => trimmed.toBlob(resolve, 'image/png'));

  // Embed current URI in PNG metadata
  try {
    const currentURI = window.location.href;
    const arrayBuffer = await blob.arrayBuffer();
    const withMetadata = addPngTextChunk(arrayBuffer, 'URI', currentURI);
    return new Blob([withMetadata], { type: 'image/png' });
  } catch (error) {
    console.warn('Failed to add URI metadata to PNG:', error);
    // Fallback: return original blob without metadata
    return blob;
  }
}
