// File: app/static/js/allianceImport.js
/**
 * Import the live layout of an alliance (kingdom number + alliance tag).
 */

import { state } from './state.js';
import { btnAlliance } from './dom.js';
import { centerToCell } from './render.js';
import { applySerialized, saveCheckpoint } from './history.js';
import { encodeLabel, stringifyParams } from './urlState.js';
import { t, currentLang } from './i18n.js';

const SIZES = { hq: 3, flag: 1, trap: 3, city: 2 };
const CODES = { hq: 'H', flag: 'F', trap: 'T', city: 'C' };
const ERROR_KEYS = { 404: 'notFound', 429: 'rateLimited' };

/**
 * Convert layout blocks to the serialized board format (see serializeState).
 * NOTE: x and y are swapped because the world is rotated (same as cursor.js).
 * @param {Array<{kind:string, x:number, y:number, label?:string, skin?:number}>} blocks
 * @returns {string}
 */
export function layoutToSerialized(blocks) {
  const tokens = blocks.map(({ kind, x, y, label, skin }) => {
    const head = `${CODES[kind]}${SIZES[kind]}${skin ? `.${skin.toString(36)}` : ''}`;
    const token = `${head}@${y.toString(36)},${x.toString(36)}`;
    return label ? `${token}~${encodeLabel(label)}!` : token; // "!" = word wrap
  });
  return stringifyParams(new URLSearchParams({ v: '2', b: tokens.join(';') }));
}

/** Center on the first HQ, else trap, else any block. */
function centerOnLayout(blocks) {
  const target =
    blocks.find((b) => b.kind === 'hq') || blocks.find((b) => b.kind === 'trap') || blocks[0];
  if (!target) return;
  const half = SIZES[target.kind] / 2;
  centerToCell(target.y + half, target.x + half);
}

/** Wire up the toolbar button and the import dialog. */
export function setupAllianceImport() {
  const modal = document.getElementById('allianceModal');
  if (!btnAlliance || !modal) return;

  const form = document.getElementById('allianceForm');
  const status = document.getElementById('allianceStatus');
  const submit = document.getElementById('allianceSubmit');
  const { kid, tag } = form.elements;

  const close = () => (modal.style.display = 'none');

  btnAlliance.addEventListener('click', () => {
    status.textContent = '';
    modal.style.display = 'flex';
    kid.focus();
  });
  document.getElementById('allianceModalClose').addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submit.disabled = true;
    status.textContent = t('modal.alliance.loading');

    try {
      const query = new URLSearchParams({ kid: kid.value, tag: tag.value.trim() });
      const res = await fetch(`/api/alliance-layout?${query}`);
      if (!res.ok) {
        status.textContent = t(`modal.alliance.${ERROR_KEYS[res.status] || 'failed'}`);
        return;
      }
      const layout = await res.json();

      const hasContent = state.blocks.some((b) => !b.immutable) || state.userPaint.size > 0;
      if (hasContent && !confirm(t('modal.alliance.replaceConfirm'))) {
        status.textContent = '';
        return;
      }

      applySerialized(layoutToSerialized(layout.blocks));
      saveCheckpoint();
      centerOnLayout(layout.blocks);

      const scanned = new Date(layout.updated_at * 1000).toLocaleString(currentLang());
      const name = layout.name || tag.value.trim();
      status.textContent = `✓ ${name} · ${t('modal.alliance.scannedAt')} ${scanned}`;
    } catch (err) {
      console.error('Alliance import error:', err);
      status.textContent = t('modal.alliance.failed');
    } finally {
      submit.disabled = false;
    }
  });
}
