// Benteng Senja — config.js
// Unit types, terrain definitions, map layout (10x8), initiative rules.
// Plain data + tiny helpers. No DOM, no network.

export const GRID_W = 10;
export const GRID_H = 8;

// ---- Terrain ----
// moveCost: null = impassable. defenseBonus added to a unit standing on it.
export const TERRAIN = {
  grass:  { name: 'Rumput',  moveCost: 1,    defenseBonus: 0, color: '#7fae5a', dark: '#6d9c4c' },
  forest: { name: 'Hutan',   moveCost: 2,    defenseBonus: 1, color: '#3f7d3a', dark: '#356b31' },
  river:  { name: 'Sungai',  moveCost: null, defenseBonus: 0, color: '#4a90c2', dark: '#3a7ab0' },
  bridge: { name: 'Jembatan',moveCost: 1,    defenseBonus: 0, color: '#a08050', dark: '#8d6f43' },
  fort:   { name: 'Benteng', moveCost: 1,    defenseBonus: 1, color: '#b8a06a', dark: '#a08d5c', heals: 3 },
};

// Map rows (y = 0 top). Legend: . grass, F forest, ~ river, = bridge, B fort.
// River runs down column 5 (x=5) rows 0-7 except the bridge at row 4.
// Fort sits at (2,1) near the player side; forests cluster mid-field.
export const MAP_ROWS = [
  '...F.~....',
  '..B..~.F..',
  '...F.~....',
  '.F...~..F.',
  '.....=....',
  '..F..~.F..',
  '.....~..F.',
  '...F.~....',
];

export function terrainAt(x, y) {
  if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) return null;
  const ch = MAP_ROWS[y][x];
  switch (ch) {
    case 'F': return 'forest';
    case '~': return 'river';
    case '=': return 'bridge';
    case 'B': return 'fort';
    default: return 'grass';
  }
}

// ---- Unit types ----
// range: attack range in tiles (Chebyshev distance). heal: amount healed
// by a heal action. minRange: archers cannot shoot adjacent targets.
export const UNIT_TYPES = {
  ksatria: {
    key: 'ksatria', name: 'Ksatria', symbol: 'K',
    hp: 30, move: 3, range: 1, damage: 9, defense: 3,
    color: '#2563eb', dark: '#1d4ed8', desc: 'Pedang jarak dekat, HP tinggi',
  },
  pemanah: {
    key: 'pemanah', name: 'Pemanah', symbol: 'A',
    hp: 18, move: 3, range: 3, damage: 7, defense: 1,
    color: '#0ea5e9', dark: '#0284c7', desc: 'Panah jarak jauh (min. jarak 2)',
    minRange: 2,
  },
  pendekar: {
    key: 'pendekar', name: 'Pendekar', symbol: 'P',
    hp: 24, move: 4, range: 1, damage: 8, defense: 2,
    color: '#7c3aed', dark: '#6d28d9', desc: 'Pedang seimbang, gerak cepat',
  },
  tabib: {
    key: 'tabib', name: 'Tabib', symbol: 'T',
    hp: 16, move: 3, range: 1, damage: 4, defense: 1, heal: 8,
    color: '#16a34a', dark: '#15803d', desc: 'Menyembuhkan sekutu di sampingnya',
  },
  penombak: {
    key: 'penombak', name: 'Penombak', symbol: 'S',
    hp: 22, move: 3, range: 2, damage: 8, defense: 2,
    color: '#0891b2', dark: '#0e7490', desc: 'Tombak menjangkau 2 petak',
  },
  // ---- Enemies (red) ----
  bandit: {
    key: 'bandit', name: 'Bandit', symbol: 'b',
    hp: 16, move: 3, range: 1, damage: 6, defense: 1,
    color: '#dc2626', dark: '#b91c1c', desc: 'Perampok pedang',
  },
  pemanahMusuh: {
    key: 'pemanahMusuh', name: 'Bandit Panah', symbol: 'a',
    hp: 13, move: 3, range: 3, damage: 6, defense: 0,
    color: '#ea580c', dark: '#c2410c', desc: 'Panah jarak jauh (min. jarak 2)',
    minRange: 2,
  },
  perampok: {
    key: 'perampok', name: 'Perampok', symbol: 'r',
    hp: 22, move: 2, range: 1, damage: 8, defense: 2,
    color: '#991b1b', dark: '#7f1d1d', desc: 'Perampok berat, pukulan keras',
  },
  dukun: {
    key: 'dukun', name: 'Dukun', symbol: 'd',
    hp: 14, move: 3, range: 1, damage: 3, defense: 0, heal: 7,
    color: '#be185d', dark: '#9d174d', desc: 'Menyembuhkan sekutu di sampingnya',
  },
};

// Player squad: [type, x, y] — starts on the left bank.
export const PLAYER_SQUAD = [
  ['ksatria', 1, 3],
  ['pemanah', 1, 5],
  ['pendekar', 2, 4],
  ['tabib', 0, 4],
  ['penombak', 2, 2],
];

// Enemy force: [type, x, y] — starts on the right bank.
export const ENEMY_SQUAD = [
  ['bandit', 8, 2],
  ['bandit', 8, 5],
  ['pemanahMusuh', 9, 3],
  ['perampok', 7, 4],
  ['dukun', 9, 6],
  ['bandit', 7, 1],
];

// ---- Turn order / initiative ----
// Units act in initiative order: higher move first, ties broken by side
// (player before enemy), then by unit id (stable, deterministic).
// Each unit gets one turn per round: it may move once and act once
// (attack or heal), in either order. Ending the unit's turn advances
// the queue; when the queue empties, a new round starts and fort tiles
// heal units standing on them.
export function initiativeOf(unit) {
  const type = UNIT_TYPES[unit.type];
  return type.move * 10 + (unit.side === 'player' ? 5 : 0);
}

export function compareInitiative(a, b) {
  const d = initiativeOf(b) - initiativeOf(a);
  if (d !== 0) return d;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Chebyshev distance (diagonal steps count as 1) — grid movement uses
// 8-directional adjacency, matching the BFS in world.js.
export function tileDistance(ax, ay, bx, by) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export const GAME_NAME = 'Benteng Senja';
export const OBJECTIVE = 'Kalahkan semua bandit! Lindungi pasukanmu.';
