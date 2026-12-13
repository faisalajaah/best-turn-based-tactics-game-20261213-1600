// Benteng Senja — main.js
// Game loop + UI state: owns the world state and the `ui` object that
// render.js draws, wires input.js actions to world.js rules, runs the
// enemy phase with visible delays, and stages ?shot= scenes for
// screenshots. Plain ES module, no libraries, no network.

import { UNIT_TYPES } from './config.js';
import { mulberry32, rngFromQuery } from './random.js';
import {
  createState, activeUnit, unitAt, unitById,
  moveRange, attackRangeTiles, attackTargets,
  doMove, doAttack, doHeal, endTurn, runEnemyTurn, drainEvents,
  EVT_ATTACK, EVT_HEAL, EVT_DEFEAT, EVT_TURN, EVT_ROUND, EVT_WIN, EVT_LOSE,
} from './world.js';
import { render } from './render.js';
import { createInput } from './input.js';
import { stageShot } from './shots.js';

const ENEMY_STEP_MS = 450;
const FLOATER_LIFE_MS = 1400;

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const { rng, seed } = rngFromQuery(window.location.search);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

let state = createState(seed, rng);
const ui = {
  selectedId: null,
  hover: null,
  moveTiles: null,
  attackTiles: null,
  floaters: [],
  message: 'Klik unit biru untuk memilih, lalu klik petak biru untuk bergerak.',
};
let healMode = false;
let enemyTimer = null;
const logLines = [];

function $(id) { return document.getElementById(id); }

function unitName(u) { return u ? UNIT_TYPES[u.type].name : '?'; }

function addFloater(x, y, text, color) {
  ui.floaters.push({ x, y, text, color, age: 0, life: FLOATER_LIFE_MS });
}

function pushLog(line) {
  logLines.unshift(line);
  if (logLines.length > 6) logLines.length = 6;
}

function setMessage(msg) {
  ui.message = msg;
  pushLog(msg);
}

function selectUnit(id) {
  const u = id ? unitById(state, id) : null;
  if (!u || !u.alive || u.side !== 'player') {
    ui.selectedId = null;
    ui.moveTiles = null;
    ui.attackTiles = null;
    return null;
  }
  ui.selectedId = u.id;
  ui.moveTiles = u.hasMoved ? null : moveRange(state, u);
  ui.attackTiles = u.hasActed ? null : attackRangeTiles(state, u);
  if (!UNIT_TYPES[u.type].heal) healMode = false;
  return u;
}

// Recompute ranges for the current selection; if nothing is selected,
// select the active player unit so its ranges are always visible.
function refreshSelection() {
  if (ui.selectedId) {
    const u = unitById(state, ui.selectedId);
    if (!u || !u.alive) selectUnit(null);
    else selectUnit(u.id);
  }
  if (!ui.selectedId) {
    const active = activeUnit(state);
    if (active && active.side === 'player' && state.phase === 'play') selectUnit(active.id);
  }
}

function processEvents() {
  for (const ev of drainEvents(state)) {
    switch (ev.kind) {
      case EVT_ATTACK: {
        const atk = unitById(state, ev.unitId);
        const def = unitById(state, ev.targetId);
        addFloater(ev.x, ev.y, `-${ev.amount}`, '#f87171');
        setMessage(`${unitName(atk)} menyerang ${unitName(def)}: -${ev.amount} HP.`);
        break;
      }
      case EVT_HEAL: {
        const tgt = unitById(state, ev.targetId);
        addFloater(ev.x, ev.y, `+${ev.amount}`, '#4ade80');
        setMessage(`${unitName(tgt)} pulih +${ev.amount} HP.`);
        break;
      }
      case EVT_DEFEAT: {
        const dead = unitById(state, ev.unitId);
        setMessage(`${unitName(dead)} gugur!`);
        break;
      }
      case EVT_TURN: {
        const u = unitById(state, ev.unitId);
        if (u && u.side === 'player') {
          selectUnit(u.id);
          setMessage(`Giliran ${unitName(u)} — pilih aksi.`);
        }
        break;
      }
      case EVT_ROUND:
        setMessage(`Ronde ${ev.round} dimulai.`);
        break;
      case EVT_WIN:
        setMessage('MENANG! Semua bandit dikalahkan.');
        break;
      case EVT_LOSE:
        setMessage('KALAH. Semua pasukanmu gugur.');
        break;
      default:
        break;
    }
  }
}

function failMessage() {
  const last = state.log[state.log.length - 1];
  if (last) setMessage(last);
}

function handleTileClick(x, y) {
  if (state.phase !== 'play') { restart(); return; }
  const sel = ui.selectedId ? unitById(state, ui.selectedId) : null;
  const clicked = unitAt(state, x, y);

  // Heal mode: the selected Tabib heals a hurt ally on the clicked tile.
  if (healMode && sel && UNIT_TYPES[sel.type].heal) {
    if (clicked && clicked.side === 'player' && clicked.id !== sel.id) {
      const r = doHeal(state, sel, clicked);
      healMode = false;
      if (!r.ok) failMessage();
    } else {
      setMessage('Mode sembuh: klik sekutu yang terluka di samping Tabib.');
    }
    processEvents(); refreshSelection(); updatePanel();
    return;
  }

  // Clicking a player unit selects it.
  if (clicked && clicked.side === 'player') {
    selectUnit(clicked.id);
    updatePanel();
    return;
  }

  if (sel) {
    // Clicking an enemy in attack range attacks it.
    if (clicked && clicked.side === 'enemy') {
      if (attackTargets(state, sel).some((u) => u.id === clicked.id)) {
        const r = doAttack(state, sel, clicked);
        if (!r.ok) failMessage();
      } else {
        setMessage(`${unitName(clicked)} di luar jangkauan serang ${unitName(sel)}.`);
      }
      processEvents(); refreshSelection(); updatePanel();
      return;
    }
    // Clicking an empty tile in move range moves there.
    if (!clicked && ui.moveTiles && ui.moveTiles.has(`${x},${y}`)) {
      const r = doMove(state, sel, x, y);
      if (!r.ok) failMessage();
      processEvents(); refreshSelection(); updatePanel();
      return;
    }
    // Clicking anywhere else deselects.
    if (!clicked) {
      selectUnit(null);
      setMessage('Klik unit biru untuk memilih.');
      updatePanel();
      return;
    }
  }
  updatePanel();
}

function endPlayerTurn() {
  if (state.phase !== 'play') return;
  healMode = false;
  endTurn(state);
  processEvents();
  refreshSelection();
  updatePanel();
  maybeRunEnemyPhase();
}

// Run enemy turns one at a time with a short delay between them so the
// moves are visible, until a player unit is active again or the game ends.
function maybeRunEnemyPhase() {
  if (enemyTimer !== null || state.phase !== 'play') return;
  const u = activeUnit(state);
  if (!u || u.side !== 'enemy') return;
  enemyTimer = window.setTimeout(() => {
    enemyTimer = null;
    const cur = activeUnit(state);
    if (!cur || cur.side !== 'enemy' || state.phase !== 'play') return;
    runEnemyTurn(state, cur);
    processEvents();
    endTurn(state);
    processEvents();
    refreshSelection();
    updatePanel();
    maybeRunEnemyPhase();
  }, ENEMY_STEP_MS);
}

function restart() {
  if (enemyTimer !== null) { window.clearTimeout(enemyTimer); enemyTimer = null; }
  state = createState(seed, mulberry32(seed));
  ui.selectedId = null;
  ui.hover = null;
  ui.moveTiles = null;
  ui.attackTiles = null;
  ui.floaters = [];
  healMode = false;
  logLines.length = 0;
  setMessage('Permainan baru. Kalahkan semua bandit!');
  refreshSelection();
  updatePanel();
  render(ctx, state, ui);
}

// Player units in turn-queue order (the order 1-5 and Tab use).
function playerUnitsInOrder() {
  return state.queue
    .map((id) => unitById(state, id))
    .filter((u) => u && u.alive && u.side === 'player');
}

function onAction(action, detail) {
  switch (action) {
    case 'confirm': {
      if (state.phase !== 'play') { restart(); return; }
      const cur = input.cursor;
      if (cur) handleTileClick(cur[0], cur[1]);
      else endPlayerTurn();
      break;
    }
    case 'cancel':
      if (healMode) {
        healMode = false;
        setMessage('Mode sembuh dibatalkan.');
      } else if (ui.selectedId) {
        selectUnit(null);
        setMessage('Pilihan dibatalkan.');
      }
      updatePanel();
      break;
    case 'endTurn':
      endPlayerTurn();
      break;
    case 'healMode': {
      const sel = ui.selectedId ? unitById(state, ui.selectedId) : null;
      if (sel && UNIT_TYPES[sel.type].heal) {
        healMode = !healMode;
        setMessage(healMode ? 'Mode sembuh: klik sekutu di samping Tabib.' : 'Mode sembuh mati.');
      } else {
        setMessage('Pilih Tabib dulu, lalu tekan H untuk mode sembuh.');
      }
      updatePanel();
      break;
    }
    case 'selectSlot': {
      const list = playerUnitsInOrder();
      const u = list[(detail.slot - 1) % Math.max(1, list.length)];
      if (u) {
        selectUnit(u.id);
        input.setCursor(u.x, u.y);
        setMessage(`${unitName(u)} terpilih.`);
      }
      updatePanel();
      break;
    }
    case 'cycle': {
      const list = playerUnitsInOrder();
      if (!list.length) break;
      const idx = list.findIndex((u) => u.id === ui.selectedId);
      const next = list[(idx + 1) % list.length];
      selectUnit(next.id);
      input.setCursor(next.x, next.y);
      setMessage(`${unitName(next)} terpilih.`);
      updatePanel();
      break;
    }
    case 'restart':
      restart();
      break;
    case 'cursor':
      // ui.hover already follows the cursor via onHover; nothing else.
      break;
    default:
      break;
  }
}

function updatePanel() {
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const active = activeUnit(state);
  set('st-round', `Ronde ${state.round}`);
  set('st-phase', state.phase === 'won' ? 'MENANG'
    : state.phase === 'lost' ? 'KALAH'
    : (active && active.side === 'enemy' ? 'Giliran Musuh' : 'Giliranmu'));
  set('st-active', active
    ? `${unitName(active)} (${active.side === 'player' ? 'Biru' : 'Merah'}) — HP ${active.hp}/${active.maxHp}`
    : '—');
  const sel = ui.selectedId ? unitById(state, ui.selectedId) : null;
  if (sel) {
    const t = UNIT_TYPES[sel.type];
    set('st-selected',
      `${t.name} — HP ${sel.hp}/${sel.maxHp}, Serang ${t.damage}, Gerak ${t.move}, `
      + `Jangkauan ${t.minRange ? `${t.minRange}-` : ''}${t.range}. ${t.desc}`);
  } else {
    set('st-selected', 'Belum ada unit terpilih.');
  }
  const logEl = $('st-log');
  if (logEl) {
    logEl.innerHTML = '';
    for (const line of logLines) {
      const li = document.createElement('li');
      li.textContent = line;
      logEl.appendChild(li);
    }
  }
}

let lastNow = 0;
function frame(now) {
  const dt = lastNow ? now - lastNow : 16;
  lastNow = now;
  for (const f of ui.floaters) f.age += dt;
  ui.floaters = ui.floaters.filter((f) => f.age < f.life);
  render(ctx, state, ui);
  requestAnimationFrame(frame);
}

const input = createInput(canvas, {
  onTileClick: (x, y) => handleTileClick(x, y),
  onHover: (tile) => { ui.hover = tile; },
  onAction,
});

// Demo / screenshot hook: the real state plus the actions shots.js and
// a human tester use. window.__game.shot(name) re-stages a scene.
const game = {
  get state() { return state; },
  ui,
  seed,
  canvas,
  select: selectUnit,
  clickTile: handleTileClick,
  endTurn: endPlayerTurn,
  restart,
  setMessage,
  addFloater,
  shot(name) {
    const res = stageShot(name, game);
    render(ctx, state, ui);
    updatePanel();
    return res;
  },
};
window.__game = game;

// Wire the DOM buttons (blur after click so Space stays game input).
const btnEnd = $('btn-end');
if (btnEnd) btnEnd.addEventListener('click', (e) => { endPlayerTurn(); e.currentTarget.blur(); });
const btnRestart = $('btn-restart');
if (btnRestart) btnRestart.addEventListener('click', (e) => { restart(); e.currentTarget.blur(); });

if (shotName) {
  // Screenshot mode: stage the scene, paint one frame, stop. No loop,
  // so floaters and highlights stay exactly as staged.
  game.shot(shotName);
  window.__shotReady = true;
} else {
  refreshSelection();
  updatePanel();
  requestAnimationFrame(frame);
}
