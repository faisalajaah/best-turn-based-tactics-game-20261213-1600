// Benteng Senja — shots.js
// Staged screenshot scenes behind ?shot=<name>&seed=N. Every scene is
// built by playing the real rules (world.js actions: doMove, doAttack,
// doHeal, endTurn) from a fresh state — never by drawing fake pixels —
// then the real renderer paints the resulting state once. Deterministic
// for a given seed.
//
// Scenes: start (opening board, active unit selected, move range shown),
// range (a unit mid-board with move + attack ranges visible), combat
// (a real attack just landed: enemy adjacent, damage floater, HP down),
// victory (all enemies defeated, victory overlay up).

import { UNIT_TYPES, tileDistance } from './config.js';
import {
  activeUnit, aliveUnits, attackTargets, healTargets,
  moveRange, attackRangeTiles, doMove, doAttack, doHeal, endTurn,
} from './world.js';

function bestMoveTile(state, unit, target) {
  const range = moveRange(state, unit);
  let best = null;
  for (const [key, cost] of range) {
    const [x, y] = key.split(',').map(Number);
    const d = tileDistance(x, y, target.x, target.y);
    if (!best
      || d < best.d
      || (d === best.d && (cost < best.cost
        || (cost === best.cost && (x < best.x || (x === best.x && y < best.y)))))) {
      best = { x, y, d, cost };
    }
  }
  return best;
}

function nearestEnemy(state, unit) {
  const foes = aliveUnits(state, 'enemy');
  if (!foes.length) return null;
  foes.sort((a, b) => tileDistance(unit.x, unit.y, a.x, a.y) - tileDistance(unit.x, unit.y, b.x, b.y));
  return foes[0];
}

// One scripted player turn: attack the weakest target in range if any,
// else heal an adjacent hurt ally (Tabib), else step toward the nearest
// enemy and attack after moving. Returns the attack that landed, if any.
function scriptedPlayerAction(state, unit) {
  const targets = attackTargets(state, unit);
  if (targets.length) {
    targets.sort((a, b) => a.hp - b.hp);
    const def = targets[0];
    const before = def.hp;
    const r = doAttack(state, unit, def);
    if (r.ok) return { attacker: unit, defender: def, dmg: before - def.hp };
    return null;
  }
  const t = UNIT_TYPES[unit.type];
  if (t.heal) {
    const hurt = healTargets(state, unit);
    if (hurt.length) {
      hurt.sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp));
      doHeal(state, unit, hurt[0]);
      return null;
    }
  }
  const foe = nearestEnemy(state, unit);
  if (!foe) return null;
  const tile = bestMoveTile(state, unit, foe);
  if (tile) doMove(state, unit, tile.x, tile.y);
  const after = attackTargets(state, unit);
  if (after.length) {
    after.sort((a, b) => a.hp - b.hp);
    const def = after[0];
    const before = def.hp;
    const r = doAttack(state, unit, def);
    if (r.ok) return { attacker: unit, defender: def, dmg: before - def.hp };
  }
  return null;
}

// Drive the turn queue forward with scripted player turns. Enemy turns
// are skipped (endTurn without acting) so the scripted side always wins;
// this keeps the scenes deterministic and honest — every move and every
// hit is a real world.js action. Stops early when `untilAttack` lands.
// Returns { attack } with the first player attack, if any.
function drive(state, { untilAttack = false, maxSteps = 600 } = {}) {
  let steps = 0;
  let firstAttack = null;
  while (state.phase === 'play' && steps < maxSteps) {
    steps += 1;
    const u = activeUnit(state);
    if (!u) break;
    if (u.side === 'player') {
      const atk = scriptedPlayerAction(state, u);
      if (atk && !firstAttack) {
        firstAttack = atk;
        if (untilAttack) return { attack: firstAttack, steps };
      }
    }
    endTurn(state);
  }
  return { attack: firstAttack, steps };
}

function sceneStart(game) {
  const { select } = game;
  const active = activeUnit(game.state);
  if (active) select(active.id);
  game.setMessage('Ronde 1 — pilih unit biru, lalu gerakkan ke petak biru.');
  return { ok: true, note: `start: ${active ? UNIT_TYPES[active.type].name : 'none'} selected` };
}

function sceneRange(game) {
  const { state, ui, select } = game;
  const archer = state.units.find((u) => u.type === 'pemanah' && u.alive);
  if (!archer) return { ok: false, note: 'range: pemanah not found' };
  // Walk the archer toward the middle of the board with a real move.
  const r = doMove(state, archer, 3, 5);
  if (!r.ok) return { ok: false, note: 'range: pemanah could not move to (3,5)' };
  select(archer.id);
  // The unit has moved, so the live UI hides its move range; the scene
  // shows the real computed ranges for the staged position instead.
  ui.moveTiles = moveRange(state, archer);
  ui.attackTiles = attackRangeTiles(state, archer);
  game.setMessage('Pemanah di tengah papan — biru: jangkauan gerak, merah: jangkauan serang.');
  return { ok: true, note: 'range: pemanah at (3,5)' };
}

function sceneCombat(game) {
  const { state, ui, select, addFloater } = game;
  const { attack } = drive(state, { untilAttack: true });
  if (!attack) return { ok: false, note: 'combat: no attack landed in scripted play' };
  select(attack.attacker.id);
  ui.attackTiles = attackRangeTiles(state, attack.attacker);
  addFloater(attack.defender.x, attack.defender.y, `-${attack.dmg}`, '#f87171');
  game.setMessage(`${UNIT_TYPES[attack.attacker.type].name} menyerang ${UNIT_TYPES[attack.defender.type].name}: -${attack.dmg} HP.`);
  return { ok: true, note: `combat: ${attack.attacker.type} hit ${attack.defender.type} for ${attack.dmg}` };
}

function sceneVictory(game) {
  const { state, select } = game;
  drive(state, { untilAttack: false });
  if (state.phase !== 'won') return { ok: false, note: `victory: phase is ${state.phase} after scripted play` };
  const survivor = aliveUnits(state, 'player')[0];
  if (survivor) select(survivor.id);
  game.setMessage(`MENANG! Semua bandit dikalahkan dalam ${state.round} ronde.`);
  return { ok: true, note: `victory: won in round ${state.round}` };
}

export function stageShot(name, game) {
  switch (name) {
    case 'start': return sceneStart(game);
    case 'range': return sceneRange(game);
    case 'combat': return sceneCombat(game);
    case 'victory': return sceneVictory(game);
    default: return sceneStart(game);
  }
}
