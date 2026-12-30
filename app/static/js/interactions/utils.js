// File: app/static/js/interactions/utils.js

/** Safely call setPointerCapture; returns true if captured, else false. */
export function safeSetPointerCapture(target, pointerId) {
  if (!target || typeof target.setPointerCapture !== 'function') return false;
  try {
    target.setPointerCapture(pointerId);
    return true;
  } catch {
    // Pointer could already be inactive (e.g., long-press cancelled).
    return false;
  }
}
