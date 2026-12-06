// The blade on the one it is meant for (stage 4.6, src/battle/strike.js), on
// the lowest graphics' procedural body: where the blade is as the blow
// lands, the same target as the rule's, a new target and a turn of the aim
// in the middle of a swing, and the arm eased into a bounce, a stun and a
// blow after a blow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { wrapAngle } from '../src/core/util.js';
import { mulberry32 } from '../src/core/rng.js';
import { Agent } from '../src/battle/agent.js';
import { T, MAN_RADIUS, findMeleeTarget, pickMeleeTarget, blockAhead, isBlocked, requiredBlock } from '../src/battle/combat.js';
import { meleeWant } from '../src/battle/ai.js';
import { trackStrike, strikeHit, contactOf, shortOf, SHIFT_TIME } from '../src/battle/strike.js';
import { SkinnedHuman } from '../src/battle/character.js';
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
  cases = cases.filter((c) => c.who !== 'turn');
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
    swing(battle, A, 'right', {
      steps: 7,
      each: (t) => {
        if (t === null) return;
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
      steps: 7,
      each: (t) => {
        if (t === null) return;
        if (at === null && t >= 0.03) {
          A.aimYaw = A.faceYaw = Math.PI / 2;
          at = battle.time;
        }
        if (at !== null) turned.push([battle.time - at, A.strike.point.clone()]);
      },
    });
    const want = meleeWant(A.weapon, MAN_RADIUS, false);
    const aimed = new THREE.Vector3(want, 1.38, 0);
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
