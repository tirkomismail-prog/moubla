// Melee rules: timings, directional blocking, hit detection and damage.
import { ITEMS } from '../data/items.js';
import { clamp, wrapAngle } from '../core/util.js';

export const T = {
  windup: 0.42,
  swing: 0.3,
  hitAt: 0.45, // fraction of the swing when the hit is checked
  recover: 0.34,
  bounce: 0.6,
  stun: 0.38,
  blockRaise: 0.1,
  switch: 0.55,
};

// a man's radius on foot (Agent.radius; on a horse, his horse's); how much
// farther a blow from a horse reaches (pickMeleeTarget); as far past its
// reach as anyone can be hit (the largest radius, a horse's 0.85, and a
// little more for one pushed on since the grid was built)
export const MAN_RADIUS = 0.36;
export const HORSE_REACH = 0.5;
const PICK_PAD = 1;

// Direction the defender must block for a given attack direction.
// An attack from the attacker's right arrives at the defender's left.
export function requiredBlock(dir) {
  switch (dir) {
    case 'right':
      return 'left';
    case 'left':
      return 'right';
    case 'overhead':
      return 'up';
    default:
      return 'down';
  }
}

export function allowedDir(weapon, dir) {
  const dirs = weapon.dirs || ['right'];
  if (dirs.includes(dir)) return dir;
  if (dir === 'thrust' && dirs.includes('overhead')) return 'overhead';
  if ((dir === 'left' || dir === 'right') && dirs.includes('thrust') && !dirs.includes('left')) return 'thrust';
  if (dir === 'overhead' && dirs.includes('right')) return 'right';
  return dirs[0];
}

export function attackDamage(weapon, dir) {
  if (dir === 'thrust' && weapon.thrust) return weapon.thrust;
  if (weapon.swing) return weapon.swing;
  return weapon.thrust || [10, 'blunt'];
}

const SOAK = { cut: 0.5, pierce: 0.33, blunt: 0.25 };
const REDUCE = { cut: 0.012, pierce: 0.009, blunt: 0.007 };

export function computeDamage(raw, dtype, armor, rand = Math.random) {
  const soak = armor * (SOAK[dtype] ?? 0.4) * (0.5 + rand() * 0.5);
  const reduce = Math.min(0.75, armor * (REDUCE[dtype] ?? 0.01));
  return Math.max(0, raw - soak) * (1 - reduce);
}

// Is `def` blocking the attack coming from `att` in direction `dir`?
export function isBlocked(att, def, dir) {
  const a = def.action;
  if (a.s !== 'block' || a.t < T.blockRaise) return false;
  return covers(att, def, dir, a.blockDir);
}

// Whether a block of `def` held `blockDir` (his shield, if he has one up)
// covers the attack from `att` in direction `dir`.
function covers(att, def, dir, blockDir) {
  const toAtt = Math.atan2(att.pos.x - def.pos.x, att.pos.z - def.pos.z);
  const rel = Math.abs(wrapAngle(toAtt - def.aimYaw));
  const sh = def.activeShield();
  if (sh) return rel < (ITEMS[sh].arc || 1.4);
  if (rel > 1.1) return false;
  return blockDir === requiredBlock(dir);
}

// Will `def` block the attack from `att` in direction `dir` `ahead` s from
// now, the battle's time `now` (isBlocked then, as things stand: his block
// raised by then, T.blockRaise after he began it; or one an AI has planned,
// ai.js defend's blockAt..blockUntil, and can begin)? For the pose only
// (strike.js): no random numbers drawn.
export function blockAhead(att, def, dir, ahead, now) {
  const a = def.action;
  const ai = !def.isPlayer && def.ai;
  const at = now + ahead;
  if (a.s === 'block') {
    if (a.t + ahead < T.blockRaise) return false;
    if (ai && ai.blockUntil && at >= ai.blockUntil) return false;
    return covers(att, def, dir, a.blockDir);
  }
  if (!ai || !ai.blockAt || at < ai.blockAt + T.blockRaise || at >= ai.blockUntil) return false;
  if (a.s !== 'idle' && a.s !== 'recover') return false;
  return covers(att, def, dir, ai.blockDir);
}

// Whom a melee swing in direction `dir` would meet now (the first thing the
// blade of a cut meets, the nearest in the arc of an overhead blow or a
// thrust), or null: findMeleeTarget's choice without its roll, no random
// numbers drawn (the pose aims the blade at him before the hit:
// strike.js trackStrike).
export function pickMeleeTarget(battle, att, weapon, dir, near = null) {
  const reach = weapon.reach + 0.55 + (att.horse ? HORSE_REACH : 0);
  // (`near`: an array of the pose's to put whom it asks about into, only as
  // far as one can be hit from, PICK_PAD: the same choice)
  const cands = near ? battle.nearby(att.pos.x, att.pos.z, reach + PICK_PAD, near) : battle.nearby(att.pos.x, att.pos.z, reach + 1.6);
  let best = null;
  let bestKey = Infinity;
  for (const t of cands) {
    if (t === att || !t.alive || !battle.areEnemies(att, t)) continue;
    const dx = t.pos.x - att.pos.x;
    const dz = t.pos.z - att.pos.z;
    // (one clearly out of reach passed over before the exact distance: the
    // same choice, sooner, as the pose asks every step)
    const far = reach + t.radius + 0.01;
    if (dx * dx + dz * dz > far * far) continue;
    const d = Math.hypot(dx, dz) - t.radius;
    if (d > reach) continue;
    if (Math.abs(t.pos.y - att.pos.y) > 2.6) continue;
    const rel = wrapAngle(Math.atan2(dx, dz) - att.aimYaw);
    let key;
    if (dir === 'left' || dir === 'right') {
      if (Math.abs(rel) > 1.3) continue;
      key = dir === 'right' ? rel : -rel; // first thing the blade meets
    } else {
      const arc = dir === 'thrust' ? 0.38 : 0.5;
      if (Math.abs(rel) > arc + Math.atan2(t.radius, Math.max(0.3, d + t.radius))) continue;
      key = d;
    }
    if (key < bestKey) {
      bestKey = key;
      best = t;
    }
  }
  return best;
}

// Find the victim of a melee swing at the moment of impact: whom it meets
// (pickMeleeTarget), and on foot against a rider the roll whether it is his
// horse (55 %; an overhead blow or a polearm always the rider).
// Returns { target, horse:boolean } or null.
export function findMeleeTarget(battle, att, weapon, dir) {
  const best = pickMeleeTarget(battle, att, weapon, dir);
  if (!best) return null;
  let horse = false;
  if (best.horse && !att.horse) {
    const polearm = weapon.reach >= 1.5;
    horse = !(dir === 'overhead' || polearm) && Math.random() < 0.55;
  }
  return { target: best, horse };
}

// Speed bonus from relative motion (mounted charges hit harder).
export function speedBonus(att, target, lance = false) {
  const dx = target.pos.x - att.pos.x;
  const dz = target.pos.z - att.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const rel = ((att.vel.x - target.vel.x) * dx + (att.vel.z - target.vel.z) * dz) / d;
  if (lance) return clamp(1 + rel * 0.12, 0.6, 2.6);
  return clamp(1 + rel * 0.05, 0.75, 1.7);
}
