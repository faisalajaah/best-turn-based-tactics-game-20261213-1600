// Benteng Senja — render.js
// Canvas rendering only: board, terrain, highlights, unit tokens, HUD,
// turn-order panel, damage floaters, victory/defeat overlay.
// Logical canvas 1280x800. The caller owns the canvas element and the
// animation loop; it passes the world state plus a small `ui` object:
//
//   ui = {
//     selectedId: string|null,   // unit whose ranges are highlighted
//     hover: [x, y]|null,        // tile under the mouse
//     moveTiles: Map|null,       // "x,y" -> cost, from world.moveRange
//     attackTiles: [x, y][]|null,// from world.attackRangeTiles
//     floaters: [{x, y, text, color, age, life}],
//     message: string,           // status line under the board
//   }
//
// No DOM access here except through the canvas context passed in.

import { GRID_W, GRID_H, TERRAIN, terrainAt, UNIT_TYPES, GAME_NAME, OBJECTIVE } from './config.js';
import { aliveUnits, defenseOf, activeUnit } from './world.js';

export const VIEW_W = 1280;
export const VIEW_H = 800;

// Board geometry.
export const BOARD = { x: 40, y: 96, tile: 64 };
export const PANEL = { x: 720, y: 96, w: 520, h: 512 };

export function tileToPixel(x, y) {
  return [BOARD.x + x * BOARD.tile, BOARD.y + y * BOARD.tile];
}

export function pixelToTile(px, py) {
  const x = Math.floor((px - BOARD.x) / BOARD.tile);
  const y = Math.floor((py - BOARD.y) / BOARD.tile);
  if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) return null;
  return [x, y];
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function terrainGlyph(kind) {
  switch (kind) {
    case 'forest': return 'T';
    case 'river': return '~';
    case 'bridge': return '=';
    case 'fort': return 'B';
    default: return '';
  }
}

function drawBoard(ctx, state, ui) {
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const kind = terrainAt(x, y);
      const t = TERRAIN[kind];
      const [px, py] = tileToPixel(x, y);
      const s = BOARD.tile;
      ctx.fillStyle = (x + y) % 2 === 0 ? t.color : t.dark;
      ctx.fillRect(px, py, s, s);
      // Terrain glyph, subtle.
      const g = terrainGlyph(kind);
      if (g) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = 'bold 26px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(g, px + s / 2, py + s / 2);
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);
    }
  }

  // Move-range highlight (blue wash) and attack-range highlight (red).
  if (ui.moveTiles) {
    ctx.fillStyle = 'rgba(37,99,235,0.35)';
    for (const key of ui.moveTiles.keys()) {
      const [x, y] = key.split(',').map(Number);
      const [px, py] = tileToPixel(x, y);
      ctx.fillRect(px + 2, py + 2, BOARD.tile - 4, BOARD.tile - 4);
    }
  }
  if (ui.attackTiles) {
    ctx.fillStyle = 'rgba(220,38,38,0.35)';
    for (const [x, y] of ui.attackTiles) {
      const [px, py] = tileToPixel(x, y);
      ctx.fillRect(px + 2, py + 2, BOARD.tile - 4, BOARD.tile - 4);
    }
  }

  // Hover tile outline.
  if (ui.hover) {
    const [px, py] = tileToPixel(ui.hover[0], ui.hover[1]);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 2, py + 2, BOARD.tile - 4, BOARD.tile - 4);
  }
}

function drawUnits(ctx, state, ui) {
  const s = BOARD.tile;
  for (const u of aliveUnits(state)) {
    const t = UNIT_TYPES[u.type];
    const [px, py] = tileToPixel(u.x, u.y);
    const cx = px + s / 2, cy = py + s / 2;
    const r = 24;

    // Selected-unit ring + active-turn ring.
    const active = activeUnit(state);
    if (ui.selectedId === u.id || (active && active.id === u.id)) {
      ctx.beginPath();
      ctx.arc(cx, cy, r + 7, 0, Math.PI * 2);
      ctx.strokeStyle = ui.selectedId === u.id ? '#facc15' : '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // Token: filled circle, dark rim, symbol letter.
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = t.color;
    ctx.fill();
    ctx.strokeStyle = t.dark;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.symbol, cx, cy + 1);

    // Side tick: small blue/red bar under the token.
    ctx.fillStyle = u.side === 'player' ? '#1d4ed8' : '#b91c1c';
    ctx.fillRect(cx - 14, cy + r - 2, 28, 5);

    // HP bar above the token.
    const bw = 44, bh = 6;
    const bx = cx - bw / 2, by = py + 4;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = u.hp / u.maxHp > 0.5 ? '#22c55e' : u.hp / u.maxHp > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(bx, by, bw * (u.hp / u.maxHp), bh);

    // HP numbers.
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`${u.hp}/${u.maxHp}`, cx, by + bh + 10);

    // Already-acted units are dimmed.
    if (u.hasActed && u.hasMoved) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
    }
  }
}

function drawFloaters(ctx, ui) {
  if (!ui.floaters) return;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of ui.floaters) {
    const p = Math.min(1, f.age / f.life);
    const [px, py] = tileToPixel(f.x, f.y);
    const alpha = 1 - p;
    const rise = p * 28;
    ctx.globalAlpha = alpha;
    ctx.font = 'bold 22px sans-serif';
    // Floaters sit just above the tile (not over the token/HP bar) with
    // a dark outline so they stay readable on any terrain.
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(f.text, px + BOARD.tile / 2, py - 8 - rise);
    ctx.fillStyle = f.color || '#ffffff';
    ctx.fillText(f.text, px + BOARD.tile / 2, py - 8 - rise);
    ctx.globalAlpha = 1;
  }
}

function drawHud(ctx, state, ui) {
  // Top bar.
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, VIEW_W, 72);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(GAME_NAME, 40, 26);
  ctx.font = '16px sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(OBJECTIVE, 40, 54);

  const active = activeUnit(state);
  ctx.textAlign = 'right';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(`Ronde ${state.round}`, 1240, 24);
  ctx.font = '16px sans-serif';
  ctx.fillStyle = '#cbd5e1';
  const turnText = state.phase === 'won' ? 'MENANG'
    : state.phase === 'lost' ? 'KALAH'
    : active ? `Giliran: ${UNIT_TYPES[active.type].name} (${active.side === 'player' ? 'Biru' : 'Merah'})` : '';
  ctx.fillText(turnText, 1240, 50);

  // Status message under the board.
  ctx.textAlign = 'left';
  ctx.font = '16px sans-serif';
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(ui.message || '', BOARD.x, BOARD.y + GRID_H * BOARD.tile + 28);

  // Controls hint.
  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px sans-serif';
  ctx.fillText('Klik unit untuk memilih - klik petak biru untuk bergerak - klik musuh merah untuk menyerang - Spasi/Enter: akhiri giliran - R: ulang', BOARD.x, BOARD.y + GRID_H * BOARD.tile + 52);
}

function drawPanel(ctx, state, ui) {
  const { x, y, w, h } = PANEL;
  ctx.fillStyle = '#1e293b';
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 10);
  ctx.stroke();

  let cy = y + 28;
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Urutan Giliran', x + 20, cy);
  cy += 30;

  // Turn-order queue: active first, then the rest in initiative order.
  const queue = state.queue
    .map((id) => state.units.find((u) => u.id === id))
    .filter((u) => u && u.alive);
  const ordered = activeUnit(state)
    ? [activeUnit(state), ...queue.filter((u) => u.id !== state.activeId)]
    : queue;
  ctx.font = '16px sans-serif';
  for (let i = 0; i < Math.min(ordered.length, 11); i++) {
    const u = ordered[i];
    const t = UNIT_TYPES[u.type];
    const isActive = activeUnit(state) && u.id === state.activeId;
    ctx.fillStyle = isActive ? '#facc15' : '#e2e8f0';
    const label = `${i + 1}. ${t.symbol} ${t.name}  ${u.hp}/${u.maxHp} HP`;
    ctx.fillText(label, x + 20, cy);
    ctx.fillStyle = u.side === 'player' ? '#60a5fa' : '#f87171';
    ctx.fillText(u.side === 'player' ? 'Biru' : 'Merah', x + w - 80, cy);
    cy += 22;
  }

  // Selected-unit stats block.
  const sel = ui.selectedId ? state.units.find((u) => u.id === ui.selectedId) : null;
  cy += 8;
  ctx.strokeStyle = '#334155';
  ctx.beginPath();
  ctx.moveTo(x + 20, cy);
  ctx.lineTo(x + w - 20, cy);
  ctx.stroke();
  cy += 24;
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Unit Terpilih', x + 20, cy);
  cy += 24;
  ctx.font = '16px sans-serif';
  if (sel) {
    const t = UNIT_TYPES[sel.type];
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${t.name} (${t.symbol}) - ${sel.side === 'player' ? 'Biru' : 'Merah'}`, x + 20, cy); cy += 22;
    ctx.fillText(`HP ${sel.hp}/${sel.maxHp}   Serang ${t.damage}   Bertahan ${defenseOf(state, sel)}`, x + 20, cy); cy += 22;
    ctx.fillText(`Gerak ${t.move} petak   Jangkauan ${t.minRange ? `${t.minRange}-` : ''}${t.range} petak`, x + 20, cy); cy += 22;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(t.desc, x + 20, cy); cy += 22;
    ctx.fillText(sel.hasMoved ? 'Sudah bergerak' : 'Belum bergerak', x + 20, cy); cy += 22;
    ctx.fillText(sel.hasActed ? 'Sudah beraksi' : 'Belum beraksi', x + 20, cy);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Klik sebuah unit di papan.', x + 20, cy);
  }

  // Squad counts at the panel bottom.
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(
    `Pasukan Biru: ${aliveUnits(state, 'player').length}/5    Musuh Merah: ${aliveUnits(state, 'enemy').length}/6`,
    x + 20, y + h - 24,
  );
}

function drawOverlay(ctx, state) {
  if (state.phase === 'play') return;
  ctx.fillStyle = 'rgba(2,6,23,0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const won = state.phase === 'won';
  ctx.fillStyle = won ? '#22c55e' : '#ef4444';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(won ? 'MENANG!' : 'KALAH', VIEW_W / 2, VIEW_H / 2 - 40);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '22px sans-serif';
  ctx.fillText(
    won ? `Semua bandit dikalahkan dalam ${state.round} ronde.` : 'Semua pasukanmu gugur. Coba lagi!',
    VIEW_W / 2, VIEW_H / 2 + 20,
  );
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '18px sans-serif';
  ctx.fillText('Tekan R untuk bermain lagi', VIEW_W / 2, VIEW_H / 2 + 60);
}

// Main entry: draw one frame. `ui` fields are all optional.
export function render(ctx, state, ui = {}) {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  drawHud(ctx, state, ui);
  drawBoard(ctx, state, ui);
  drawUnits(ctx, state, ui);
  drawFloaters(ctx, ui);
  drawPanel(ctx, state, ui);
  drawOverlay(ctx, state);
}
