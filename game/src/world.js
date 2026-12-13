// Benteng Senja — world.js
// Game state + rules, NO DOM: initial state from config + seed, grid and
// terrain queries, move range (BFS with terrain costs, blocked by river
// and units), attack range, move / attack / heal actions, damage calc,
// enemy AI, turn-order queue, win/lose detection. Single battle, 6 enemies.
// Pure functions over a small state object. Works in browser ES modules
// and in Node (import for testing).

import {
  GRID_W, GRID_H, TERRAIN, terrainAt, UNIT_TYPES,
  PLAYER_SQUAD, ENEMY_SQUAD, tileDistance, compareInitiative,
} from './config.js';

export const SIDE_PLAYER = 'player';
export const SIDE_ENEMY = 'enemy';

// Event kinds returned by actions (for floaters / log in the UI layer).
export const EVT_MOVE = 'move';
export const EVT_ATTACK = 'attack';
export const EVT_HEAL = 'heal';
export const EVT_DEFEAT = 'defeat'; // a unit fell
export const EVT_TURN = 'turn';
export const EVT_ROUND = 'round';
export const EVT_WIN = 'win';
export const EVT_LOSE = 'lose';

let nextId = 1;

function makeUnit(type, side, x, y) {
  const t = UNIT_TYPES[type];
  return {
    id: `${side[0]}${nextId++}`,
    type, side, x, y,
    hp: t.hp, maxHp: t.hp,
    hasMoved: false, hasActed: false,
    alive: true,
  };
}

// Create the initial state. `rng` is accepted for future variation
// (enemy placement jitter) but the default layout is fixed so a given
// seed plays the same opening; the RNG is still consumed deterministically.
export function createState(seed = 1, rng = null) {
  nextId = 1;
  const units = [];
  for (const [type, x, y] of PLAYER_SQUAD) units.push(makeUnit(type, SIDE_PLAYER, x, y));
  for (const [type, x, y] of ENEMY_SQUAD) units.push(makeUnit(type, SIDE_ENEMY, x, y));
  const state = {
    seed,
    round: 1,
    units,
    // Turn queue: unit ids in initiative order for this round.
    queue: [],
    activeId: null,
    phase: 'play', // 'play' | 'won' | 'lost'
    log: [],
    events: [], // drained by the UI layer each frame
  };
  startRound(state);
  return state;
}

export function unitById(state, id) {
  return state.units.find((u) => u.id === id) || null;
}

export function aliveUnits(state, side) {
  return state.units.filter((u) => u.alive && (!side || u.side === side));
}

export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

export function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
}

export function terrainOf(state, x, y) {
  return terrainAt(x, y);
}

export function defenseOf(state, unit) {
  const t = UNIT_TYPES[unit.type];
  const terrain = TERRAIN[terrainAt(unit.x, unit.y)];
  return t.defense + (terrain ? terrain.defenseBonus : 0);
}

// Damage: attacker damage minus defender defense (terrain included),
// minimum 1. Archers get no bonus; flat and deterministic.
export function damageFor(state, attacker, defender) {
  const t = UNIT_TYPES[attacker.type];
  return Math.max(1, t.damage - defenseOf(state, defender));
}

// ---- Movement ----
// BFS over 8-directional neighbours; cost = terrain moveCost, river is
// impassable, occupied tiles are blocked (except the mover's own tile).
// Returns a Map keyed "x,y" -> cost spent, including the start tile at 0.
export function moveRange(state, unit) {
  const t = UNIT_TYPES[unit.type];
  const budget = t.move;
  const costs = new Map();
  const startKey = `${unit.x},${unit.y}`;
  costs.set(startKey, 0);
  const queue = [[unit.x, unit.y, 0]];
  const DIRS = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];
  while (queue.length) {
    const [x, y, spent] = queue.shift();
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const terrain = TERRAIN[terrainAt(nx, ny)];
      if (!terrain || terrain.moveCost === null) continue;
      const occ = unitAt(state, nx, ny);
      if (occ && occ.id !== unit.id) continue;
      const nc = spent + terrain.moveCost;
      if (nc > budget) continue;
      const key = `${nx},${ny}`;
      if (costs.has(key) && costs.get(key) <= nc) continue;
      costs.set(key, nc);
      queue.push([nx, ny, nc]);
    }
  }
  costs.delete(startKey);
  return costs;
}

// Tiles this unit could attack from its current position (enemy units
// within range, respecting archer minimum range).
export function attackTargets(state, unit) {
  const t = UNIT_TYPES[unit.type];
  const minR = t.minRange || 1;
  return aliveUnits(state).filter((u) => {
    if (u.side === unit.side) return false;
    const d = tileDistance(unit.x, unit.y, u.x, u.y);
    return d >= minR && d <= t.range;
  });
}

// Allies this unit could heal (healer only, adjacent, hurt, not itself).
export function healTargets(state, unit) {
  const t = UNIT_TYPES[unit.type];
  if (!t.heal) return [];
  return aliveUnits(state, unit.side).filter((u) => {
    if (u.id === unit.id || u.hp >= u.maxHp) return false;
    return tileDistance(unit.x, unit.y, u.x, u.y) === 1;
  });
}

// All tiles within attack range (for the red highlight), regardless of
// whether an enemy stands there.
export function attackRangeTiles(state, unit) {
  const t = UNIT_TYPES[unit.type];
  const minR = t.minRange || 1;
  const tiles = [];
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const d = tileDistance(unit.x, unit.y, x, y);
      if (d >= minR && d <= t.range) tiles.push([x, y]);
    }
  }
  return tiles;
}

// ---- Actions ----
// Each returns { ok, events } and mutates state. Invalid actions return
// ok:false with an events entry describing why (UI shows it in the log).

export function doMove(state, unit, x, y) {
  if (state.phase !== 'play') return { ok: false, events: [] };
  if (unit.hasMoved) return fail(state, 'Sudah bergerak giliran ini.');
  const range = moveRange(state, unit);
  if (!range.has(`${x},${y}`)) return fail(state, 'Petak di luar jangkauan gerak.');
  unit.x = x; unit.y = y; unit.hasMoved = true;
  const ev = { kind: EVT_MOVE, unitId: unit.id, x, y };
  state.events.push(ev);
  return { ok: true, events: [ev] };
}

export function doAttack(state, attacker, defender) {
  if (state.phase !== 'play') return { ok: false, events: [] };
  if (attacker.hasActed) return fail(state, 'Sudah beraksi giliran ini.');
  if (!attackTargets(state, attacker).some((u) => u.id === defender.id)) {
    return fail(state, 'Target di luar jangkauan serang.');
  }
  const dmg = damageFor(state, attacker, defender);
  defender.hp = Math.max(0, defender.hp - dmg);
  attacker.hasActed = true;
  const events = [{ kind: EVT_ATTACK, unitId: attacker.id, targetId: defender.id, amount: dmg, x: defender.x, y: defender.y }];
  if (defender.hp <= 0) {
    defender.alive = false;
    events.push({ kind: EVT_DEFEAT, unitId: defender.id, x: defender.x, y: defender.y });
  }
  state.events.push(...events);
  checkEnd(state);
  return { ok: true, events };
}

export function doHeal(state, healer, target) {
  if (state.phase !== 'play') return { ok: false, events: [] };
  if (healer.hasActed) return fail(state, 'Sudah beraksi giliran ini.');
  const t = UNIT_TYPES[healer.type];
  if (!t.heal) return fail(state, 'Unit ini tidak bisa menyembuhkan.');
  if (!healTargets(state, healer).some((u) => u.id === target.id)) {
    return fail(state, 'Tidak ada sekutu terluka di samping.');
  }
  const amount = Math.min(t.heal, target.maxHp - target.hp);
  target.hp += amount;
  healer.hasActed = true;
  const ev = { kind: EVT_HEAL, unitId: healer.id, targetId: target.id, amount, x: target.x, y: target.y };
  state.events.push(ev);
  return { ok: true, events: [ev] };
}

function fail(state, message) {
  state.log.push(message);
  return { ok: false, events: [] };
}

// End the active unit's turn and advance the queue. When the queue is
// empty a new round starts (fort healing, flags reset).
export function endTurn(state) {
  if (state.phase !== 'play') return;
  advanceQueue(state);
}

export function activeUnit(state) {
  return state.activeId ? unitById(state, state.activeId) : null;
}

function startRound(state) {
  for (const u of state.units) {
    u.hasMoved = false;
    u.hasActed = false;
  }
  state.queue = aliveUnits(state).slice().sort(compareInitiative).map((u) => u.id);
  advanceQueue(state, true);
}

function advanceQueue(state, isNewRound = false) {
  // Skip dead units still sitting in the queue.
  while (state.queue.length) {
    const id = state.queue.shift();
    const u = unitById(state, id);
    if (u && u.alive) {
      state.activeId = id;
      state.events.push({ kind: EVT_TURN, unitId: id });
      return;
    }
  }
  // Queue empty: new round.
  if (state.phase !== 'play') return;
  state.round += 1;
  applyFortHealing(state);
  state.events.push({ kind: EVT_ROUND, round: state.round });
  startRound(state);
}

// Units standing on a fort tile recover HP at the start of each round.
function applyFortHealing(state) {
  for (const u of aliveUnits(state)) {
    const terrain = TERRAIN[terrainAt(u.x, u.y)];
    if (terrain && terrain.heals && u.hp < u.maxHp) {
      const amount = Math.min(terrain.heals, u.maxHp - u.hp);
      u.hp += amount;
      state.events.push({ kind: EVT_HEAL, unitId: u.id, targetId: u.id, amount, x: u.x, y: u.y, source: 'fort' });
    }
  }
}

function checkEnd(state) {
  if (aliveUnits(state, SIDE_ENEMY).length === 0) {
    state.phase = 'won';
    state.events.push({ kind: EVT_WIN });
  } else if (aliveUnits(state, SIDE_PLAYER).length === 0) {
    state.phase = 'lost';
    state.events.push({ kind: EVT_LOSE });
  }
}

// ---- Enemy AI ----
// One enemy unit's turn: healers heal the most-hurt adjacent ally if
// any; otherwise move toward the nearest player unit (BFS step that
// minimises Chebyshev distance to the target, tie-broken by lowest cost
// then lowest x then lowest y) and attack if a target is in range after
// moving. Returns the events produced.
export function runEnemyTurn(state, unit) {
  const events = [];
  if (!unit || !unit.alive || state.phase !== 'play') return events;

  // 1. Heal first if a hurt ally is adjacent.
  const t = UNIT_TYPES[unit.type];
  if (t.heal) {
    const targets = healTargets(state, unit);
    if (targets.length) {
      targets.sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp));
      const r = doHeal(state, unit, targets[0]);
      events.push(...r.events);
      return events;
    }
  }

  // 2. Attack from current position if possible.
  let targets = attackTargets(state, unit);
  if (!targets.length && !unit.hasMoved) {
    // 3. Move toward the nearest player unit.
    const foes = aliveUnits(state, SIDE_PLAYER);
    foes.sort((a, b) => tileDistance(unit.x, unit.y, a.x, a.y) - tileDistance(unit.x, unit.y, b.x, b.y));
    const nearest = foes[0];
    if (nearest) {
      const range = moveRange(state, unit);
      let best = null; // [key, dist, cost]
      for (const [key, cost] of range) {
        const [x, y] = key.split(',').map(Number);
        const d = tileDistance(x, y, nearest.x, nearest.y);
        if (!best || d < best[1] || (d === best[1] && (cost < best[2] || (cost === best[2] && (x < best[3] || (x === best[3] && y < best[4])))))) {
          best = [key, d, cost, x, y];
        }
      }
      if (best) {
        const r = doMove(state, unit, best[3], best[4]);
        events.push(...r.events);
      }
    }
    targets = attackTargets(state, unit);
  }

  // 4. Attack the weakest target in range (lowest HP, then lowest defense).
  if (targets.length && !unit.hasActed) {
    targets.sort((a, b) => (a.hp - b.hp) || (defenseOf(state, a) - defenseOf(state, b)));
    const r = doAttack(state, unit, targets[0]);
    events.push(...r.events);
  }
  return events;
}

// Run every queued enemy turn in sequence until a player unit is active
// or the game ends. The UI calls this after the player ends a turn;
// it returns all events produced.
export function runEnemyPhase(state) {
  const events = [];
  let guard = 0;
  while (state.phase === 'play' && guard++ < 50) {
    const u = activeUnit(state);
    if (!u) break;
    if (u.side === SIDE_PLAYER) break;
    events.push(...runEnemyTurn(state, u));
    if (state.phase !== 'play') break;
    endTurn(state);
  }
  return events;
}

// Drain and return pending events (floaters, log lines).
export function drainEvents(state) {
  const evs = state.events;
  state.events = [];
  return evs;
}
