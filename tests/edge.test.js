// Past the map's walkable limit (stage 4.6, step 8, part 3: the author's
// decision of 2026-12-28, option (a), docs/soldiers-plan.md "Крок 8,
// частина 2"): a man or a horse put past it (by a rock's or a tree's push,
// Battle.collideObstacles; the player getting off his horse, Battle.
// toggleMount; his horse dying under him there) takes only the steps that
// bring him back in (terrain.js walkable's `back`): on neither axis farther
// past it than he is, on one nearer, the slope as for any step. A trunk's
// push after his step (Battle.collideObstacles, as ever) may still take him
// out, no farther than the trunk reaches; an AI man on foot there turns
// round a trunk with no part of the turn out (ai.js avoidObstacles), so the
// push slides him round it. Within the limit nothing changes.
// Each test seeds Math.random and builds its own stub battle on flat ground
// (or `h`) whose walkable is terrain.js's own (BattleTerrain.prototype.
// walkable), one built and thrown away first (the three.js objects later
// ones share each draw a number the first time), so it passes alone and in
// the suite. On 120096a (before this step) they fail for what happens: he
// is held past the limit for good.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mulberry32 } from '../src/core/rng.js';
import { Agent } from '../src/battle/agent.js';
import { Battle } from '../src/battle/battle.js';
import { BattleTerrain } from '../src/battle/terrain.js';
import { horseWay } from '../src/battle/falls.js';
import { aiControl } from '../src/battle/ai.js';
import { stature } from '../src/battle/stature.js';

const LIM = 126;
const DT = 1 / 60;
const RIDER = { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null, horse: 'courser' };
const FOOT = { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null };
// (how far past the limit on each axis, m: 0 within it)
const outX = (p) => Math.max(0, Math.abs(p.x) - LIM);
const outZ = (p) => Math.max(0, Math.abs(p.z) - LIM);
const past = (p) => outX(p) > 0 || outZ(p) > 0;

// Flat ground (or `h`), size 2 LIM + 4 as terrain.js's (its limit size/2 -
// 2), trees and rocks `obstacles`; the game's horses, grid, separation,
// obstacles and toggleMount (Battle.prototype)
function stubBattle(obstacles = [], h = () => 0) {
  const terrain = { heightAt: h, size: 2 * LIM + 4, fort: null, type: 'plains', obstacles, walkable: BattleTerrain.prototype.walkable };
  const b = {
    terrain,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    gfx: { standard: false },
    settings: {},
    attackSeq: 1,
    time: 0,
    paused: false,
    corpses: [],
    agents: [],
    looseHorses: [],
    deadHorses: [],
    risen: [],
    props: {
      add(geo) {
        const o = new THREE.Object3D();
        o.userData.prop = { geo };
        return o;
      },
      remove(o) {
        if (o.parent) o.parent.remove(o);
      },
      toWorld() {},
    },
    hud: { message() {} },
    fx: { spawn() {} },
    sound() {},
    onDeath(a) {
      this.corpses.push(a);
    },
    areEnemies: (a, c) => !!a && !!c && a.team !== c.team,
    groupOf: () => ({ order: 'hold' }),
  };
  for (const m of ['releaseHorse', 'addCorpseHorse', 'updateHorses', 'buildObstacleGrid', 'obstaclesNear', 'collideObstacles', 'rebuildGrid', 'nearby', 'separate', 'bump', 'toggleMount']) b[m] = Battle.prototype[m];
  b.buildObstacleGrid();
  return b;
}
function man(b, x, z, yaw = 0, loadout = FOOT, team = 0) {
  const a = new Agent(b, { team, x, z, yaw, loadout, stature: stature(1) });
  if (a.horse) a.horse.yaw = a.yaw = yaw;
  a.pos.y = b.terrain.heightAt(x, z);
  b.agents.push(a);
  return a;
}
let warm = false;
function seeded(seed, fn) {
  if (!warm) {
    warm = true;
    const keep = Math.random;
    Math.random = mulberry32(46800);
    const w = stubBattle();
    man(w, 0, 0, 0, RIDER);
    man(w, 2, 0);
    Math.random = keep;
  }
  const keep = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = keep;
  }
}
// One step as Battle.step has them (`each` before the actions: his move)
function step(b, each) {
  b.time += DT;
  b.rebuildGrid();
  if (each) each();
  for (const a of b.agents) if (a.alive) a.updateAction(DT);
  for (const a of b.agents) a.integrate(DT);
  b.rebuildGrid();
  b.separate();
  b.updateHorses(DT);
}
// He walks (on foot) or rides (steering as ai.js moveTo) the way (wx, wz)
// for `s` s: as runs
function goes(b, a, wx, wz, s, name, over = past) {
  return runs(b, a, s, name, over, () => {
    if (a.horse) {
      const d = Math.atan2(wx, wz) - a.horse.yaw;
      const diff = Math.atan2(Math.sin(d), Math.cos(d));
      a.ride.turn = Math.max(-1, Math.min(1, diff * 2.5));
      a.ride.throttle = Math.abs(diff) > 1.4 ? 0.35 : 0.9;
    } else {
      a.move.x = wx;
      a.move.z = wz;
      a.faceYaw = Math.atan2(wx, wz);
    }
  });
}
// `s` s of steps, `each` his move (step's): when he is back within the
// limit (-1: not; 0: never past it; `over` another line's side), and how far
// he went; asserted at every step that starts with him past it that it ends
// with him on neither axis farther past, but pushed out of a trunk (Battle.
// collideObstacles) and no farther than it reaches
function runs(b, a, s, name, over, each) {
  let back = over(a.pos) ? -1 : 0;
  let moved = 0;
  for (let i = 0; i < s * 60; i++) {
    const was = { x: a.pos.x, z: a.pos.z };
    step(b, each);
    moved += Math.hypot(a.pos.x - was.x, a.pos.z - was.z);
    if (past(was) && !(outX(a.pos) <= outX(was) && outZ(a.pos) <= outZ(was))) {
      const o = b.terrain.obstacles.find((q) => Math.abs(Math.hypot(a.pos.x - q.x, a.pos.z - q.z) - q.r - a.radius) < 1e-9);
      assert.ok(o && Math.max(Math.abs(a.pos.x), Math.abs(a.pos.z)) <= Math.max(Math.abs(o.x), Math.abs(o.z)) + o.r + a.radius + 1e-9, `${name}: farther past the limit at ${(i * DT).toFixed(2)} s, by no trunk (${outX(was).toFixed(4)}, ${outZ(was).toFixed(4)} -> ${outX(a.pos).toFixed(4)}, ${outZ(a.pos).toFixed(4)})`);
    }
    if (back < 0 && !over(a.pos)) back = (i + 1) * DT;
  }
  return { back, moved };
}

test('terrain.walkable with `back` (a step from where a man or a horse is): from past the limit a step that brings him back in (on neither axis farther past it, on one nearer: within it or not yet) is his, its slope as for any step; along the edge, out, or farther out on the other axis at a corner it is not; from within the limit `back` changes nothing, a man there is as he was (2000 steps every way, by the edge and the corner)', () => {
  const t = stubBattle().terrain;
  const L = LIM;
  // (past the +x edge by 0.3 m)
  assert.ok(t.walkable(L + 0.3, 5, L + 0.25, 5, true), 'in, still past');
  assert.ok(t.walkable(L + 0.3, 5, L - 0.1, 5, true), 'in, within');
  assert.ok(t.walkable(L + 0.3, 5, L + 0.29, 5.05, true), 'in and along');
  assert.ok(!t.walkable(L + 0.3, 5, L + 0.3, 5.05, true), 'along the edge');
  assert.ok(!t.walkable(L + 0.3, 5, L + 0.31, 5, true), 'out');
  assert.ok(!t.walkable(L + 0.3, 5, L + 0.25, 5), 'without back: as ever');
  assert.ok(!t.walkable(-L - 0.3, 5, -L - 0.3, 4.9, true), 'along the -x edge');
  assert.ok(t.walkable(-L - 0.3, 5, -L - 0.2, 4.9, true), 'in from the -x edge');
  // (at the corner, past both edges)
  assert.ok(t.walkable(L + 0.3, L + 0.2, L + 0.28, L + 0.19, true), 'in on both');
  assert.ok(t.walkable(L + 0.3, L + 0.2, L + 0.28, L + 0.2, true), 'in on one');
  assert.ok(!t.walkable(L + 0.3, L + 0.2, L + 0.28, L + 0.21, true), 'in on one, farther out on the other');
  // (past one edge, within the other: not out on that one either)
  assert.ok(!t.walkable(L + 0.3, L - 0.01, L + 0.2, L + 0.01, true), 'in on x, out on z');
  // (from within the limit to past it: never)
  assert.ok(!t.walkable(L - 0.01, 5, L + 0.01, 5, true), 'from within out');
  // (a slope too steep for anyone: not even back in)
  const steep = stubBattle([], (x) => (x > L ? 5 * (x - L) : 0)).terrain;
  assert.ok(!steep.walkable(L + 0.3, 5, L + 0.2, 5, true), 'back in down a cliff');
  seeded(46801, () => {
    let both = 0;
    for (let i = 0; i < 2000; i++) {
      const x0 = (L - 0.6 + Math.random() * 0.6) * (Math.random() < 0.5 ? 1 : -1);
      const z0 = i % 2 ? L - 0.6 + Math.random() * 0.6 : Math.random() * 40 - 20;
      const a = Math.random() * 2 * Math.PI;
      const d = Math.random() * 0.8;
      const x1 = x0 + Math.sin(a) * d;
      const z1 = z0 + Math.cos(a) * d;
      assert.equal(t.walkable(x0, z0, x1, z1, true), t.walkable(x0, z0, x1, z1), `from within (${x0}, ${z0}) to (${x1}, ${z1})`);
      if (Math.abs(x1) > L || Math.abs(z1) > L) both++;
    }
    assert.ok(both > 300, 'steps to past the limit tried');
  });
});

test('a man on foot past the limit with any part of his move toward the ground he may walk on is back within it as soon as that part of his speed takes him (4 m/s at least, 0.25 s to get up to it), never farther out on either axis on the way; moving along the edge or out of it he does not move; at a corner in on one axis alone, or in on it and out on the other, he comes in on that one, and by a corner in on the edge he is past and out along the other he is back as on the edge alone; down a bank too steep for anyone (2 m a m) he stays, 1 m a m he walks in (120096a: he never moves again)', () => {
  seeded(46802, () => {
    for (const e of [0.03, 0.3, 1]) {
      // (his move `ang` from the edge's line, in: back within the limit
      // within 0.25 s + e over a quarter of its inward part)
      for (const ang of [5, 30, 90]) {
        const r = (ang * Math.PI) / 180;
        const b = stubBattle();
        const m = man(b, LIM + e, 0);
        const { back } = goes(b, m, -Math.sin(r), Math.cos(r), 3, `${e} m past, ${ang}° in`);
        assert.ok(back > 0 && back <= 0.25 + e / (4 * Math.sin(r)), `${e} m past, ${ang}° in: back within the limit at ${back.toFixed(2)} s`);
      }
      for (const ang of [0, -5, -30, -90]) {
        const r = (ang * Math.PI) / 180;
        const b = stubBattle();
        const m = man(b, LIM + e, 0);
        assert.equal(goes(b, m, -Math.sin(r), Math.cos(r), 2, `${e} m past, ${ang}°`).moved, 0, `${e} m past, ${ang}°: a step along or out`);
      }
    }
    // (a corner, 0.3 m past both: in on both he is back; in on one he comes
    // in on it alone)
    {
      const b = stubBattle();
      const m = man(b, LIM + 0.3, LIM + 0.3);
      assert.ok(goes(b, m, -Math.SQRT1_2, -Math.SQRT1_2, 1, 'corner, both').back > 0, 'a corner, moving in on both');
    }
    {
      const b = stubBattle();
      const m = man(b, LIM + 0.3, LIM + 0.3);
      goes(b, m, -1, 0, 2, 'corner, one');
      assert.ok(outX(m.pos) === 0 && Math.abs(outZ(m.pos) - 0.3) < 1e-9, `a corner, moving in on one: (${outX(m.pos)}, ${outZ(m.pos)})`);
    }
    // (in on one and out on the other at 45°: his whole step refused,
    // Agent.integrate's try on the one axis alone takes him in on it, the
    // other as it was)
    for (const [name, wx, wz] of [
      ['corner, in on x, out on z', -Math.SQRT1_2, Math.SQRT1_2],
      ['corner, in on z, out on x', Math.SQRT1_2, -Math.SQRT1_2],
    ]) {
      const b = stubBattle();
      const m = man(b, LIM + 0.3, LIM + 0.3);
      goes(b, m, wx, wz, 2, name);
      const [came, stays] = wx < 0 ? [outX(m.pos), outZ(m.pos)] : [outZ(m.pos), outX(m.pos)];
      assert.ok(came === 0 && Math.abs(stays - 0.3) < 1e-9, `${name}: (${outX(m.pos)}, ${outZ(m.pos)})`);
    }
    // (by a corner, past one edge and 1 cm within the other, in on the one
    // and out along the other at 60°: the try on the one axis alone takes
    // him back within the limit, as soon as on the edge alone)
    for (const [name, x, z, wx, wz] of [
      ['by a corner, in on x', LIM + 0.3, LIM - 0.01, -0.5, Math.sqrt(0.75)],
      ['by a corner, in on z', LIM - 0.01, LIM + 0.3, Math.sqrt(0.75), -0.5],
    ]) {
      const b = stubBattle();
      const m = man(b, x, z);
      const { back } = goes(b, m, wx, wz, 1, name);
      assert.ok(back > 0 && back <= 0.25 + 0.3 / (4 * 0.5), `${name}: back within the limit at ${back.toFixed(2)} s`);
    }
    // (a bank past the limit: 2 m a m he does not step down, as no one does
    // anywhere; 1 m a m he walks down it)
    for (const [slope, held] of [[2, true], [1, false]]) {
      const b = stubBattle([], (x) => Math.max(0, Math.abs(x) - LIM - 0.1) * slope);
      const m = man(b, LIM + 0.5, 0);
      const { back, moved } = goes(b, m, -1, 0, 2, `bank ${slope}`);
      if (held) assert.equal(moved, 0, `down a bank of ${slope} m a m`);
      else assert.ok(back > 0 && back <= 0.4, `down a bank of ${slope} m a m: back within the limit at ${back} s`);
    }
  });
});

test('a man on foot walking along the edge past a rock (r 1.2 or 0.8, 1 m within the limit: the farthest out terrain.js places one) is pushed past the limit as ever (1-3 cm, Battle.collideObstacles); walking on along it he stays where he is, never farther past; turned in he is back within 0.5 s; at a corner by a rock likewise (120096a: held there for good)', () => {
  seeded(46803, () => {
    for (const [name, rock, x0, z0, ax, az, ix, iz] of [
      ['edge', { x: LIM - 1, z: 0, r: 1.2 }, LIM - 0.2, -4, 0, 1, -1, 0],
      ['edge, a smaller rock', { x: LIM - 1, z: 0, r: 0.8 }, LIM - 0.05, -4, 0, 1, -1, 0],
      ['edge, in at 30° back the way he came', { x: LIM - 1, z: 0, r: 1.2 }, LIM - 0.2, -4, 0, 1, -0.5, -Math.sqrt(0.75)],
      ['corner', { x: LIM - 1, z: LIM - 4, r: 1.2 }, LIM - 0.2, LIM - 8, 0, 1, -Math.SQRT1_2, -Math.SQRT1_2],
    ]) {
      const b = stubBattle([rock]);
      const a = man(b, x0, z0);
      let out = -1;
      for (let i = 0; i < 180 && out < 0; i++) {
        step(b, () => {
          a.move.x = ax;
          a.move.z = az;
          a.faceYaw = Math.atan2(ax, az);
        });
        if (past(a.pos)) out = i;
      }
      assert.ok(out >= 0, `${name}: not pushed past the limit`);
      const at = { x: a.pos.x, z: a.pos.z };
      assert.equal(goes(b, a, ax, az, 1, `${name} along`).back, -1, `${name}: in along the edge`);
      assert.ok(Math.hypot(a.pos.x - at.x, a.pos.z - at.z) < 1e-9, `${name}: walked along the edge past the limit`);
      const { back } = goes(b, a, ix, iz, 1, `${name} in`);
      assert.ok(back > 0 && back <= 0.5, `${name}: back within the limit at ${back} s`);
    }
  });
});

test('the player getting off his horse by the edge or a corner (Battle.toggleMount: 1.1 m to his right, as ever) is put up to 1.1 m past the limit; walking in he is back within it in 0.6 s and more than 5 m in after 2 s, never farther past; walking along the edge he does not move (at the corner, past both, only as far as brings him in on the other) (120096a: held there for good)', () => {
  seeded(46804, () => {
    for (const [name, x, z, yaw, ix, iz] of [
      ['edge 0.6 m', LIM - 0.6, 20, 0, -1, 0],
      ['edge 0.1 m', LIM - 0.1, 20, 0, -1, 0],
      ['edge 0.02 m', LIM - 0.02, 20, 0, -1, 0],
      ['corner', LIM - 0.3, LIM - 0.3, -Math.PI / 4, -Math.SQRT1_2, -Math.SQRT1_2],
    ]) {
      for (const way of ['in', 'along']) {
        const b = stubBattle();
        const p = man(b, x, z, yaw, RIDER);
        p.isPlayer = true;
        b.player = p;
        p.horse.speed = 0;
        b.rebuildGrid();
        b.toggleMount();
        assert.ok(!p.horse && (name === 'corner' ? outX(p.pos) > 0 && outZ(p.pos) > 0 : past(p.pos)), `${name}: not off his horse past the limit`);
        const at = { x: p.pos.x, z: p.pos.z };
        if (way === 'in') {
          const { back } = goes(b, p, ix, iz, 2, `${name} in`);
          assert.ok(back > 0 && back <= 0.6, `${name}: back within the limit at ${back} s`);
          assert.ok(LIM - Math.max(Math.abs(p.pos.x), Math.abs(p.pos.z)) > 5, `${name}: ${(LIM - Math.max(Math.abs(p.pos.x), Math.abs(p.pos.z))).toFixed(2)} m in after 2 s`);
        } else {
          // (along the edge, -z; at the corner, past both, his z coming in
          // as he goes along the x edge: he moves only as far as that takes
          // him, z back within the limit)
          goes(b, p, 0, -1, 1, `${name} along`);
          if (name !== 'corner') assert.ok(Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < 1e-9, `${name}: walked along the edge past the limit`);
          else assert.ok(outZ(p.pos) === 0 && Math.abs(p.pos.x - at.x) < 1e-9, `${name}: walked along the edge past the limit`);
        }
      }
    }
  });
});

test('a rider past the limit riding along the edge stops where he is (his horse\'s speed cut to a fifth each step refused, as ever); at a corner heading in on one axis and out on the other he comes in on the one; pushed past it by a tree or a rock as he rides along the edge (r + 0.85 reaching past it), turned in he is back within it no more than 0.1 s later than he is over the same line in the same scene 20 m in (his way round the trunk, as ever), farther past it only pushed out of the trunk and no farther than it reaches; one whose horse dies there gets up where he left the saddle and walks back in within 0.6 s; the player mounting a horse left past the limit rides back in (120096a: held there for good)', () => {
  seeded(46805, () => {
    {
      const b = stubBattle();
      const a = man(b, LIM + 0.45, 0, 0, RIDER);
      a.horse.speed = 6;
      const at = { x: a.pos.x, z: a.pos.z };
      goes(b, a, 0, 1, 0.5, 'riding along');
      assert.ok(Math.hypot(a.pos.x - at.x, a.pos.z - at.z) === 0 && Math.abs(a.horse.speed) < 0.05, `riding along: moved ${Math.hypot(a.pos.x - at.x, a.pos.z - at.z)} m, ${a.horse.speed.toFixed(3)} m/s`);
      const { back } = goes(b, a, -1, 0, 2, 'riding along, then in');
      assert.ok(back > 0 && back <= 1.6, `riding along, then in: back within the limit at ${back} s`);
    }
    // (at a corner, 0.3 m past both, heading in on one and out on the
    // other: in on that one alone, Agent.integrate's try on one axis, then
    // he stops)
    for (const [name, yaw] of [['corner, in on x', -Math.PI / 4], ['corner, in on z', (3 * Math.PI) / 4]]) {
      const b = stubBattle();
      const a = man(b, LIM + 0.3, LIM + 0.3, yaw, RIDER);
      a.horse.speed = 4;
      goes(b, a, Math.sin(yaw), Math.cos(yaw), 1, name);
      const [came, stays] = yaw < 0 ? [outX(a.pos), outZ(a.pos)] : [outZ(a.pos), outX(a.pos)];
      assert.ok(came === 0 && Math.abs(stays - 0.3) < 1e-9, `${name}: (${outX(a.pos)}, ${outZ(a.pos)})`);
    }
    // (pushed over the limit's line by the trunk, then turned in: his time
    // back over it against the same scene 20 m in from the edge, where no
    // limit is near and it is his horse's way round the trunk, as ever: the
    // edge adds no more than 0.1 s to it)
    for (const [k, name, o, d, thr] of [
      [0, 'tree', { x: 3, z: LIM - 1, r: 0.45 }, 0.05, 1],
      [1, 'tree slow', { x: 3, z: LIM - 1, r: 0.45 }, 0.4, 0.4],
      [2, 'rock', { x: 3, z: LIM - 1, r: 1.1 }, 0.4, 1],
    ]) {
      const [edge, inside] = [0, 20].map((s) =>
        seeded(46807 + k, () => {
          const b = stubBattle([{ ...o, z: o.z - s }]);
          const a = man(b, -6, LIM - d - s, Math.PI / 2, RIDER);
          const over = (p) => p.z > LIM - s;
          let out = -1;
          for (let i = 0; i < 300 && out < 0; i++) {
            step(b, () => {
              a.ride.turn = 0;
              a.ride.throttle = thr;
            });
            if (over(a.pos)) out = i;
          }
          assert.ok(out >= 0 && (s || past(a.pos)), `${name}${s ? ', 20 m in' : ''}: not pushed over the line`);
          return goes(b, a, 0, -1, 3, `${name} in`, over).back;
        }),
      );
      assert.ok(edge > 0 && inside > 0 && edge - inside <= 0.1, `${name}: back over the limit's line at ${edge} s, 20 m in at ${inside} s`);
    }
    // (his horse killed under him 0.6 m past the limit: no way of the throw
    // on ground he could walk on, cut to where he leaves the saddle)
    {
      const b = stubBattle();
      const a = man(b, 10, LIM + 0.6, Math.PI / 2, RIDER);
      const k = man(b, 10, LIM - 3, 0, FOOT, 1);
      a.horse.speed = 0;
      b.rebuildGrid();
      a.killHorse(k);
      let n = 0;
      while (a.alive && a.action.s === 'thrown' && n++ < 200) step(b);
      assert.ok(a.alive && past(a.pos), 'thrown: not up past the limit');
      k.pos.set(0, 0, 0);
      const { back } = goes(b, a, 0, -1, 1, 'thrown in');
      assert.ok(back > 0 && back <= 0.6, `thrown: back within the limit at ${back} s`);
    }
    // (a horse left 0.5 m past the limit, its rider killed; the player
    // 1.5 m in from it mounts it)
    {
      const b = stubBattle();
      const r = man(b, 10, LIM + 0.5, Math.PI / 2, RIDER, 1);
      const k = man(b, 10, LIM - 3, 0, FOOT);
      r.horse.speed = 0;
      r.die(k, 'cut');
      const h = b.looseHorses[0];
      assert.ok(h && past(h.pos), 'no horse past the limit');
      const p = man(b, h.pos.x, h.pos.z - 1.5, 0, FOOT);
      p.isPlayer = true;
      b.player = p;
      k.pos.set(0, 0, 0);
      b.rebuildGrid();
      b.toggleMount();
      assert.ok(p.horse && past(p.pos), 'not mounted past the limit');
      const { back } = goes(b, p, 0, -1, 2, 'mounted in');
      assert.ok(back > 0 && back <= 1.5, `mounted: back within the limit at ${back} s`);
    }
  });
});

test('a loose horse past the limit runs on back in (Battle.updateHorses), heading in or 20° off it; along the edge or out it stops as ever; a rider killed in the saddle past it, his horse runs in as his fall\'s plan foresaw it (falls.js horseStop, horseWay); men past the limit overlapping (Battle.separate): one pushed in is moved, first of the pair or second, one pushed along or out is not (120096a: none of them moves)', () => {
  seeded(46806, () => {
    for (const [name, yaw, moves] of [['in', Math.PI, true], ['20° off in', Math.PI - 0.35, true], ['along', Math.PI / 2, false], ['out', 0, false]]) {
      const b = stubBattle();
      const r = man(b, 10, LIM + 0.3, yaw, RIDER, 1);
      const h = r.horse;
      h.speed = 4;
      r.horse = null;
      h.rider = null;
      b.agents.length = 0;
      b.releaseHorse(h);
      const at = { x: h.pos.x, z: h.pos.z };
      for (let i = 0; i < 60; i++) {
        const was = { x: h.pos.x, z: h.pos.z };
        b.updateHorses(DT);
        assert.ok(outX(h.pos) <= outX(was) && outZ(h.pos) <= outZ(was), `a loose horse ${name}: farther past`);
      }
      const moved = Math.hypot(h.pos.x - at.x, h.pos.z - at.z);
      assert.ok(moves ? moved > 1 && !past(h.pos) : moved === 0 && h.speed === 0, `a loose horse ${name}: moved ${moved}`);
    }
    // (his horse heading in at 6 m/s, 0.4 or 1 m past: the plan's run
    // against the horse's own, to 2 % as on any ground)
    for (const e of [0.4, 1]) {
      const b = stubBattle();
      const r = man(b, 10, LIM + e, Math.PI, RIDER);
      const k = man(b, 10, LIM - 3, 0, FOOT, 1);
      const h = r.horse;
      h.speed = 6;
      const at = { x: h.pos.x, z: h.pos.z };
      r.die(k, 'cut');
      for (let i = 0; i < 60; i++) b.updateHorses(DT);
      const ran = Math.hypot(h.pos.x - at.x, h.pos.z - at.z);
      const foreseen = Math.abs(horseWay(r.fallPlan, 1));
      assert.ok(ran > 3 && Math.abs(ran - foreseen) <= 0.02 * foreseen, `${e} m past, killed in the saddle: his horse ran ${ran.toFixed(3)} m in 1 s, his fall foresaw ${foreseen.toFixed(3)} m`);
    }
    // (the one 0.2 m past the +z edge, the other 0.4 m from him; he the
    // first of the pair Battle.separate pushes, the lower id, or the
    // second)
    for (const [name, dx, dz, goesIn, second] of [
      ['in', 0, 0.4, true, false],
      ['in, he the second', 0, 0.4, true, true],
      ['out', 0, -0.4, false, false],
      ['along', 0.4, 0, false, false],
    ]) {
      const b = stubBattle();
      if (second) man(b, 10 + dx, LIM + 0.2 + dz);
      const m = man(b, 10, LIM + 0.2);
      if (!second) man(b, 10 + dx, LIM + 0.2 + dz);
      const at = { x: m.pos.x, z: m.pos.z };
      b.rebuildGrid();
      b.separate();
      if (goesIn) assert.ok(outZ(m.pos) < 0.2 - 0.1, `pushed ${name}: ${outZ(m.pos).toFixed(3)} m past`);
      else assert.ok(m.pos.x === at.x && m.pos.z === at.z, `pushed ${name}: moved`);
    }
  });
});

// (the AI's battle: his group's order to charge, his blows striking nobody)
function aiBattle(obstacles = []) {
  const b = stubBattle(obstacles);
  b.terrain.waypoint = BattleTerrain.prototype.waypoint;
  b.groupOf = () => ({ order: 'charge', fire: false });
  b.resolveMelee = () => {};
  b.resolveCouch = () => {};
  return b;
}

test('an AI man on foot past the limit (ai.js aiControl) with his foe straight in or 45° in is back within it in 1 s (his first thought, ai.js aiThink, within 0.4 s); chasing his foe along the edge past a rock (r 1.2 or 0.8, 1 m within the limit) that pushes him past it, his foe ahead beyond it 0.3 m in (then 0.3 or 4 m in), he goes round the rock and reaches his foe, past the limit no more than 4 s at a stretch and never farther out but by the rock\'s push (ai.js avoidObstacles: past the limit no turn out); with his foe as far past it as he is, straight along the edge, he stands (120096a, and before avoidObstacles\' turn: held by the rock for good)', () => {
  seeded(46810, () => {
    for (const [name, fx, fz] of [
      ['foe straight in', LIM - 10, 0],
      ['foe 45° in', LIM + 0.3 - 10 * Math.SQRT1_2, 10 * Math.SQRT1_2],
    ]) {
      const b = aiBattle();
      const a = man(b, LIM + 0.3, 0);
      man(b, fx, fz, Math.PI, FOOT, 1);
      const { back } = runs(b, a, 1, name, past, () => aiControl(b, a, DT));
      assert.ok(back > 0 && back <= 1, `${name}: back within the limit at ${back.toFixed(2)} s`);
    }
    for (const [r, fin] of [[1.2, 0.3], [1.2, 4], [0.8, 0.3]]) {
      const name = `rock r ${r}, foe ${fin} m in`;
      const rock = { x: LIM - 1, z: 0, r };
      const b = aiBattle([rock]);
      const a = man(b, LIM - 0.05, -8);
      const f = man(b, LIM - 0.3, 14, Math.PI, FOOT, 1);
      let out = -1;
      for (let i = 0; i < 480 && out < 0; i++) {
        step(b, () => aiControl(b, a, DT));
        if (past(a.pos)) out = i;
      }
      assert.ok(out >= 0, `${name}: not pushed past the limit`);
      f.pos.x = LIM - fin;
      // (his stretches past the limit, from each step's start; the nearest
      // he came to his foe)
      let run = 0;
      let longest = 0;
      let near = Infinity;
      runs(b, a, 12, name, past, () => {
        run = past(a.pos) ? run + 1 : 0;
        longest = Math.max(longest, run * DT);
        near = Math.min(near, Math.hypot(a.pos.x - f.pos.x, a.pos.z - f.pos.z));
        aiControl(b, a, DT);
      });
      assert.ok(a.pos.z > rock.z + r && near < 2.5 && !past(a.pos), `${name}: by the rock ${a.pos.z > rock.z + r}, ${near.toFixed(2)} m from his foe, ${past(a.pos) ? 'past the limit' : 'within it'} after 12 s`);
      assert.ok(longest <= 4, `${name}: past the limit ${longest.toFixed(2)} s at a stretch`);
    }
    {
      const b = aiBattle();
      const a = man(b, LIM + 0.3, 0);
      man(b, LIM + 0.3, 10, Math.PI, FOOT, 1);
      assert.equal(runs(b, a, 2, 'foe along', past, () => aiControl(b, a, DT)).moved, 0, 'foe along the edge as far past it: he moved');
    }
  });
});
