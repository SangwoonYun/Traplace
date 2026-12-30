// File: app/static/js/viewToggle.js
/**
 * Toolbar buttons that switch a display mode (a class on <body>) on and off.
 * The choice belongs to the viewer (localStorage), not to the shared board.
 */

/** @param {string} className */
export const isShown = (className) => document.body.classList.contains(className);

/**
 * Restore the last choice and wire up the button.
 * @param {HTMLElement | null} button
 * @param {string} className
 * @param {string} storageKey
 * @param {() => void} [onShow] - Called when the user turns the mode on
 */
export function setupViewToggle(button, className, storageKey, onShow) {
  const show = (on) => {
    document.body.classList.toggle(className, on);
    button?.setAttribute('aria-pressed', String(on));
  };

  show(localStorage.getItem(storageKey) === 'true');
  button?.addEventListener('click', () => {
    const on = !isShown(className);
    show(on);
    localStorage.setItem(storageKey, String(on));
    if (on) onShow?.();
  });
}
