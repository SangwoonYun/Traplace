// File: app/static/js/dom.js
/**
 * Cached DOM references used throughout the app.
 * Querying them once here improves performance and clarity.
 */

/* ---------------------------------------------
 * Core layout elements
 * ------------------------------------------- */
export const viewport = document.getElementById('viewport');
export const world = document.getElementById('world');
export const rot = document.getElementById('rot');

/* ---------------------------------------------
 * Tile and overlay layers
 * ------------------------------------------- */
export const tilesFillPath = document.getElementById('tilesFill');
export const tilesEdgePath = document.getElementById('tilesEdge');
export const redZoneLayer = document.getElementById('tilesRedZone');
export const areaPreviewEl = document.getElementById('areaPreview');
export const outlinesLayer = document.getElementById('outlines');
export const outlinePreviewEl = document.getElementById('outlinePreview');
export const userTilesPath = document.getElementById('tilesUserFill');
export const snapEl = document.getElementById('snap');

/* ---------------------------------------------
 * Status & utility UI
 * ------------------------------------------- */
export const badge = document.getElementById('badge');
export const badgeText = document.getElementById('badgeText'); // deprecated, for backward compatibility
export const badgeCoord = document.getElementById('badgeCoord');
export const badgeZoom = document.getElementById('badgeZoom');
export const zoomMenu = document.getElementById('zoomMenu');
export const badgeInput = document.getElementById('badgeInput');
export const btnHome = document.getElementById('btnHome');
export const btnTrap = document.getElementById('btnTrap');
export const trash = document.getElementById('trashZone');

/* ---------------------------------------------
 * Palette
 * ------------------------------------------- */
export const palette = document.getElementById('palette');

/* ---------------------------------------------
 * Toolbar buttons
 * ------------------------------------------- */
export const btnUndo = document.getElementById('btnUndo');
export const btnRedo = document.getElementById('btnRedo');
export const btnCityTrapDist = document.getElementById('btnCityTrapDist');
export const btnReset = document.getElementById('btnReset');
export const btnCopyURL = document.getElementById('btnCopyURL');
export const btnExportPNG = document.getElementById('btnExportPNG');
export const btnAlliance = document.getElementById('btnAlliance');
export const btnCoords = document.getElementById('btnCoords');
export const btnTerrain = document.getElementById('btnTerrain');
export const btnSkins = document.getElementById('btnSkins');
export const btnImportPNG = document.getElementById('btnImportPNG');
export const pngFileInput = document.getElementById('pngFileInput');
