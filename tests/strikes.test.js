// The blade on the one it is meant for (stage 4.6, src/battle/strike.js), on
// the lowest graphics' procedural body: where the blade is as the blow
// lands, the same target as the rule's, a new target and a turn of the aim
// in the middle of a swing, and the arm eased into a bounce, a stun and a
// blow after a blow. And what was made cheaper after it (stage 4.6, step
// 2b) the same to the last bit: a cut worked out in plain numbers, the
// rig's parts turned without three.js's round of callbacks, the low
// graphics' second hand kept while nothing moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { wrapAngle } from '../src/core/util.js';
import { mulberry32 } from '../src/core/rng.js';
import { Agent } from '../src/battle/agent.js';
import { T, MAN_RADIUS, findMeleeTarget, pickMeleeTarget, blockAhead, isBlocked, requiredBlock } from '../src/battle/combat.js';
import { meleeWant } from '../src/battle/ai.js';
import { trackStrike, blowStep, strikeHit, contactOf, shortOf, solveStrike, SHIFT_TIME } from '../src/battle/strike.js';
import { SkinnedHuman, worldQuat } from '../src/battle/character.js';
import { stature } from '../src/battle/stature.js';
import { bladeOf, blowGauge, updateWorld } from '../src/battle/gauge.js';
import { runDuels } from '../src/benchmodes.js';
import { ITEMS } from '../src/data/items.js';

// A battle as tools/measure/lowrig.mjs stubs it: flat ground, no scene drawn,
// every soldier near every other.
function stubBattle() {
  const battle = {
    terrain: { type: 'plains', heightAt: () => 0, walkable: () => true },
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    gfx: { standard: false },
    settings: {},
    attackSeq: 1,
    time: 0,
    corpses: [],
    agents: [],
    props: {
      add(geo) {
        const h = new THREE.Object3D();
        h.userData.prop = { geo };
        return h;
      },
      remove(h) {
        if (h.parent) h.parent.remove(h);
      },
      toWorld() {},
    },
    hud: { message() {} },
    sound() {},
    releaseHorse() {},
    onDeath() {},
    areEnemies: (a, b) => a.team !== b.team,
    nearby() {
      return this.agents;
    },
  };
  battle.camera.position.set(4, 2, 1);
  battle.camera.updateMatrixWorld();
  return battle;
}
function man(battle, team, weapon, shield = null, horse = null, x = 0, z = 0) {
  const a = new Agent(battle, { team, x, z, loadout: { weapons: [weapon], shield, armor: 'padded', helmet: null, horse } });
  battle.scene.add(a.rig.root);
  battle.agents.push(a);
  return a;
}
function place(a, x, z, yaw) {
  a.pos.set(x, 0, z);
  a.vel.set(0, 0, 0);
  a.yaw = a.faceYaw = a.aimYaw = a.bodyYaw = yaw;
  a.aimPitch = 0;
  if (a.horse) {
    a.horse.yaw = yaw;
    a.horse.speed = 0;
  }
  a.setAction('idle');
}
// Every bone of the procedural rig: how far it turned since `prev` (rad;
// the arms, the wrist, the torso, the neck), and its turns now
function rigTurns(a) {
  const r = a.rig;
  return [r.armR, r.wristR, r.armL, r.torso, r.neck].map((o) => o.quaternion.clone());
}
function maxTurn(prev, now, which = null) {
  let m = 0;
  for (let i = 0; i < now.length; i++) {
    const t = prev[i].angleTo(now[i]);
    if (t > m) {
      m = t;
      if (which) which.bone = ['armR', 'wristR', 'armL', 'torso', 'neck'][i];
    }
  }
  return m;
}

// The rule of the hit as it was before stage 4.6 (combat.js
// findMeleeTarget at 23fa1d4, word for word): what findMeleeTarget (now
// pickMeleeTarget and the roll) must still pick.
function findMeleeTargetBefore(battle, att, weapon, dir) {
  const reach = weapon.reach + 0.55 + (att.horse ? 0.5 : 0);
  const cands = battle.nearby(att.pos.x, att.pos.z, reach + 1.6);
  let best = null;
  let bestKey = Infinity;
  for (const t of cands) {
    if (t === att || !t.alive || !battle.areEnemies(att, t)) continue;
    const dx = t.pos.x - att.pos.x;
    const dz = t.pos.z - att.pos.z;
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
  if (!best) return null;
  let horse = false;
  if (best.horse && !att.horse) {
    const polearm = weapon.reach >= 1.5;
    horse = !(dir === 'overhead' || polearm) && Math.random() < 0.55;
  }
  return { target: best, horse };
}

test('the rule picks whom it picked: findMeleeTarget (pickMeleeTarget and the roll) as before stage 4.6, in 10 000 seeded cases and on the edge of reach', () => {
  const rand = mulberry32(46401);
  const weapons = Object.keys(ITEMS).filter((k) => ITEMS[k].slot === 'melee');
  const dirs = ['left', 'right', 'overhead', 'thrust'];
  let found = 0;
  let horses = 0;
  let edge = 0;
  for (let n = 0; n < 12000; n++) {
    const att = { team: 0, alive: true, pos: { x: rand() * 4 - 2, y: rand() * 0.3, z: rand() * 4 - 2 }, aimYaw: rand() * 6.28 - 3.14, horse: rand() < 0.2 ? {} : null, radius: 0.36 };
    const weapon = ITEMS[weapons[Math.floor(rand() * weapons.length)]];
    const dir = dirs[Math.floor(rand() * dirs.length)];
    const all = [att];
    const count = 1 + Math.floor(rand() * 7);
    // (the last 2000: each foe on the edge of the reach, or of where
    // pickMeleeTarget passes over one clearly out of it before the exact
    // distance (0.01 m past it), 1e-9 m in or out, within the arcs)
    const onEdge = n >= 10000;
    const reach = weapon.reach + 0.55 + (att.horse ? 0.5 : 0);
    for (let i = 0; i < count; i++) {
      const horse = rand() < 0.3;
      const radius = horse ? 0.85 : 0.36;
      let pos;
      if (onEdge) {
        const r = reach + radius + (rand() < 0.5 ? 0 : 0.01) + (rand() < 0.5 ? -1e-9 : 1e-9);
        const yaw = att.aimYaw + (rand() - 0.5) * 0.9;
        pos = { x: att.pos.x + Math.sin(yaw) * r, y: att.pos.y, z: att.pos.z + Math.cos(yaw) * r };
      } else pos = { x: att.pos.x + rand() * 6 - 3, y: rand() * 3.2, z: att.pos.z + rand() * 6 - 3 };
      all.push({ team: rand() < 0.75 ? 1 : 0, alive: rand() < 0.9, pos, horse: horse ? {} : null, radius });
    }
    const battle = { nearby: () => all, areEnemies: (a, b) => a.team !== b.team };
    // (the same stream for both, its draws counted)
    const seed = Math.floor(rand() * 2 ** 31);
    const keep = Math.random;
    const draws = [0, 0];
    let a;
    let b;
    let picked;
    try {
      const s1 = mulberry32(seed);
      Math.random = () => (draws[0]++, s1());
      a = findMeleeTarget(battle, att, weapon, dir);
      const s2 = mulberry32(seed);
      Math.random = () => (draws[1]++, s2());
      b = findMeleeTargetBefore(battle, att, weapon, dir);
      Math.random = () => {
        throw new Error('pickMeleeTarget drew a random number');
      };
      picked = pickMeleeTarget(battle, att, weapon, dir);
    } finally {
      Math.random = keep;
    }
    assert.deepEqual(a, b, `case ${n}`);
    assert.equal(draws[0], draws[1], `case ${n}: random numbers drawn`);
    assert.equal(picked, b ? b.target : null, `case ${n}: pickMeleeTarget`);
    if (a) found++;
    if (a && a.horse) horses++;
    if (onEdge && a) edge++;
  }
  // (the cases cover misses, hits, horses hit, and the edge both ways)
  assert.ok(found > 2000 && found < 10000, `${found} found`);
  assert.ok(horses > 50, `${horses} horses`);
  assert.ok(edge > 300 && edge < 1900, `${edge} found on the edge`);
});

test('the blade lands on the body: every weapon and blow, on foot and on a horse, at the distances fought at (gauge.js)', async () => {
  const keep = Math.random;
  Math.random = mulberry32(46301);
  let cases;
  try {
    const battle = stubBattle();
    const cast = {
      foot: man(battle, 0, 'sword_arming', 'shield_heater'),
      rider: man(battle, 0, 'sword_fine', 'shield_heater', 'courser', 5, 5),
      foe: man(battle, 1, 'axe_war', 'shield_round', null, 10, 10),
      foeRider: man(battle, 1, 'sabre', 'shield_steppe', 'steppe_horse', 15, 15),
    };
    cases = await runDuels(battle, cast);
  } finally {
    Math.random = keep;
  }
  // (and the transitions on foot, duelTransition)
  const turns = cases.filter((c) => c.who === 'turn');
  cases = cases.filter((c) => c.who !== 'turn' && c.who !== 'couch');
  assert.equal(cases.length, 168);
  assert.ok(turns.length >= 50, `${turns.length} transitions`);
  for (const c of turns) assert.ok(c.turnMax !== null && c.turnMax <= 0.25, `${c.w} ${c.dir} ${c.kind}: a bone turns ${c.turnMax} rad in a frame`);
  for (const c of cases) {
    const name = `${c.who} ${c.w} ${c.dir} x${c.f}`;
    if (c.who === 'foot') {
      if (c.f === 0.91 || c.f === 1) assert.ok(c.gapAtHit <= 0.1, `${name}: ${c.gapAtHit}`);
      if (c.f === 1.24) assert.ok(c.gapAtHit <= (c.w === 'spear' ? 0.25 : 0.15), `${name}: ${c.gapAtHit}`);
    }
    if (c.who === 'foot>rider' && (c.f === 0.91 || c.f === 1)) assert.ok(c.gapAtHit <= 0.15, `${name}: ${c.gapAtHit}`);
    if (c.who === 'foot>rider') assert.ok(c.horseDepthMax <= 0.05, `${name}: into the horse ${c.horseDepthMax}`);
    if (c.f === 0.57) assert.ok(c.handGapMin >= 0.03, `${name}: the hand ${c.handGapMin}`);
    if (c.who === 'horse') assert.ok(c.gapAtHit <= 0.15 && c.tipHAtHit <= 1.85 + 0.3, `${name}: ${c.gapAtHit}, point ${c.tipHAtHit} up`);
    if (c.who === 'horse@10') assert.ok(c.gapAtHit <= 0.2, `${name}: ${c.gapAtHit}`);
    assert.ok(c.depthAtHit <= 0.05, `${name}: ${c.depthAtHit} deep`);
    assert.ok(c.depthAfterMax <= 0.12, `${name}: ${c.depthAfterMax} deep after`);
    // the hand not behind the shoulder as the blow lands (but a couched
    // lance's, under the arm)
    if (c.w !== 'lance') assert.ok(c.aheadAtHit >= -0.1, `${name}: the hand ${c.aheadAtHit} ahead of the shoulder`);
    // an overhead blow at the distances fought at comes down onto the head
    // (both hands on a two-handed weapon: level at least), not a poke over
    // it (strike.js TOP_WAYS)
    if (c.who === 'foot' && c.dir === 'overhead' && c.w !== 'spear' && (c.f === 0.91 || c.f === 1)) assert.ok(c.descentAtHit > (c.second ? -0.1 : 0), `${name}: the blade rises ${c.descentAtHit}`);
    // both hands on a two-handed weapon as it lands there (Agent.twoHands)
    if (c.second && c.who === 'foot' && (c.f === 0.91 || c.f === 1)) assert.ok(c.second.atHit <= 0.03, `${name}: the second hand ${c.second.atHit} off the handle`);
  }
  // and from the windup to the end of the recovery, but where the low
  // graphics' straight arms do not reach (docs/soldiers-plan.md asks 95 %:
  // its guards hold the hilt out of the left arm's reach as before stage
  // 4.6, where it was 55 %)
  const held = cases.filter((c) => c.second);
  const frames = held.reduce((n, c) => n + c.second.frames, 0);
  const off = held.reduce((n, c) => n + c.second.off, 0);
  assert.ok(1 - off / frames >= 0.75, `the second hand on the handle in ${(100 * (1 - off / frames)).toFixed(1)} % of frames`);
});

// A swing of `A` (`dir`), stepped and posed at 60 Hz as Battle.step and
// animateAgents would (the hit: strikeHit, `hit` the rule's outcome); `each(t)`
// before each step (t: the swing's time).
function swing(battle, A, dir, { each = () => {}, hit = null, steps = 40 } = {}) {
  const dt = 1 / 60;
  const speed = A.weapon.speed * A.atkSpeed;
  A.setAction('windup', T.windup / speed, { dir, release: true, id: ++battle.attackSeq, holdFor: 0 });
  for (let t = 0; t < T.windup / speed; t += dt) {
    battle.time += dt;
    A.action.t = t;
    trackStrike(battle, A, dt);
    A.animate(dt);
    A.rig.root.updateMatrixWorld(true);
  }
  A.setAction('swing', T.swing / speed, { dir, id: A.action.id, hitDone: false, holdT: 0 });
  for (let i = 0; i < steps; i++) {
    const a = A.action;
    each(a.s === 'swing' ? a.t : null);
    battle.time += dt;
    a.t += dt;
    if (a.s === 'swing' && !a.hitDone) trackStrike(battle, A, dt);
    if (a.s === 'swing' && !a.hitDone && a.t >= T.hitAt * a.dur) {
      a.hitDone = true;
      const h = hit ? hit() : null;
      strikeHit(battle, A, h, !!(h && h.blocked));
      if (h && h.blocked) A.setAction('bounce', T.bounce);
    }
    if (A.action.s === 'swing' && A.action.t >= A.action.dur) A.setAction('recover', T.recover / speed, { dir });
    A.animate(dt);
    A.rig.root.updateMatrixWorld(true);
  }
}

test('a new target, or a 90° turn of the aim with nobody, in the middle of a swing: the point moves there within 0.08 s', () => {
  const keep = Math.random;
  Math.random = mulberry32(46402);
  try {
    // (B first in the arc of a cut from the right, C behind him; B steps
    // out of it)
    const battle = stubBattle();
    const A = man(battle, 0, 'sword_arming');
    const B = man(battle, 1, 'axe_war', null, null, 5, 5);
    const C = man(battle, 1, 'axe_war', null, null, 7, 7);
    place(A, 0, 0, 0);
    place(B, -0.6, 1.25, Math.PI);
    place(C, 0.5, 1.3, Math.PI);
    for (const x of [B, C]) {
      x.animate(1 / 30);
      updateWorld(x);
    }
    let moved = null;
    const trace = [];
    // (sampled until the hit: the point leaves the target after it)
    swing(battle, A, 'right', {
      steps: 9,
      each: (t) => {
        if (t === null || A.action.hitDone) return;
        if (!moved && t >= 0.03) {
          B.pos.x = -6;
          B.animate(0);
          updateWorld(B);
          moved = battle.time;
        }
        if (moved !== null) trace.push([battle.time - moved, A.strike.point.clone(), A.strike.target]);
      },
    });
    assert.ok(trace.length >= 4, `${trace.length} samples`);
    // (the samples reach past SHIFT_TIME: the arrival below is checked)
    assert.ok(trace.some(([t]) => t > SHIFT_TIME + 1 / 60), `the last sample ${trace[trace.length - 1][0].toFixed(3)} s after the change`);
    const goal = contactOf(battle, A, C, 'right', 0, false, { c: new THREE.Vector3() }).c;
    for (const [t, p, target] of trace) {
      // (whom the next step picks)
      if (t >= 1 / 60 - 1e-9) assert.ok(target === C, `${t.toFixed(3)} s: not the man behind`);
      // (there within SHIFT_TIME; on the way before, not at once)
      if (t > SHIFT_TIME + 1 / 60) assert.ok(p.distanceTo(goal) < 0.03, `${t.toFixed(3)} s: ${p.distanceTo(goal).toFixed(3)} m off`);
    }
    // nobody: a turn of the aim by 90 degrees
    place(B, -6, 0, 0);
    place(C, 6, 0, 0);
    const turned = [];
    let at = null;
    swing(battle, A, 'right', {
      steps: 9,
      each: (t) => {
        if (t === null || A.action.hitDone) return;
        if (at === null && t >= 0.03) {
          A.aimYaw = A.faceYaw = Math.PI / 2;
          at = battle.time;
        }
        if (at !== null) turned.push([battle.time - at, A.strike.point.clone()]);
      },
    });
    const want = meleeWant(A.weapon, MAN_RADIUS, false);
    const aimed = new THREE.Vector3(want, 1.38, 0);
    assert.ok(turned.some(([t]) => t > SHIFT_TIME + 1 / 60), `the last sample ${turned[turned.length - 1][0].toFixed(3)} s after the turn`);
    let first = null;
    for (const [t, p] of turned) {
      if (first === null) first = p.distanceTo(aimed);
      if (t > SHIFT_TIME + 1 / 60) assert.ok(p.distanceTo(aimed) < 0.03, `${t.toFixed(3)} s: ${p.distanceTo(aimed).toFixed(3)} m off the aim`);
    }
    assert.ok(first > 0.3, `moved at once: ${first}`);
  } finally {
    Math.random = keep;
  }
});

test('the arm eases into a bounce off a block, a stun and a blow after a blow: no bone turns over 0.25 rad in a frame of 60', () => {
  const keep = Math.random;
  Math.random = mulberry32(46403);
  try {
    const battle = stubBattle();
    for (const [weapon, shield] of [['sword_arming', 'shield_heater'], ['greatsword', null], ['spear', null], ['mace_iron', 'shield_round']]) {
      for (const dir of ITEMS[weapon].dirs) {
        battle.agents.length = 0;
        const A = man(battle, 0, weapon, shield);
        const D = man(battle, 1, 'sword_arming', 'shield_heater', null, 5, 5);
        place(A, 0, 0, 0);
        place(D, 0, 1.3, Math.PI);
        D.setAction('block', 0, { blockDir: 'up' });
        D.action.t = 1;
        D.animate(1 / 30);
        updateWorld(D);
        // (the frames shown while he does `act`, the first the one shown
        // just before: each() runs before a step's pose)
        const frames = (act) => (act ? shown.filter((f) => f.act === act).map((f) => f.turns) : []);
        const which = {};
        const worstOf = (list) => list.reduce((m, f, i) => (i ? Math.max(m, maxTurn(list[i - 1], f, m < 0.25 ? which : null)) : m), 0);
        let shown = [];
        // a blocked blow: the bounce from where the blade met the shield
        let bounce = null;
        swing(battle, A, dir, {
          steps: 40,
          hit: () => ({ target: D, horse: false, blocked: true }),
          each: () => {
            if (A.action.s === 'bounce' && !bounce) bounce = A.action;
            shown.push({ act: A.action, turns: rigTurns(A) });
          },
        });
        assert.ok(bounce, `${weapon} ${dir}: no bounce`);
        let worst = worstOf(frames(bounce));
        assert.ok(worst <= 0.25, `${weapon} ${dir}: ${which.bone} turns ${worst.toFixed(3)} rad in a frame from the hit into the bounce`);
        // a stun in the middle of a swing, and a blow begun in the
        // recovery of one (Agent.beginAttack)
        for (const what of ['stun', 'again']) {
          shown = [];
          let from = null;
          swing(battle, A, dir, {
            steps: 50,
            each: (t) => {
              if (!from && what === 'stun' && t !== null && t > 0.06) {
                A.stun(T.stun);
                from = A.action;
              }
              if (!from && what === 'again' && A.action.s === 'recover' && A.action.t > A.action.dur * 0.55) {
                A.beginAttack(dir);
                from = A.action;
              }
              shown.push({ act: A.action, turns: rigTurns(A) });
            },
          });
          assert.ok(from, `${weapon} ${dir} ${what}: not begun`);
          worst = worstOf(frames(from).slice(0, 30));
          assert.ok(worst <= 0.25, `${weapon} ${dir}: ${which.bone} turns ${worst.toFixed(3)} rad in a frame into the ${what === 'stun' ? 'stun' : 'next windup'}`);
        }
      }
    }
  } finally {
    Math.random = keep;
  }
});

test('the swing has no kinks: no frame of 60 turns a bone more than twice (+0.05 rad) as far as both its neighbours', () => {
  const keep = Math.random;
  Math.random = mulberry32(46404);
  try {
    const battle = stubBattle();
    for (const weapon of ['sword_arming', 'greataxe', 'spear', 'mace_iron']) {
      for (const dir of ITEMS[weapon].dirs) {
        // (a block raised at the first frame of the swing: up by the time
        // it lands, the blade goes over to it from his body)
        for (const outcome of ['hit', 'miss', 'late block']) {
          battle.agents.length = 0;
          const A = man(battle, 0, weapon);
          const B = man(battle, 1, outcome === 'late block' ? 'sword_arming' : 'axe_war', null, null, 5, 5);
          place(A, 0, 0, 0);
          place(B, 0, outcome === 'miss' ? 6 : 1.4, Math.PI);
          B.ai.blockUntil = 1e9;
          B.animate(1 / 30);
          updateWorld(B);
          const turns = [];
          const bones = [];
          let prev = null;
          swing(battle, A, dir, {
            steps: 22,
            hit: () => (outcome === 'hit' ? { target: B, horse: false } : outcome === 'late block' ? { target: B, horse: false, blocked: isBlocked(A, B, dir) } : null),
            each: (t) => {
              if (outcome === 'late block') {
                if (t !== null && B.action.s !== 'block') B.setAction('block', 0, { blockDir: requiredBlock(dir) });
                if (B.action.s === 'block') B.action.t += 1 / 60;
                B.animate(1 / 60);
                updateWorld(B);
              }
              const now = rigTurns(A);
              const which = {};
              if (prev && t !== null) {
                turns.push(maxTurn(prev, now, which));
                bones.push(which.bone);
              }
              prev = now;
            },
          });
          for (let i = 1; i + 1 < turns.length; i++) {
            const most = 2 * Math.max(turns[i - 1], turns[i + 1]) + 0.05;
            assert.ok(turns[i] <= most, `${weapon} ${dir} ${outcome}: frame ${i}, ${bones[i]} turns ${turns[i].toFixed(3)} rad, its neighbours ${turns[i - 1].toFixed(3)} and ${turns[i + 1].toFixed(3)}`);
          }
        }
      }
    }
  } finally {
    Math.random = keep;
  }
});

// A blow of `A` driven as swing drives it, its windup `before(t)` each frame
// first, `each()` each frame of the swing (the others moved on at their
// velocity, as the simulation would): where the foot his blow steps with
// lands on the low graphics' stance (stance.js, A.animate), and when.
function stepLanding(battle, A, dir, { before = () => {}, each = () => {} } = {}) {
  const dt = 1 / 60;
  const speed = A.weapon.speed * A.atkSpeed;
  const S = A._legs;
  A.setAction('windup', T.windup / speed, { dir, release: true, id: ++battle.attackSeq, holdFor: 0 });
  for (let t = 0; t < T.windup / speed; t += dt) {
    battle.time += dt;
    A.action.t = t;
    before(t);
    trackStrike(battle, A, dt);
    A.animate(dt);
  }
  A.setAction('swing', T.swing / speed, { dir, id: A.action.id, hitDone: false, holdT: 0 });
  for (let i = 0; i < 40; i++) {
    const a = A.action;
    battle.time += dt;
    a.t += dt;
    for (const o of battle.agents) if (o !== A) o.pos.addScaledVector(o.vel, dt);
    each();
    if (!a.hitDone) trackStrike(battle, A, dt);
    if (!a.hitDone && a.t >= T.hitAt * a.dur) a.hitDone = true;
    A.animate(dt);
    if (S.landed && S.blowId === a.id) {
      const f = S.feet[S.blowFoot];
      return { x: f.x, z: f.z, at: a.t };
    }
  }
  return null;
}

// (A at the origin facing +z; B a little farther than the AI keeps: a step
// of 0.32 m, A's right foot from 0.12 m to his right of his middle, -x,
// landing at (-0.12, 0.32); C a friend of A's, out of the way)
function stepFight() {
  const battle = stubBattle();
  const A = man(battle, 0, 'sword_arming');
  const B = man(battle, 1, 'axe_war', null, null, 5, 5);
  const C = man(battle, 0, 'axe_war', null, null, 9, 9);
  place(A, 0, 0, 0);
  place(B, 0, meleeWant(A.weapon, B.radius, false) + 0.11, Math.PI);
  return { battle, A, B, C };
}
// (stepLanding with Math.random counted: the landing, the numbers drawn)
function stepCounted(battle, A, dir, hooks) {
  let draws = 0;
  const seeded = Math.random;
  Math.random = () => (draws++, seeded());
  try {
    return { landed: stepLanding(battle, A, dir, hooks), draws };
  } finally {
    Math.random = seeded;
  }
}

test('a blow\'s step lands clear of one walking in (strike.js planStep): 0.4 m from where he will be as it lands, on at his velocity; a shorter step, not none; no number drawn', () => {
  const keep = Math.random;
  Math.random = mulberry32(46601);
  try {
    // one walking in at 3 m/s across where the foot would land: 0.3 m ahead
    // of it as it lands, 0.55 m off it as the swing begins (4121648: the
    // whole step, 0.32 m from him)
    const w = stepFight();
    const speed = w.A.weapon.speed * w.A.atkSpeed;
    const lands = (T.hitAt * T.swing) / speed + 0.03;
    place(w.C, -0.12 - 3 * lands, 0.62, Math.PI / 2);
    const { landed, draws } = stepCounted(w.battle, w.A, 'right', { each: () => w.C.vel.set(3, 0, 0) });
    assert.ok(landed, 'the foot landed');
    assert.equal(draws, 0, 'numbers drawn');
    const d = Math.hypot(w.C.pos.x - landed.x, w.C.pos.z - landed.z);
    assert.ok(d >= 0.4, `the foot lands ${d.toFixed(3)} m from the one walking in`);
    assert.ok(w.A.strike.step.len > 0 && w.A.strike.step.len < 0.32, `a shorter step, not none: ${w.A.strike.step.len}`);
  } finally {
    Math.random = keep;
  }
});

test('a blow\'s step lands clear of the others from where the stance has the foot (strike.js planStep, stance.js blowFootAt): one shoved 0.4 m as his windup ends, his foot stepping after him; no number drawn', () => {
  const keep = Math.random;
  Math.random = mulberry32(46602);
  try {
    // shoved 0.4 m on in the last frame of his windup (and B with him): his
    // right foot stepping after him from where it stood as the swing
    // begins; one standing beside where it lands from there, 0.3 m off it
    // (nearly 0.5 m off where it would land from 0.12 m to the side of his
    // middle: 4121648 stepped there, 0.3 m from him)
    const s = stepFight();
    const end = T.windup / (s.A.weapon.speed * s.A.atkSpeed);
    let beside = false;
    const { landed, draws } = stepCounted(s.battle, s.A, 'right', {
      before: (t) => {
        if (t + 1 / 60 < end || s.A.pos.z > 0) return;
        s.A.pos.z += 0.4;
        s.B.pos.z += 0.4;
      },
      each: () => {
        if (beside) return;
        beside = true;
        const S = s.A._legs;
        const f = S.feet[S.blowFoot];
        place(s.C, (f.fly ? f.sx : f.x) - 0.3, (f.fly ? f.sz : f.z) + 0.32, 0);
      },
    });
    assert.ok(landed, 'the foot landed');
    assert.equal(draws, 0, 'numbers drawn');
    const d = Math.hypot(s.C.pos.x - landed.x, s.C.pos.z - landed.z);
    assert.ok(d >= 0.4, `the foot lands ${d.toFixed(3)} m from the one beside it`);
  } finally {
    Math.random = keep;
  }
});

test('a blow\'s step lands as far from any enemy as from whom it is meant for, 0.5 m (whom it meets may change in the swing), and is asked for where it lands in a long surcoat, 0.7 of it (strike.js planStep)', () => {
  const keep = Math.random;
  Math.random = mulberry32(46603);
  try {
    // (the windup's plan, as his pose makes it, no stance: the right foot
    // from 0.12 m to A's right of his middle, a thrust's step of 0.32 m
    // landing at (-0.12, 0.32))
    const plan = (s, dir) => {
      s.A.setAction('windup', 0.4, { dir, id: ++s.battle.attackSeq, release: true });
      trackStrike(s.battle, s.A, 1 / 60);
      blowStep(s.battle, s.A);
      return s.A.strike.step.len;
    };
    // an enemy to his right, out of a thrust's arc: 0.45 m from where it
    // would land (4121648: 0.4 m from anyone but whom it is meant for, the
    // whole step); a friend there: the whole step
    const e = stepFight();
    const D = man(e.battle, 1, 'axe_war', null, null, 7, 7);
    place(D, -0.12 - 0.45 * Math.sin(1.4), 0.32 + 0.45 * Math.cos(1.4), Math.PI / 2);
    const len = plan(e, 'thrust');
    assert.equal(e.A.strike.target, e.B, 'whom it is meant for');
    assert.ok(len > 0 && len < 0.32, `a shorter step, not none: ${len}`);
    const d = Math.hypot(D.pos.x + 0.12, D.pos.z - len);
    assert.ok(d >= 0.5, `the foot lands ${d.toFixed(3)} m from the enemy`);
    D.team = 0;
    assert.ok(Math.abs(plan(e, 'thrust') - 0.32) < 1e-9, 'by a friend: the whole step');
    // a friend 0.38 m ahead of where the whole step would land, 0.48 m
    // ahead of where a long surcoat's lands (0.7 of it: stance.js,
    // blowBody): his whole step (4121648: shorter); without it shorter
    const k = stepFight();
    place(k.C, -0.12, 0.7, Math.PI);
    const had = k.A.body;
    // (a stand-in for the realistic body's long surcoat: planStep reads only
    // that of it, and its stance, none)
    k.A.body = { longSkirt: true };
    let skirt;
    try {
      skirt = plan(k, 'right');
    } finally {
      k.A.body = had;
    }
    assert.ok(Math.abs(skirt - 0.32) < 1e-9, `in a long surcoat the whole step: ${skirt}`);
    assert.ok(plan(k, 'right') < 0.32, 'without it shorter');
  } finally {
    Math.random = keep;
  }
});

test('a blow\'s step is planned by his pose, not in the simulation\'s step (strike.js blowStep, from Agent.animate): trackStrike (Battle.step) reads nothing of his stance and leaves the step as it was; his windup\'s first pose plans it, not again before the swing, whose first pose plans it again and fixes it, from where a frame of two steps left them (600f13f: planned in the simulation, from where its first step left them)', () => {
  const keep = Math.random;
  Math.random = mulberry32(46604);
  try {
    const { battle, A, B } = stepFight();
    const want = meleeWant(A.weapon, B.radius, false);
    const speed = A.weapon.speed * A.atkSpeed;
    const dt = 1 / 60;
    // (his stance's reads counted while the simulation's part runs)
    let sim = false;
    let reads = 0;
    A._legs = new Proxy(A._legs, {
      get(o, k) {
        if (sim) reads++;
        return o[k];
      },
    });
    const simulate = () => {
      sim = true;
      try {
        trackStrike(battle, A, dt);
      } finally {
        sim = false;
      }
    };
    const frame = (fdt = dt) => {
      const st = { ...A.strike.step };
      simulate();
      assert.deepEqual({ ...A.strike.step }, st, `the step changed by the simulation (${A.action.s} ${A.action.t.toFixed(3)} s)`);
      A.animate(fdt);
    };
    // the windup: B 0.11 m farther than the AI keeps (a step of 0.32 m);
    // planned as it is first posed
    A.setAction('windup', T.windup / speed, { dir: 'right', release: true, id: ++battle.attackSeq, holdFor: 0 });
    frame();
    const windup = { ...A.strike.step };
    assert.equal(windup.id, A.action.id, 'the windup\'s first pose plans it');
    assert.equal(windup.fixed, false, 'fixed in the windup');
    assert.ok(Math.abs(windup.len - 0.32) < 1e-9 && windup.dz === 1, `the windup's step: ${windup.len} along (${windup.dx}, ${windup.dz})`);
    // (B 0.3 m farther than the AI keeps from then: a step planned again
    // would be the longest, 0.45 m)
    place(B, 0, want + 0.3, Math.PI);
    for (let t = dt; t < T.windup / speed; t += dt) {
      battle.time += dt;
      A.action.t = t;
      frame();
    }
    assert.deepEqual({ ...A.strike.step }, windup, 'planned again before the swing');
    // the swing's first frame, of two steps: in its second his aim turns 0.1
    // rad and B comes in to 0.05 m farther than the AI keeps (a step of
    // 0.21 m from there; from where the first left them, 0.45 m along his
    // aim as it was)
    A.setAction('swing', T.swing / speed, { dir: 'right', id: A.action.id, hitDone: false, holdT: 0 });
    battle.time += dt;
    A.action.t = dt;
    const st0 = { ...A.strike.step };
    simulate();
    battle.time += dt;
    A.action.t += dt;
    A.aimYaw += 0.1;
    B.pos.z = want + 0.05;
    simulate();
    assert.deepEqual({ ...A.strike.step }, st0, 'the swing\'s step planned by the simulation');
    A.animate(2 * dt);
    const st = { ...A.strike.step };
    assert.equal(st.fixed, true, 'fixed by the swing\'s first pose');
    assert.ok(Math.abs(st.dx - Math.sin(A.aimYaw)) < 1e-12 && Math.abs(st.dz - Math.cos(A.aimYaw)) < 1e-12, `along his aim as the frame shows it: (${st.dx}, ${st.dz})`);
    assert.ok(Math.abs(st.len - (0.12 + 0.05 / 0.55)) < 1e-9, `the step from where the frame shows them: ${st.len}`);
    // (fixed from then: his aim and B moved on do not move it)
    A.aimYaw += 0.5;
    B.pos.z += 0.5;
    for (let i = 0; i < 4; i++) {
      battle.time += dt;
      A.action.t += dt;
      frame();
    }
    assert.deepEqual({ ...A.strike.step }, st, 'planned again in the swing');
    assert.equal(reads, 0, 'his stance read by the simulation');
  } finally {
    Math.random = keep;
  }
});

test('a block ahead: a raised block, or one an AI has planned, is seen before the blow lands; the blade goes to the shield', () => {
  const keep = Math.random;
  Math.random = mulberry32(46405);
  try {
    const battle = stubBattle();
    const A = man(battle, 0, 'sword_arming');
    const D = man(battle, 1, 'sword_arming', 'shield_heater', null, 5, 5);
    place(A, 0, 0, 0);
    place(D, 0, 1.4, Math.PI);
    battle.time = 10;
    // raised 0.05 s ago: blocking in 0.05 s more (T.blockRaise), not now
    D.setAction('block', 0, { blockDir: 'up' });
    D.action.t = 0.05;
    assert.equal(isBlocked(A, D, 'right'), false);
    assert.equal(blockAhead(A, D, 'right', 0.02, battle.time), false);
    assert.equal(blockAhead(A, D, 'right', 0.06, battle.time), true);
    // dropped before the blow lands (ai.js defend's blockUntil)
    D.ai.blockUntil = battle.time + 0.03;
    assert.equal(blockAhead(A, D, 'right', 0.06, battle.time), false);
    // planned: raised at blockAt
    D.setAction('idle');
    Object.assign(D.ai, { blockAt: battle.time + 0.02, blockUntil: battle.time + 1, blockDir: 'left' });
    assert.equal(blockAhead(A, D, 'right', 0.05, battle.time), false);
    assert.equal(blockAhead(A, D, 'right', 0.13, battle.time), true);
    // the blade at the blocked blow's hit: at the shield, not in him
    D.setAction('block', 0, { blockDir: 'up' });
    D.action.t = 1;
    D.ai.blockUntil = battle.time + 5;
    D.animate(1 / 30);
    updateWorld(D);
    let gauge = null;
    swing(battle, A, 'right', {
      steps: 12,
      hit: () => ({ target: D, horse: false, blocked: true }),
      each: () => {
        if (A.action.s === 'bounce' && !gauge) gauge = blowGauge(bladeOf(A), D);
      },
    });
    assert.ok(gauge, 'no bounce');
    assert.ok(gauge.depth <= 0.02, `${gauge.depth} into him`);
    const shield = new THREE.Vector3().setFromMatrixPosition(D.shieldMesh.matrixWorld);
    const blade = bladeOf(A);
    const line = new THREE.Line3(blade.a, blade.b);
    const near = line.closestPointToPoint(shield, true, new THREE.Vector3());
    assert.ok(near.distanceTo(shield) < 0.3, `${near.distanceTo(shield).toFixed(3)} m from the shield`);
  } finally {
    Math.random = keep;
  }
});

test('the realistic body\'s arm in a blow, on stand-ins for its bones (character.js shoulderAt, Agent.fitStrike): the shoulder goes round with the spine, the wrist within the arm\'s reach, the striking part on the point', () => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // a spine straight up over the pelvis, the shoulders 0.18 m to either
  // side of its top: turned about the upright by `th` (the hips by `hy` of
  // it), each shoulder goes round the spine's line by th
  for (const [th, hy] of [[0.3, 0], [0.8, 0], [-0.5, 0], [0.6, 0.4]]) {
    const held = { pel: V(0, 1, 0), p1: V(0, 1.1, 0), p2: V(0, 1.25, 0), p3: V(0, 1.4, 0), s0: V(-0.18, 1.45, 0.02), s0l: V(0.18, 1.45, 0.02), hy };
    const T = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), th);
    for (const left of [false, true]) {
      const got = SkinnedHuman.prototype.shoulderAt.call({ held }, null, T, new THREE.Vector3(), left);
      const want = (left ? held.s0l : held.s0).clone().applyAxisAngle(V(0, 1, 0), th);
      assert.ok(got.distanceTo(want) < 1e-6, `turned ${th} (hips ${hy}), ${left ? 'left' : 'right'}: ${got.toArray()} for ${want.toArray()}`);
    }
  }
  // bent forward: the shoulder ahead and lower, as far from the pelvis
  const held = { pel: V(0, 1, 0), p1: V(0, 1.1, 0), p2: V(0, 1.25, 0), p3: V(0, 1.4, 0), s0: V(-0.18, 1.45, 0), s0l: V(0.18, 1.45, 0), hy: 0 };
  const bent = SkinnedHuman.prototype.shoulderAt.call({ held }, null, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.3), new THREE.Vector3());
  assert.ok(bent.z > 0.05 && bent.y < 1.45, `bent: ${bent.toArray()}`);
  // the arm (upper arm 0.3 m, forearm 0.28, the grip 0.09 from the wrist)
  // from a shoulder at 1.45 m: cuts and thrusts at a man 0.6 to 1.6 m off,
  // ahead and to either side; the wrist (behind the grip, square to the
  // blade) where the arm's IK reaches it (character.js REACH, its 0.999),
  // the striking part on the point where it reaches
  const stand = { body: { limbs: { arm_r: { a: 0.3, b: 0.28 } }, hand: { r: { grip: V(0, -0.09, 0) } } } };
  const most = (0.3 + 0.28) * 0.999;
  const spec = { len: 0.95, at: 0.65, from: 0.38, to: 0.97, slide: 0 };
  const S = V(-0.18, 1.45, 0);
  let landed = 0;
  let cases = 0;
  for (const kind of ['cut', 'top', 'point']) {
    for (const d of [0.6, 0.9, 1.2, 1.6]) {
      for (const yaw of [-0.6, 0, 0.6]) {
        const at = V(Math.sin(yaw) * d, kind === 'top' ? 1.65 : kind === 'cut' ? 1.4 : 1.3, Math.cos(yaw) * d);
        const c = { kind, c: at, r: kind === 'top' ? 0.16 : kind === 'cut' ? 0.19 : 0.21, side: yaw < 0 ? -1 : 1, descent: 0.3, thrust: kind === 'point', dir: kind === 'top' ? 'overhead' : kind === 'point' ? 'thrust' : 'right', rider: false, parry: false, body: V(at.x, 1.65, at.z) };
        const max = 0.58 * 0.985 + 0.09;
        const reach = { max, want: 0.99 * max, min: 0.5 * max, fwd: V(0, 0, 1) };
        const out = { hand: V(0, 0, 0), blade: V(0, 0, 1), s: 0, slide: 0, way: 0, near: false };
        Agent.prototype.fitStrike.call(stand, S, c, spec, reach, false, out);
        const dir = out.hand.clone().sub(S).normalize();
        const e = dir.addScaledVector(out.blade, -dir.dot(out.blade)).normalize();
        const wrist = out.hand.clone().addScaledVector(e, -0.09);
        assert.ok(wrist.distanceTo(S) <= most + 0.005, `${kind} ${d} ${yaw}: the wrist ${wrist.distanceTo(S).toFixed(3)} m from the shoulder`);
        assert.ok(Math.abs(out.blade.length() - 1) < 1e-6, `${kind} ${d} ${yaw}: the blade's way`);
        cases++;
        if (shortOf(c, out) <= 0.02) landed++;
        else assert.ok(d >= 1.2, `${kind} ${d} ${yaw}: ${shortOf(c, out).toFixed(3)} m short`);
      }
    }
  }
  assert.ok(landed >= cases * 0.6, `${landed} of ${cases} land`);
});

// ---- step 2b: cheaper, the same to the last bit ----------------------------------------

// A cut or an overhead blow as strike.js worked it out at 4d732c5 (stage
// 4.6, step 2), with vectors, word for word: what solveStrike, in plain
// numbers now (landAt), must still give.
const REF = (() => {
  const V = Array.from({ length: 13 }, () => new THREE.Vector3());
  const SCAN = 12;
  const TH = new Float64Array(SCAN + 1);
  const SL = new Float64Array(SCAN + 1);
  const OK = new Uint8Array(SCAN + 1);
  const CUT_WAYS = [0.25, 2.0, 1.25];
  const TOP_WAYS = [-0.25, 0.9, 0.45];
  const TOP_LEAST = 0.15;
  const AROUND = { ux: 0, uz: 0, rx: 0, rz: 0, cd: 1, sd: 0 };
  const BODY_R = 0.2;
  function aroundOf(S, c) {
    let ux = S.x - c.c.x;
    let uz = S.z - c.c.z;
    const d = Math.hypot(ux, uz) || 1;
    ux /= d;
    uz /= d;
    Object.assign(AROUND, { ux, uz, rx: uz * c.side, rz: -ux * c.side, cd: Math.cos(c.descent), sd: Math.sin(c.descent) });
  }
  function cutAt(c, phi, P, b) {
    const { ux, uz, rx, rz, cd } = AROUND;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    P.set(c.c.x + c.r * (cp * ux + sp * rx), c.c.y, c.c.z + c.r * (cp * uz + sp * rz));
    b.set(cd * (-sp * ux + cp * rx), -AROUND.sd, cd * (-sp * uz + cp * rz));
  }
  function topAt(c, alpha, P, b) {
    const fx = -AROUND.ux;
    const fz = -AROUND.uz;
    const ca = Math.cos(alpha);
    const sa = Math.sin(alpha);
    b.set(ca * fx, -sa, ca * fz);
    P.set(c.c.x + c.r * sa * fx, c.c.y + c.r * ca, c.c.z + c.r * sa * fz);
  }
  function along(S, P, b, reach, two) {
    const w = V[3].subVectors(P, S);
    const wb = w.dot(b);
    const w2 = w.lengthSq();
    const disc = wb * wb - w2 + reach.want * reach.want;
    if (disc < 0) return NaN;
    const s = wb - Math.sqrt(disc);
    if (!two) return s;
    const l = V[4].subVectors(P, two.s);
    const lb = l.dot(b);
    const dl = lb * lb - l.lengthSq() + two.max * two.max;
    if (dl < 0) return NaN;
    const inner = wb * wb - w2 + reach.min * reach.min;
    const most = Math.min(inner > 0 ? wb - Math.sqrt(inner) : wb + Math.sqrt(disc), two.to + lb + Math.sqrt(dl));
    const least = Math.max(s, two.from + lb - Math.sqrt(dl));
    return least <= most + 1e-9 ? least : NaN;
  }
  const inside = (H, c, crown) => (H.y > crown ? 0 : Math.max(0, 0.28 - Math.hypot(H.x - c.c.x, H.z - c.c.z)));
  function slideCost(s, s0, sMin, sMax) {
    const c = Math.min(sMax, Math.max(sMin, s));
    return 10 * Math.abs(s - c) + Math.abs(c - s0);
  }
  function intoBody(P, b, len, top) {
    let at = 0;
    let near = Infinity;
    for (let i = 0; i <= 3; i++) {
      const t = (len * i) / 3;
      const x = P.x + b.x * t - top.x;
      const y = P.y + b.y * t - top.y;
      const z = P.z + b.z * t - top.z;
      const d = y > 0 ? Math.sqrt(x * x + y * y + z * z) : Math.hypot(x, z);
      if (i === 0) at = d;
      else if (d < near) near = d;
    }
    return Math.max(0, Math.min(at, BODY_R) - near);
  }
  function seconds(H, b, two) {
    const l = V[7].subVectors(H, two.s);
    const lb = l.dot(b);
    const l2 = l.lengthSq();
    const at = (q) => l2 + 2 * q * lb + q * q;
    const q = Math.min(two.to, Math.max(two.from, -lb));
    return at(q) <= two.max * two.max && Math.max(at(two.from), at(two.to)) >= two.min * two.min;
  }
  function clampReach(S, reach, out) {
    const d = V[4].subVectors(out.hand, S);
    const l = d.length();
    const to = Math.min(reach.want, Math.max(reach.min, l));
    if (Math.abs(to - l) > 1e-6) out.hand.copy(S).addScaledVector(d, to / (l || 1));
  }
  function wayTo(S, c, reach, two, at, s, least, pref) {
    const P = V[0];
    const b = V[1];
    let th = NaN;
    for (let i = 0; i < SCAN; i++) {
      if (TH[i + 1] < least || !OK[i] || !OK[i + 1] || (SL[i] - s) * (SL[i + 1] - s) > 0) continue;
      let a0 = TH[i];
      let a1 = TH[i + 1];
      let s1 = SL[i];
      for (let k = 0; k < 8; k++) {
        const m = (a0 + a1) / 2;
        at(c, m, P, b);
        const sm = along(S, P, b, reach, two);
        if (!Number.isFinite(sm)) break;
        if ((s1 - s) * (sm - s) <= 0) a1 = m;
        else {
          a0 = m;
          s1 = sm;
        }
      }
      const m = (a0 + a1) / 2;
      if (m >= least && (!Number.isFinite(th) || Math.abs(m - pref) < Math.abs(th - pref))) th = m;
    }
    return th;
  }
  function cutStrike(S, c, spec, reach, out, two) {
    out.slide = 0;
    const top = c.kind === 'top';
    const at = top ? topAt : cutAt;
    const [lo, hi, pref] = top ? TOP_WAYS : CUT_WAYS;
    const s0 = spec.len * spec.at;
    const sMin = spec.len * spec.from;
    const sMax = spec.len * spec.to;
    const crown = top ? c.c.y + c.r : c.c.y + 0.45;
    const P = V[0];
    const b = V[1];
    const H = V[5];
    aroundOf(S, c);
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i <= SCAN; i++) {
      const th = lo + ((hi - lo) * i) / SCAN;
      at(c, th, P, b);
      const sl = along(S, P, b, reach, two);
      TH[i] = th;
      SL[i] = sl;
      OK[i] = 0;
      if (!Number.isFinite(sl)) continue;
      H.copy(P).addScaledVector(b, -sl);
      const bad = c.parry ? 0 : inside(H, c, crown) + (top && c.body ? Math.max(0, intoBody(P, b, spec.len - sl, c.body) - 0.03) : 0);
      OK[i] = bad > 0 ? 0 : 1;
      const cost = slideCost(sl, s0, sMin, sMax) + 10 * bad;
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    }
    let land = s0;
    let th = wayTo(S, c, reach, two, at, s0, top ? TOP_LEAST : lo, pref);
    if (top && !Number.isFinite(th)) {
      land = sMax - 0.02;
      th = wayTo(S, c, reach, two, at, land, TOP_LEAST, pref);
      if (!Number.isFinite(th)) {
        land = s0;
        th = wayTo(S, c, reach, two, at, s0, lo, pref);
      }
    }
    if (Number.isFinite(th)) {
      at(c, th, P, b);
      out.blade.copy(b);
      out.hand.copy(P).addScaledVector(b, -land);
      out.s = land;
      out.way = th;
      out.near = false;
      return true;
    }
    out.near = best >= 0 && SL[best] < s0;
    if (best >= 0) {
      out.way = TH[best];
      at(c, TH[best], P, b);
      const sl = Math.min(sMax, Math.max(sMin, SL[best]));
      out.blade.copy(b);
      out.hand.copy(P).addScaledVector(b, -sl);
      out.s = sl;
      clampReach(S, reach, out);
      return true;
    }
    if (two) return false;
    let bestD = Infinity;
    let near = lo;
    for (let i = 0; i <= SCAN; i++) {
      at(c, TH[i], P, b);
      const w = V[2].subVectors(P, S);
      const d = w.lengthSq() - w.dot(b) ** 2;
      if (d < bestD) {
        bestD = d;
        near = TH[i];
      }
    }
    at(c, near, P, b);
    out.blade.copy(b);
    out.hand.copy(P).addScaledVector(b, -sMax);
    out.s = sMax;
    out.way = near;
    clampReach(S, reach, out);
    return true;
  }
  return (S, c, spec, reach, out, two) => {
    if (two && cutStrike(S, c, spec, reach, out, two) && seconds(out.hand, out.blade, two)) return out;
    cutStrike(S, c, spec, reach, out, null);
    return out;
  };
})();

test('a cut or an overhead blow worked out in plain numbers (strike.js landAt) lands as the vectors\' steps did, bit for bit: 20 000 seeded blows, one and both hands, out of reach, at a block', () => {
  const rand = mulberry32(46501);
  const U = (lo, hi) => lo + (hi - lo) * rand();
  const sol = () => ({ hand: new THREE.Vector3(), blade: new THREE.Vector3(), s: 0, slide: 0, way: 0, near: false });
  const same = (x, y) => ['x', 'y', 'z'].every((k) => Object.is(x.hand[k], y.hand[k]) && Object.is(x.blade[k], y.blade[k])) && Object.is(x.s, y.s) && Object.is(x.slide, y.slide) && Object.is(x.way, y.way) && x.near === y.near;
  const seen = { cut: 0, top: 0, two: 0, crossing: 0, near: 0, far: 0 };
  for (let n = 0; n < 20000; n++) {
    const kind = rand() < 0.5 ? 'cut' : 'top';
    const S = new THREE.Vector3(U(-0.3, 0.3), U(1.1, 1.6), U(-0.3, 0.3));
    const d = U(0.2, 3);
    const yaw = U(-Math.PI, Math.PI);
    const at = new THREE.Vector3(S.x + Math.sin(yaw) * d, U(0.6, 1.9), S.z + Math.cos(yaw) * d);
    const c = { kind, c: at, r: kind === 'top' ? 0.16 : U(0.03, 0.22), side: rand() < 0.5 ? -1 : 1, descent: 0.3, thrust: false, dir: kind === 'top' ? 'overhead' : 'right', rider: false, parry: rand() < 0.15, body: rand() < 0.7 ? new THREE.Vector3(at.x + U(-0.2, 0.2), U(1.5, 1.8), at.z + U(-0.2, 0.2)) : null };
    const len = U(0.4, 2.6);
    const spec = { len, at: U(0.6, 0.9), from: U(0.35, 0.6), to: 0.97, slide: 0 };
    const L = U(0.45, 0.75);
    const reach = rand() < 0.5 ? { min: L * 0.5, max: L, want: L * 0.99, fwd: null } : { min: rand() < 0.5 ? L * 0.75 : L, max: L, want: L, fwd: null };
    const two = rand() < 0.4 ? { s: new THREE.Vector3(S.x + U(0.2, 0.4), S.y, S.z + U(-0.1, 0.1)), min: rand() < 0.5 ? 0 : L * 0.6, max: U(0.5, 0.9), from: U(-0.2, -0.1), to: U(-0.1, 0.9) } : null;
    const got = sol();
    solveStrike(S, c, spec, reach, false, got, false, two);
    const want = REF(S, c, spec, reach, sol(), two);
    assert.ok(same(got, want), `blow ${n} (${kind}${two ? ', both hands' : ''}): ${JSON.stringify(got)} for ${JSON.stringify(want)}`);
    seen[kind]++;
    if (two) seen.two++;
    if (got.near) seen.near++;
    else if (got.s === spec.len * spec.at) seen.crossing++;
    else seen.far++;
  }
  // (every way the scan ends tried: a crossing, too near, the nearest way)
  for (const k in seen) assert.ok(seen[k] > 200, `${k}: ${seen[k]}`);
});

// agent.js again, its rig's parts turned as 4d732c5 turned them: through
// three.js's own rotation.set, its setters and quaternion.copy, whose
// callbacks work out the quaternion of the rotation and the rotation of the
// quaternion (the reference for turnTo, turnSet, turnX and quatTo), and
// those that were plain assignments then (the horse's, the rider's root,
// the shield's mount) written as they were. A copy of the module in a
// folder of its own, its imports the real modules.
const PLAIN_SITES = [
  ['turnSet(root, hr.pitch, h.yaw, hr.roll);', 'root.rotation.set(hr.pitch, h.yaw, hr.roll);'],
  ['turnX(hr.legs[0], Math.sin(ph) * amp);', 'hr.legs[0].rotation.x = Math.sin(ph) * amp;'],
  ['turnX(hr.legs[1], Math.sin(ph + 0.5) * amp);', 'hr.legs[1].rotation.x = Math.sin(ph + 0.5) * amp;'],
  ['turnX(hr.legs[2], Math.sin(ph + Math.PI) * amp);', 'hr.legs[2].rotation.x = Math.sin(ph + Math.PI) * amp;'],
  ['turnX(hr.legs[3], Math.sin(ph + Math.PI + 0.5) * amp);', 'hr.legs[3].rotation.x = Math.sin(ph + Math.PI + 0.5) * amp;'],
  ['turnX(hr.body, Math.sin(ph * 2) * 0.025 * Math.min(1, sp / 6));', 'hr.body.rotation.x = Math.sin(ph * 2) * 0.025 * Math.min(1, sp / 6);'],
  ['turnSet(hr.root, hr.root.rotation._x, h.yaw, hr.root.rotation._z);', 'hr.root.rotation.y = h.yaw;'],
  ['turnSet(root, 0, h.yaw, 0);', 'root.rotation.set(0, h.yaw, 0);'],
  ['const e = m.rotation;\n      turnSet(m, e._x + (sp.rotX - e._x) * k, e._y + (sp.rotY - e._y) * k, e._z);', 'm.rotation.y += (sp.rotY - m.rotation.y) * k;\n      m.rotation.x += (sp.rotX - m.rotation.x) * k;'],
];
async function plainTurns() {
  const file = fileURLToPath(new URL('../src/battle/agent.js', import.meta.url));
  let src = readFileSync(file, 'utf8');
  const base = pathToFileURL(file);
  src = src.replace(/from '([^']+)'/g, (m, p) => `from '${p.startsWith('.') ? new URL(p, base).href : import.meta.resolve(p)}'`);
  const swap = (name, body) => {
    const re = new RegExp(`\\nfunction ${name}\\(([^)]*)\\) \\{\\n[\\s\\S]*?\\n\\}\\n`);
    assert.ok(re.test(src), `agent.js ${name}`);
    src = src.replace(re, `\nfunction ${name}($1) {\n${body}\n}\n`);
  };
  swap('turnTo', '  const e = o.rotation;\n  if (e.x !== x || e.y !== y || e.z !== z) e.set(x, y, z);');
  swap('turnSet', '  o.rotation.set(x, y, z);');
  swap('quatTo', '  if (!o.quaternion.equals(q)) o.quaternion.copy(q);');
  // (a site changed: what it does checked anew against three.js's, and
  // written here as three.js's setters would do it)
  for (const [now, then] of PLAIN_SITES) {
    assert.equal(src.split(now).length, 2, `agent.js: ${now}`);
    src = src.replace(now, then);
  }
  const out = join(mkdtempSync(join(tmpdir(), 'plain-turns-')), 'agent.js');
  writeFileSync(out, src);
  return (await import(pathToFileURL(out).href)).Agent;
}

test('the rig\'s parts turned without three.js\'s callbacks (Agent turnTo, turnSet, turnX, quatTo) as three.js\'s rotation.set and quaternion.copy turn them, bit for bit: twins, one set of each, on foot, a rider on the procedural horse, a shield, a pole and a greatsword, walking, striking, blocking', async () => {
  const keep = Math.random;
  const Plain = await plainTurns();
  try {
    // (two battles alike, each with its own stream of random numbers from
    // the same seed: one of the game's soldiers, one of the plain ones)
    const twin = (A) => {
      const stream = mulberry32(46502);
      let drawn = 0;
      const rand = () => {
        drawn++;
        return stream();
      };
      Math.random = rand;
      const battle = stubBattle();
      // (his build by his place in the list, not by his id: each module
      // numbers its own soldiers)
      const mk = (team, weapon, shield, horse, x, z) => {
        const a = new A(battle, { team, x, z, stature: stature(46600 + battle.agents.length), loadout: { weapons: [weapon], shield, armor: 'padded', helmet: null, horse } });
        battle.scene.add(a.rig.root);
        battle.agents.push(a);
        return a;
      };
      const men = [mk(0, 'sword_arming', 'shield_heater', null, 0, 0), mk(0, 'spear', null, null, 3, 0), mk(0, 'greatsword', null, null, 6, 0), mk(0, 'sabre', 'shield_steppe', 'courser', 9, 0), mk(0, 'axe_war', 'shield_round', 'courser', 12, 0)];
      const foe = mk(1, 'axe_war', null, null, 0, 1.4);
      men.forEach((a, i) => place(a, i * 3, 0, 0));
      place(foe, 0, 1.4, Math.PI);
      return { battle, men, rand, drawn };
    };
    // (made until making them draws as many numbers as the last time: what
    // the modules keep of the soldiers made first, their things' shapes,
    // is drawn from the same stream as their looks)
    for (let k = 0, was = -1; k < 12; k++) {
      const n = twin(Agent).drawn + twin(Plain).drawn;
      if (n === was) break;
      was = n;
    }
    const game = twin(Agent);
    const plain = twin(Plain);
    assert.equal(game.drawn, plain.drawn);
    assert.notEqual(game.men[0].constructor, plain.men[0].constructor);
    const parts = (a) => {
      const r = a.rig;
      const out = [r.root, r.hips, r.legL, r.legR, r.torso, r.neck, r.armR, r.armL, r.handR, r.wristR, r.shieldMount, a.weaponMesh];
      if (a.horse && a.horse.rig.legs) out.push(a.horse.rig.root, a.horse.rig.body, ...a.horse.rig.legs);
      return out.filter(Boolean);
    };
    const step = ({ battle, men, rand }, f) => {
      Math.random = rand;
      const dt = 1 / 30;
      battle.time += dt;
      for (const [i, a] of men.entries()) {
        // (walking, a swing, a block; the riders at a canter, slowing)
        if (f % 60 === 0) a.setAction('swing', T.swing, { dir: ['right', 'thrust', 'overhead', 'left', 'right'][i], id: ++battle.attackSeq, hitDone: false, holdT: 0 });
        if (f % 60 === 30) a.setAction('block', 0, { blockDir: 'up' });
        a.vel.set(0, 0, f % 120 < 60 ? 1.5 : 0);
        if (a.horse) a.horse.speed = f % 120 < 90 ? 4 : 0.5;
        a.aimYaw = a.yaw + 0.4 * Math.sin(f / 10);
        a.action.t += dt;
        trackStrike(battle, a, dt);
        a.animate(dt);
      }
    };
    const bits = (o) => [o.rotation._x, o.rotation._y, o.rotation._z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w];
    let checked = 0;
    let moved = 0;
    const last = new Map();
    for (let f = 0; f < 240; f++) {
      step(game, f);
      step(plain, f);
      for (const [i, a] of game.men.entries()) {
        const mine = parts(a);
        const theirs = parts(plain.men[i]);
        assert.equal(mine.length, theirs.length);
        for (let k = 0; k < mine.length; k++) {
          const x = bits(mine[k]);
          const y = bits(theirs[k]);
          assert.ok(x.every((v, j) => Object.is(v, y[j])), `${a.weapon.id} frame ${f}, part ${k} (${mine[k].name || mine[k].type}): ${x} for ${y}`);
          const key = `${i}:${k}`;
          if (last.has(key) && last.get(key).some((v, j) => !Object.is(v, x[j]))) moved++;
          last.set(key, x);
          checked++;
        }
      }
    }
    // (and the parts did turn: the horses' legs, the shield mount, the arms)
    assert.ok(checked > 15000 && moved > 5000, `${checked} checked, ${moved} turned`);
  } finally {
    Math.random = keep;
  }
});

test('the low graphics\' second hand kept while nothing moves (Agent.secondRig): what it kept is what it works out anew, bit for bit, at rest, on the move and in blows', () => {
  const keep = Math.random;
  Math.random = mulberry32(46503);
  try {
    const battle = stubBattle();
    const men = [man(battle, 0, 'greatsword', null, null, 0, 0), man(battle, 0, 'spear', null, null, 3, 0), man(battle, 0, 'greataxe', null, null, 6, 0)];
    const foe = man(battle, 1, 'axe_war', null, null, 0, 1.4);
    men.forEach((a, i) => place(a, i * 3, 0, 0));
    place(foe, 0, 1.4, Math.PI);
    let kept = 0;
    let anew = 0;
    // (whether a frame asked for it: not with the arm free of the handle)
    let asked = false;
    let key = null;
    for (const a of men) {
      // (kept: every time a frame asked for it, Agent.lowPull too)
      a.secondRig = function () {
        const sr = this._secondRig;
        const was = sr && [sr.x, sr.y, sr.z, sr.qw, sr.hy, sr.sy, sr.wx].join();
        const got = Agent.prototype.secondRig.call(this);
        key = (!asked || key) && was === [got.x, got.y, got.z, got.qw, got.hy, got.sy, got.wx].join();
        asked = true;
        return got;
      };
    }
    for (let f = 0; f < 300; f++) {
      const dt = 1 / 30;
      battle.time += dt;
      for (const [i, a] of men.entries()) {
        // (a windup, its swing, its recovery, at rest; standing, then walking)
        const at = f % 75;
        const dir = ['right', 'thrust', 'overhead'][i];
        if (at === 20) a.setAction('windup', T.windup, { dir, release: true, id: ++battle.attackSeq, holdFor: 0 });
        else if (at === 32) a.setAction('swing', T.swing, { dir, id: battle.attackSeq, hitDone: false, holdT: 0 });
        else if (at === 48) a.setAction('recover', T.recover, { dir });
        else if (at === 62) a.setAction('idle');
        a.vel.set(0, 0, f % 150 < 75 ? 0 : 1.2);
        a.action.t += dt;
        trackStrike(battle, a, dt);
        asked = false;
        a.animate(dt);
        if (!asked) continue;
        if (key) kept++;
        else anew++;
        const sr = a._secondRig;
        const q = sr.q.clone();
        const scale = sr.scale;
        a._secondRig = null;
        const fresh = Agent.prototype.secondRig.call(a);
        assert.ok(Object.is(fresh.q.x, q.x) && Object.is(fresh.q.y, q.y) && Object.is(fresh.q.z, q.z) && Object.is(fresh.q.w, q.w) && Object.is(fresh.scale, scale), `${a.weapon.id} frame ${f}: ${fresh.q.toArray()} ${fresh.scale} for ${q.toArray()} ${scale}`);
      }
    }
    // (both: kept at rest, worked out anew as the arm moves)
    assert.ok(kept > 100 && anew > 100, `kept ${kept}, anew ${anew}`);
  } finally {
    Math.random = keep;
  }
});

test('the low graphics\' second hand worked out anew (Agent.secondRig) as soon as anything it is worked out of changes, each alone: the weapon, each part of the right arm\'s quaternion, the hand\'s place along the arm, the arm\'s length, the wrist\'s angle', () => {
  const keep = Math.random;
  Math.random = mulberry32(46504);
  try {
    const battle = stubBattle();
    const a = man(battle, 0, 'greatsword', null, null, 0, 0);
    const foe = man(battle, 1, 'axe_war', null, null, 0, 1.4);
    place(a, 0, 0, 0);
    place(foe, 0, 1.4, Math.PI);
    // (in a guard, both hands on the handle)
    a.setAction('windup', T.windup, { dir: 'right', release: true, id: ++battle.attackSeq, holdFor: 0 });
    for (let f = 0; f < 8; f++) {
      battle.time += 1 / 30;
      a.action.t += 1 / 30;
      trackStrike(battle, a, 1 / 30);
      a.animate(1 / 30);
    }
    const r = a.rig;
    const terms = () => {
      const sr = a.secondRig();
      return [sr.q.x, sr.q.y, sr.q.z, sr.q.w, sr.scale];
    };
    const same = (x, y) => x.every((v, i) => Object.is(v, y[i]));
    const q = r.armR.quaternion;
    const changes = [
      ['the weapon', () => (a.weapons = ['greataxe'])],
      ['the arm\'s quaternion, x', () => (q.x += 0.03)],
      ['the arm\'s quaternion, y', () => (q.y += 0.03)],
      ['the arm\'s quaternion, z', () => (q.z += 0.03)],
      ['the arm\'s quaternion, w', () => (q.w -= 0.03)],
      ['the hand along the arm', () => (r.handR.position.y -= 0.02)],
      ['the arm\'s length', () => (r.armR.scale.y *= 0.95)],
      ['the wrist\'s angle', () => (r.wristR.rotation.x += 0.08)],
    ];
    for (const [what, change] of changes) {
      const before = terms();
      // (kept while nothing changes)
      assert.ok(same(terms(), before), `${what}: not kept`);
      change();
      const kept = terms();
      a._secondRig = null;
      const fresh = terms();
      assert.ok(same(kept, fresh), `${what}: ${kept} for ${fresh}`);
      assert.ok(!same(kept, before), `${what}: the same as before`);
    }
  } finally {
    Math.random = keep;
  }
});

test('a bone\'s world rotation worked out in plain numbers (character.js worldQuat) as three.js\'s Matrix4.decompose works it out, bit for bit: turned, scaled, mirrored, flat, every branch of the rotation\'s matrix', () => {
  const rand = mulberry32(46505);
  const m = new THREE.Matrix4();
  const t = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const want = new THREE.Quaternion();
  const got = new THREE.Quaternion();
  const o = { matrixWorld: m };
  let mirrored = 0;
  for (let i = 0; i < 50000; i++) {
    q.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    // (half turns about each axis: the branches of a trace not above 0)
    if (i % 5 === 0) q.set(i % 3 === 0 ? 1 : 0.01, i % 3 === 1 ? 1 : 0, i % 3 === 2 ? 1 : 0, rand() * 0.02).normalize();
    const k = i % 4 === 0 ? 1 : 0.3 + rand() * 2;
    sc.set(i % 7 === 0 ? -k : k, k * (0.8 + rand() * 0.4), i % 11 === 0 ? -k : k);
    if (i % 101 === 0) sc.set(1, 0, 1);
    m.compose(p.set(rand(), rand(), rand()), q, sc);
    // (a parent's turn and stretch on top, as in a skeleton)
    if (i % 3 === 0) m.premultiply(t.makeRotationY(rand() * 6)).premultiply(t.makeScale(1, 1 + rand() * 0.2, 1));
    if (m.determinant() < 0) mirrored++;
    m.decompose(p, want, sc);
    worldQuat(o, got);
    assert.ok(['x', 'y', 'z', 'w'].every((c) => Object.is(got[c], want[c])), `matrix ${i}: ${got.toArray()} for ${want.toArray()}`);
  }
  assert.ok(mirrored > 5000, `${mirrored}`);
});
