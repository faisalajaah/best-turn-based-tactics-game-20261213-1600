// Benteng Senja — input.js
// Mouse + keyboard input for the tactics board. Translates pointer and
// key events into tile clicks and named actions; the game rules live in
// world.js and the loop in main.js. No game state here beyond the
// keyboard cursor tile. Plain ES module, no libraries, no network.

import { GRID_W, GRID_H } from './config.js';
import { VIEW_W, VIEW_H, pixelToTile } from './render.js';

// Action names delivered to handlers.onAction(action, detail).
export const ACT_CURSOR = 'cursor';           // detail {dx, dy, tile}
export const ACT_CONFIRM = 'confirm';         // Enter: act on cursor tile
export const ACT_CANCEL = 'cancel';           // Esc: cancel mode / deselect
export const ACT_END_TURN = 'endTurn';        // Space
export const ACT_HEAL_MODE = 'healMode';      // H (Tabib)
export const ACT_SELECT_SLOT = 'selectSlot';  // detail {slot} 1-5
export const ACT_CYCLE = 'cycle';             // Tab: cycle player units
export const ACT_RESTART = 'restart';         // R

const CURSOR_KEYS = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

function clampTile(x, y) {
  return [Math.max(0, Math.min(GRID_W - 1, x)), Math.max(0, Math.min(GRID_H - 1, y))];
}

export function createInput(canvas, handlers = {}) {
  let cursor = null; // [x, y] | null
  let lastHoverKey = null;

  function emitHover(tile) {
    const key = tile ? tile.join(',') : null;
    if (key === lastHoverKey) return;
    lastHoverKey = key;
    if (handlers.onHover) handlers.onHover(tile);
  }

  // Map a pointer event to a board tile, accounting for CSS scaling
  // of the 1280x800 logical canvas.
  function eventTile(event) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const px = ((event.clientX - rect.left) / rect.width) * VIEW_W;
    const py = ((event.clientY - rect.top) / rect.height) * VIEW_H;
    return pixelToTile(px, py);
  }

  function onClick(event) {
    const tile = eventTile(event);
    if (!tile) return;
    cursor = tile;
    emitHover(tile);
    if (handlers.onTileClick) handlers.onTileClick(tile[0], tile[1]);
  }

  function onMove(event) {
    emitHover(eventTile(event));
  }

  function onLeave() {
    emitHover(null);
  }

  function onKey(event) {
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const step = CURSOR_KEYS[event.code];
    if (step) {
      if (!cursor) cursor = [0, 0];
      cursor = clampTile(cursor[0] + step[0], cursor[1] + step[1]);
      emitHover(cursor);
      if (handlers.onAction) {
        handlers.onAction(ACT_CURSOR, { dx: step[0], dy: step[1], tile: cursor.slice() });
      }
      event.preventDefault();
      return;
    }
    if (event.repeat) return; // one-shot actions fire once per press
    let action = null;
    let detail = null;
    switch (event.code) {
      case 'Enter': action = ACT_CONFIRM; break;
      case 'Escape': action = ACT_CANCEL; break;
      case 'Space': action = ACT_END_TURN; break;
      case 'KeyH': action = ACT_HEAL_MODE; break;
      case 'Tab': action = ACT_CYCLE; break;
      case 'KeyR': action = ACT_RESTART; break;
      case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5':
        action = ACT_SELECT_SLOT;
        detail = { slot: Number(event.code.slice(5)) };
        break;
      default: return;
    }
    if (handlers.onAction) handlers.onAction(action, detail);
    event.preventDefault();
  }

  canvas.addEventListener('click', onClick);
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseleave', onLeave);
  window.addEventListener('keydown', onKey);

  return {
    get cursor() { return cursor ? cursor.slice() : null; },
    setCursor(x, y) {
      cursor = clampTile(x, y);
      emitHover(cursor);
    },
    destroy() {
      canvas.removeEventListener('click', onClick);
      canvas.removeEventListener('mousemove', onMove);
      canvas.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('keydown', onKey);
    },
  };
}
