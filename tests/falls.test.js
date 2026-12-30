// The fall from the saddle (stage 4.6, step 4, docs/soldiers-plan.md
// "Убитий вершник падає з сідла"): the path planned as he dies (falls.js:
// its speeds, its time, where it ends), the search for where he lands (the
// other side, shorter, slid off; trees, rocks, the map's edge, a bank, dead
// horses; the slide off on along the way, off a dead horse its far side;
// his head and feet as he lies), the horse running on as
// Battle.updateHorses moves it, the lift over its back as it runs on from
// under him, his own fall time and pos along the path, the realistic body
// and the procedural one from the saddle (no jump, the horse kept out of,
// the legs smooth, nothing in the ground; the procedural one at every speed
// and on a slope; leaning out at once, never upside down nor a leg straight
// up as he rolls onto his side), his things flying with him and lying by
// him off a dead horse, the long ones' whole length out of the horse and its
// legs, the horse killed under him, a rider on his side on the side he fell
// to, men on foot as they were, and where the dead lie the same whatever is
// posed, on either preset and at any frame rate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { mulberry32 } from '../src/core/rng.js';
import { Agent } from '../src/battle/agent.js';
import { Battle } from '../src/battle/battle.js';
import { stature } from '../src/battle/stature.js';
import { FALL, KIND, LIFT, SEARCH, fallPlan, planSaddleFall, pathAt, groundAt, horseWay, horseClear, inDeadHorse, overHorse, overLift, headOf, HORSE_BACK, shape, finish } from '../src/battle/falls.js';
import { drawnHead, horseParts, horsePartsPosed, horseRule, limbsOf, pairGaps, segSeg } from '../src/battle/gauge.js';
import { LIE } from '../src/battle/character.js';
import { BattleTerrain } from '../src/battle/terrain.js';

// (which ways of lying are on a side: their roll an array, character.js LIE)
const LIE_OF = LIE.map((L) => L.rho);

const flat = { heightAt: () => 0, walkable: () => true };
const LIM = 126;
// a terrain: heightAt (x, z), size 2 LIM + 4, walkable terrain.js's own,
// its limit size / 2 - 2: no fort here
const ground = (h) => ({ heightAt: h, size: 2 * LIM + 4, walkable: BattleTerrain.prototype.walkable });
const world = (obstacles = [], deadHorses = []) => ({ obstaclesNear: (x, z, r) => obstacles.filter((o) => Math.hypot(o.x - x, o.z - z) < r + o.r), deadHorses });
// a rider's fall heading yaw (rad) at `speed`, the blow from `from` (ahead,
// left, right, behind, or none)
function rider(speed, from = 'left', yaw = 0, id = 11, x = 0, z = 0) {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const way = { ahead: [fx, fz], behind: [-fx, -fz], left: [fz, -fx], right: [-fz, fx], none: [NaN, NaN] }[from];
  return { x, z, yaw, speed, id, fromX: x + way[0] * 1.5, fromZ: z + way[1] * 1.5, dead: false };
}
const plan = (r, terrain = flat, w = world()) => planSaddleFall(fallPlan(), r, terrain, w);
const PT = { x: 0, y: 0, z: 0 };

test('the path from the saddle: forward min(f v, 6) (0.4 of the horse\'s speed from ahead, 0.7 from the side and behind), 2.5-3 m/s away from the blow by his id; constant in the air, slowing by 8 m/s^2 on the ground; down in 0.45-0.65 s at 4-6 m/s on flat ground; along <= 6 m, aside 0.8-3 m, all <= 1.5 s', () => {
  for (const v of [0, 2, 5, 8.6, 11, 14]) {
    for (const [from, f] of [['ahead', FALL.front], ['left', FALL.side], ['right', FALL.side], ['behind', FALL.side]]) {
      for (const id of [3, 17, 40]) {
        const p = plan(rider(v, from, 0.7, id));
        const want = Math.min(f * v, FALL.fwdMost);
        assert.ok(Math.abs(p.vf0 - want) < 1e-9, `${v} ${from}: vf0 ${p.vf0} for ${want}`);
        assert.ok(p.u0 >= 2.5 - 1e-9 && p.u0 <= 3 + 1e-9, `u ${p.u0}`);
        // (away from the blow: left of him, he falls to his right)
        if (from === 'left') assert.equal(p.n, -1);
        if (from === 'right') assert.equal(p.n, 1);
        // the path taken: the speed as it leaves him (or shorter only where
        // it would be longer than 6 m)
        assert.ok(p.kind === KIND.away || (p.kind === KIND.shorter && p.vf < p.vf0 && p.vf0 * (p.air + Math.hypot(p.vf0, p.u) / 16) > FALL.along), `${v} ${from}: kind ${p.kind}`);
        assert.ok(p.air >= 0.45 && p.air <= 0.65, `air ${p.air}`);
        const touch = FALL.g * p.air - FALL.up;
        assert.ok(touch >= 4 && touch <= 6, `down at ${touch} m/s`);
        assert.ok(p.along <= FALL.along + 1e-9 && p.aside >= 0.8 - 1e-9 && p.aside <= 3 + 1e-9 && p.time <= 1.5 + 1e-9, `along ${p.along} aside ${p.aside} time ${p.time}`);
        // constant horizontal speed in the air; slowing on the ground
        const dt = 1e-3;
        let prev = null;
        for (let t = 0; t < p.air - dt; t += 0.05) {
          const a = groundAt(p, t, { x: 0, z: 0 });
          const b = groundAt(p, t + dt, { x: 0, z: 0 });
          const sp = Math.hypot(b.x - a.x, b.z - a.z) / dt;
          assert.ok(Math.abs(sp - p.hv) < 1e-6, `air speed ${sp} vs ${p.hv}`);
          if (prev) assert.ok(Math.hypot(a.x - prev.x, a.z - prev.z) <= p.hv * 0.05 + 1e-9);
          prev = a;
        }
        if (p.slide > 0.2) {
          const s = (t) => {
            const a = groundAt(p, t, { x: 0, z: 0 });
            const b = groundAt(p, t + dt, { x: 0, z: 0 });
            return Math.hypot(b.x - a.x, b.z - a.z) / dt;
          };
          const t0 = p.air + 0.05;
          const t1 = p.air + p.slide - 0.05;
          assert.ok(Math.abs((s(t0) - s(t1)) / (t1 - t0) - FALL.decel) < 0.1, 'slowing');
        }
        // it ends where it lies
        const e = groundAt(p, p.time, { x: 0, z: 0 });
        assert.ok(Math.hypot(e.x - p.ex, e.z - p.ez) < 1e-9);
        assert.ok(pathAt(p, 0, flat, PT).y === FALL.saddle);
      }
    }
  }
});

test('where he lands: away from the blow, else the other side, then shorter on either (0.5 m at a time), else slid off the horse on the side with room; never into a tree, a rock, the map\'s edge, a bank or a dead horse', () => {
  const clear = (p, terrain, obstacles, dead = []) => {
    for (let t = 0; t <= p.time; t += 0.02) {
      pathAt(p, t, terrain, PT);
      for (const o of obstacles) assert.ok(Math.hypot(PT.x - o.x, PT.z - o.z) > o.r + 0.3, `${t}: in a tree`);
      if (PT.y - terrain.heightAt(PT.x, PT.z) < 0.9) for (const h of dead) assert.ok(!inDeadHorse(h, PT.x, PT.z, 0), `${t}: on a dead horse`);
    }
  };
  // a tree where he would land: the other side (at a speed whose path is
  // no longer than 6 m)
  let p = plan(rider(7, 'left'));
  const free = { ex: p.ex, ez: p.ez, n: p.n };
  let obstacles = [{ x: free.ex, z: free.ez, r: 0.35 }];
  p = plan(rider(7, 'left'), flat, world(obstacles));
  assert.equal(p.kind, KIND.other);
  assert.equal(p.side, -free.n);
  clear(p, flat, obstacles);
  // trees on both sides where he would land: shorter (less forward speed)
  const other = plan(rider(7, 'right'));
  obstacles = [{ x: free.ex, z: free.ez, r: 0.35 }, { x: other.ex, z: other.ez, r: 0.35 }];
  p = plan(rider(7, 'left'), flat, world(obstacles));
  assert.equal(p.kind, KIND.shorter);
  assert.ok(p.vf < p.vf0 && p.along <= FALL.along + 1e-9);
  clear(p, flat, obstacles);
  // trees all round: slid off where there is most room
  obstacles = [];
  for (let a = 0; a < 16; a++) for (const d of [1.6, 2.4, 3.2, 4.4, 5.6]) if (!(d < 2 && a % 8 === 4)) obstacles.push({ x: Math.sin(a * 0.3927) * d, z: Math.cos(a * 0.3927) * d, r: 0.3 });
  p = plan(rider(10, 'left'), flat, world(obstacles));
  assert.equal(p.kind, KIND.slide);
  assert.ok(Math.abs(p.vf) <= Math.max(...FALL.slideOn.map(Math.abs)) && p.aside >= 0.8 - 1e-9 && p.aside <= 1 + 1e-9);
  // a rock (r 1 m) ahead to his side
  obstacles = [{ x: free.ex - 1, z: free.ez - 1.5, r: 1 }];
  p = plan(rider(7, 'left'), flat, world(obstacles));
  clear(p, flat, obstacles);
  // the map's edge 0.6 m on the side away from the blow: not over it
  const edge = ground(() => 0);
  p = plan(rider(10, 'left', 0, 11, LIM - 0.6, 0), edge);
  assert.ok(Math.abs(p.ex) <= LIM, `ends at ${p.ex}`);
  for (let t = 0; t <= p.time; t += 0.02) assert.ok(Math.abs(groundAt(p, t, PT).x) <= LIM + 1e-9);
  // a bank (a wall 3 m up) across his way: not over it
  const bank = ground((x, z) => (z > 4 ? 3 : 0));
  p = plan(rider(12, 'behind', 0), bank);
  for (let t = 0; t <= p.time; t += 0.02) assert.ok(groundAt(p, t, PT).z <= 4 + 1e-9, 'over the bank');
  // a dead horse lying where he would land, on its either side: elsewhere
  for (const fallDir of [1, -1]) {
    const dead = [{ pos: new THREE.Vector3(free.ex, 0, free.ez), yaw: 0.3, fallDir, alive: false }];
    p = plan(rider(7, 'left'), flat, world([], dead));
    assert.ok(p.kind !== KIND.away, `${fallDir}: landed on it`);
    clear(p, flat, [], dead);
    for (let a = 0; a < 8; a++) assert.ok(!inDeadHorse(dead[0], p.ex + Math.sin(a) * 0.9, p.ez + Math.cos(a) * 0.9, 0), 'lies on it');
  }
  // the order of the plan: the other side before a shorter path
  obstacles = [{ x: free.ex, z: free.ez, r: 0.35 }];
  p = plan(rider(7, 'left'), flat, world(obstacles));
  assert.equal(p.tries, 2);
});

test('at a map\'s corner, riding into it, where no slide off is on ground he could walk on all the way, the one taken is cut where he can walk to: his path never over the edge and he lies within it (4121648: 0.57 m past it); 6 and 12 m/s, the blow from behind and either side', () => {
  const edge = ground(() => 0);
  for (const [x, z] of [[LIM, LIM], [LIM - 0.05, LIM - 0.05]]) {
    for (const speed of [6, 12]) {
      for (const from of ['behind', 'left', 'right']) {
        const p = plan(rider(speed, from, Math.PI / 4, 11, x, z), edge);
        assert.equal(p.kind, KIND.slide, `${x} ${speed} ${from}: slid off`);
        let px = p.x0;
        let pz = p.z0;
        for (let t = 0.01; t <= p.time + 1e-9; t += 0.01) {
          pathAt(p, t, edge, PT);
          assert.ok(edge.walkable(px, pz, PT.x, PT.z), `${x} ${speed} ${from}: over the edge at ${t.toFixed(2)}`);
          px = PT.x;
          pz = PT.z;
        }
        assert.ok(Math.abs(p.ex) <= LIM && Math.abs(p.ez) <= LIM, `${x} ${speed} ${from}: lies past the edge`);
      }
    }
  }
});

test('the horse running on: as Battle.updateHorses moves it (1/60 and 1/30 s steps, forward and backing), stopped by the map\'s edge; the body never runs into it; a horse killed under him falls one way and he the other, slowed by its neck', () => {
  for (const v of [14, 7, 1, -2]) {
    for (const dt of [1 / 60, 1 / 30]) {
      const p = fallPlan();
      Object.assign(p, { hv0: v, dead: 0, hStop: Infinity, fx: 0, fz: 1 });
      const h = { pos: new THREE.Vector3(), yaw: 0, speed: v, rig: { skinned: false, legs: [], root: new THREE.Object3D() }, phase: 0 };
      const stub = { looseHorses: [h], deadHorses: [], terrain: flat };
      let t = 0;
      for (const at of [0.5, 1, 1.5]) {
        while (t < at - 1e-9) {
          Battle.prototype.updateHorses.call(stub, dt);
          t += dt;
        }
        const want = h.pos.z;
        const got = horseWay(p, t);
        assert.ok(Math.abs(got - want) <= 0.02 * Math.abs(v) * t + 0.02, `${v} m/s, dt ${dt}, ${at} s: ${got} vs ${want}`);
      }
    }
  }
  // stopped by the map's edge 2 m ahead: he does not get ahead of it into its neck
  const edge = ground(() => 0);
  const p = plan(rider(12, 'behind', 0, 11, 0, LIM - 2), edge);
  assert.ok(horseWay(p, 1.5) <= 2.01);
  assert.ok(horseClear(p, edge) <= 0);
  // killed under him: he goes to the side it falls away from, his forward
  // speed kept as far as its neck lets him
  for (const fallDir of [1, -1]) {
    const dead = { pos: new THREE.Vector3(), yaw: 0, fallDir, alive: false };
    const q = planSaddleFall(fallPlan(), { ...rider(12, 'left'), dead: true, fallDir, horse: dead }, flat, world([], [dead]));
    assert.equal(q.n, fallDir);
    assert.ok(q.vf > 0.5 && q.vf <= q.vf0, `forward ${q.vf}`);
    assert.ok(horseClear(q, flat) <= 0);
    assert.ok(!inDeadHorse(dead, q.ex, q.ez, 0.5));
  }
});

// ---- the bodies -----------------------------------------------------------------------------

const CHARACTERS = new URL('../dist/characters.js', import.meta.url);
const built = existsSync(CHARACTERS);
let realistic = null;
async function loadRealistic() {
  if (realistic) return realistic;
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(CHARACTERS, 'utf8'), ctx);
  globalThis.window = { __CHARACTER_ASSETS: { soldier: ctx.window.__CHARACTER_ASSETS.soldier, horse: ctx.window.__CHARACTER_ASSETS.horse } };
  globalThis.self = globalThis;
  const ch = await import('../src/battle/character.js');
  await ch.loadCharacters();
  realistic = ch;
  return ch;
}

// A battle as tools/measure/saddle.mjs stubs it: its horses the game's
// (Battle.prototype), the ground `h`, trees `obstacles`
function stubBattle(standard, h = () => 0, obstacles = []) {
  const terrain = { ...ground(h), type: 'plains', obstacles };
  const battle = {
    terrain,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    gfx: { standard },
    settings: {},
    attackSeq: 1,
    time: 0,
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
    sound() {},
    onDeath(a) {
      this.corpses.push(a);
    },
    areEnemies: (a, b) => a.team !== b.team,
    nearby() {
      return [];
    },
  };
  for (const m of ['releaseHorse', 'addCorpseHorse', 'updateHorses', 'buildObstacleGrid', 'obstaclesNear', 'collideObstacles']) battle[m] = Battle.prototype[m];
  battle.buildObstacleGrid();
  battle.camera.position.set(4, 2, 1);
  battle.camera.updateMatrixWorld();
  return battle;
}
function mount(battle, x, z, yaw, speed, n = 1, loadout = { weapons: ['sword_fine'], shield: 'shield_heater', armor: 'padded', helmet: null, horse: 'courser' }) {
  const a = new Agent(battle, { team: 0, x, z, yaw, loadout, stature: stature(n) });
  a.horse.yaw = a.yaw = yaw;
  battle.agents.push(a);
  battle.scene.add(a.rig.root);
  a.ride.throttle = speed > 0.5 ? 1 : 0;
  return a;
}
const DT = 1 / 60;
function ride(battle, a, speed, frames = 12) {
  for (let i = 0; i < frames; i++) {
    a.horse.speed = speed;
    battle.time += DT;
    a.integrate(DT);
    a.horse.speed = speed;
    if (a.horse.rig.skinned) a.horse.rig.frameNo = 0;
    if (a.body) a.body.frameNo = 0;
    a.animate(DT);
  }
  a.rig.root.updateMatrixWorld(true);
}
function foe(battle, a, way) {
  const k = new Agent(battle, { team: 1, x: a.pos.x + way[0] * 1.5, z: a.pos.z + way[1] * 1.5, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
  return k;
}
function seeded(seed, fn) {
  const keep = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = keep;
  }
}
// follow a fall frame by frame at 60 Hz (a step each), posed every frame
function follow(battle, a, frames, each) {
  for (let f = 0; f < frames; f++) {
    battle.time += DT;
    for (const x of battle.agents) x.integrate(DT);
    battle.updateHorses(DT);
    if (a.body) a.body.frameNo = 0;
    a.animate(DT);
    a.rig.root.updateMatrixWorld(true);
    if (each) each(f, (f + 1) * DT);
  }
}

// a point of his body in the world: the realistic body's bone, or the
// procedural rig's part (a leg's sole, as saddle.mjs measures it)
function pointOf(a, n) {
  if (a.body) return new THREE.Vector3().setFromMatrixPosition(a.body.bones[n].matrixWorld).applyMatrix4(a.body.object.matrixWorld);
  const r = a.rig;
  const o = { pelvis: r.hips, head: r.neck, hand_l: r.handL, hand_r: r.handR }[n];
  if (o) return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  return new THREE.Vector3(0, -0.9, 0).applyMatrix4(n === 'foot_l' ? r.legL.matrixWorld : r.legR.matrixWorld);
}

test('a rider killed in the saddle (the realistic body on the realistic horse, and the procedural ones): his root as it was in the saddle (<= 3 cm, <= 3°), his pelvis leaving at the planned speed (+-10 %), his feet with him out of the stirrups, no bone turning over 0.25 rad in a 60 Hz frame as he leaves the saddle and goes over (the procedural legs no more than 0.28 rad in a 30 Hz frame all the way), the horse kept out of (a part of him apart from it in the saddle never in it; one in it never deeper and out by 0.15 s), his pos on his pelvis and at its end where he lies, his own fall time, his head, pelvis and feet never more than 3 cm under the ground, his hands 5 and the realistic body\'s elbows and knees 12', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  for (const standard of [true, false]) {
    seeded(46411, () => {
      for (const [v, from] of [[0, 'left'], [3, 'behind'], [7, 'right'], [11, 'left'], [14, 'behind'], [9, 'ahead']]) {
        const battle = stubBattle(standard);
        const a = mount(battle, 0, -v * 0.2, 0.3, v);
        ride(battle, a, v);
        const fx = Math.sin(0.3);
        const fz = Math.cos(0.3);
        const way = { ahead: [fx, fz], behind: [-fx, -fz], left: [fz, -fx], right: [-fz, fx] }[from];
        const k = foe(battle, a, way);
        const h = a.horse;
        const pre = { root: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone(), pairs: pairGaps(limbsOf(a), horsePartsPosed(h)), place: a.pos.clone() };
        const legs = a.body ? null : [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
        const turners = a.body ? ['thigh_l', 'calf_l', 'thigh_r', 'calf_r', 'spine_01', 'spine_03', 'upperarm_l', 'upperarm_r'].map((n) => a.body.bones[n]) : [];
        let prevQ = turners.map((o) => o.quaternion.clone());
        a.die(k, 'cut');
        const p = a.fallPlan;
        const name = `${standard ? 'medium' : 'lowest'} ${v} m/s from ${from}`;
        assert.ok(p.kind > 0, name);
        assert.equal(a.fallTime, p.time);
        const frames = [];
        let lowLeg = legs;
        const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
        let settledAt = null;
        follow(battle, a, Math.ceil(p.time / DT) + 4, (f, t) => {
          const pelvis = a.body ? new THREE.Vector3().setFromMatrixPosition(a.body.bones.pelvis.matrixWorld).applyMatrix4(a.body.object.matrixWorld) : new THREE.Vector3().setFromMatrixPosition(a.rig.hips.matrixWorld);
          frames.push({ t, root: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone(), pelvis, pos: a.pos.clone() });
          if (standard) {
            const now = turners.map((o) => o.quaternion.clone());
            // (as he leaves the saddle and goes over: as he lands, Part B)
            if (t <= 0.2) for (let i = 0; i < now.length; i++) assert.ok(now[i].angleTo(prevQ[i]) <= 0.25, `${name}: ${turners[i].name} turned ${now[i].angleTo(prevQ[i])} at ${t}`);
            prevQ = now;
          } else if (f % 2 === 1) {
            const now = [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
            for (let i = 0; i < 2; i++) assert.ok(now[i].angleTo(lowLeg[i]) <= 0.28, `${name}: a leg turned ${now[i].angleTo(lowLeg[i])} in a 30 Hz frame`);
            lowLeg = now;
          }
          if (t <= p.air) horseRule(pre.pairs, pairGaps(limbsOf(a), horsePartsPosed(h)), t, rule);
          for (const [n, most] of [['head', 0.03], ['pelvis', 0.03], ['hand_l', 0.05], ['hand_r', 0.05], ['foot_l', 0.03], ['foot_r', 0.03]]) {
            const at = pointOf(a, n);
            assert.ok(at.y >= battle.terrain.heightAt(at.x, at.z) - most, `${name}: ${n} ${at.y - battle.terrain.heightAt(at.x, at.z)} m under the ground at ${t}`);
          }
          // (the realistic body's elbows and knees: rolled onto, kept out of
          // the ground as fast as they may turn, character.js jointLift; on
          // 8d51144 a forearm went 23 cm into it at 11 m/s)
          if (a.body) {
            for (const n of ['lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r']) {
              const at = pointOf(a, n);
              assert.ok(at.y >= battle.terrain.heightAt(at.x, at.z) - 0.12, `${name}: ${n} ${at.y - battle.terrain.heightAt(at.x, at.z)} m under the ground at ${t}`);
            }
          }
          if (a.settled && settledAt == null) settledAt = a.fallS;
          // pos on the ground under his pelvis (off it by no more than the
          // saddle's offset, eased out)
          assert.ok(Math.hypot(a.pos.x - pelvis.x, a.pos.z - pelvis.z) <= 0.3, `${name}: pos ${Math.hypot(a.pos.x - pelvis.x, a.pos.z - pelvis.z)} off the pelvis`);
        });
        // the root as it was in the saddle (the first frame less the fall's
        // own speed since)
        const [f0, f1] = frames;
        const v0 = f1.root.clone().sub(f0.root).divideScalar(DT);
        assert.ok(f0.root.clone().addScaledVector(v0, -f0.t).distanceTo(pre.root) <= 0.03, `${name}: the root jumped`);
        assert.ok((f0.q.angleTo(pre.q) * 180) / Math.PI <= 3, `${name}: the root turned`);
        // the pelvis' first speed
        const sp = Math.hypot(f1.pelvis.x - f0.pelvis.x, f1.pelvis.z - f0.pelvis.z) / DT;
        assert.ok(Math.abs(sp / p.hv - 1) <= 0.1, `${name}: pelvis at ${sp} m/s, planned ${p.hv}`);
        // over by its own time; pos where it ends
        assert.ok(settledAt != null && Math.abs(settledAt - p.time) <= DT + 1e-9, `${name}: settled at ${settledAt}, planned ${p.time}`);
        assert.ok(a.pos.x === p.ex && a.pos.z === p.ez, `${name}: pos at its end`);
        assert.ok(rule.into <= 0, `${name}: into the horse by ${rule.into}`);
        assert.ok(rule.deeper <= 0 && rule.late <= 0, `${name}: deeper in it by ${rule.deeper}, still in it after 0.15 s by ${rule.late}`);
        battle.scene.remove(a.rig.root);
      }
    });
  }
});

test('his feet leave the stirrups with him (not held where they were in the world), on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  for (const standard of [true, false]) {
    seeded(46412, () => {
      const battle = stubBattle(standard);
      const a = mount(battle, 0, 0, 0, 8);
      ride(battle, a, 8);
      const foot = (s) => (a.body ? new THREE.Vector3().setFromMatrixPosition(a.body.bones[`foot_${s}`].matrixWorld).applyMatrix4(a.body.object.matrixWorld) : new THREE.Vector3(0, -0.9, 0).applyMatrix4((s === 'l' ? a.rig.legL : a.rig.legR).matrixWorld));
      const at = [foot('l'), foot('r')];
      a.die(foe(battle, a, [1, 0]), 'cut');
      follow(battle, a, 6);
      // (0.1 s: his pelvis 0.3-0.8 m on)
      for (const [i, s] of [[0, 'l'], [1, 'r']]) assert.ok(foot(s).distanceTo(at[i]) >= 0.25, `${standard}: foot ${s} held where it was (${foot(s).distanceTo(at[i])} m)`);
    });
  }
});

// his trunk's top (the realistic neck bone, the procedural neck) and a
// hip (the thigh bone, the procedural leg's root) in the world
function neckOf(a) {
  if (a.body) return new THREE.Vector3().setFromMatrixPosition(a.body.bones.neck_01.matrixWorld).applyMatrix4(a.body.object.matrixWorld);
  return new THREE.Vector3().setFromMatrixPosition(a.rig.neck.matrixWorld);
}
function hipOf(a, s) {
  if (a.body) return new THREE.Vector3().setFromMatrixPosition(a.body.bones[`thigh_${s}`].matrixWorld).applyMatrix4(a.body.object.matrixWorld);
  return new THREE.Vector3().setFromMatrixPosition((s === 'l' ? a.rig.legL : a.rig.legR).matrixWorld);
}
// (how far the way from p to q rises over the level, degrees)
const rise = (p, q) => (Math.asin(Math.max(-1, Math.min(1, (q.y - p.y) / p.distanceTo(q)))) * 180) / Math.PI;

test('a rider killed in the saddle topples over to his side from the first frames and comes down on it, never upside down: his trunk (pelvis to neck) leaning out 10° from the upright by 0.1 s and 24° by 0.2 s, never more than 30° head down; neither leg (hip to foot) more than 70° over the level (where it has to go up over the horse) nor a foot more than 40° over his head (477865f: the far leg straight up over him as he rolled onto his side), nor more than 0.3 m over it for over 0.35 s, 0.125 s of that once his pelvis is down (the lowest preset\'s far leg held up as he lay: 0.4 s, 0.17 s); on both presets, on flat ground and a 13° slope', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g = Math.tan((13 * Math.PI) / 180);
  for (const standard of [true, false]) {
    seeded(46414, () => {
      for (const [v, from, slope] of [[0, 'left', null], [3, 'behind', null], [7, 'right', 0.4], [12, 'left', null], [12, 'ahead', null], [14, 'behind', 2.6], [9, 'right', 4.3]]) {
        const h = slope == null ? () => 0 : (x, z) => g * (x * Math.sin(slope) + z * Math.cos(slope));
        const battle = stubBattle(standard, h);
        const a = mount(battle, 0, -v * 0.2, 0.3, v);
        a.pos.y = h(a.pos.x, a.pos.z);
        ride(battle, a, v);
        const fx = Math.sin(0.3);
        const fz = Math.cos(0.3);
        const way = { ahead: [fx, fz], behind: [-fx, -fz], left: [fz, -fx], right: [-fz, fx] }[from];
        a.die(foe(battle, a, way), 'cut');
        const p = a.fallPlan;
        const name = `${standard ? 'medium' : 'lowest'} ${v} m/s from ${from}${slope == null ? '' : ' on a slope'}`;
        const tilt = {};
        // (how long a foot is more than 0.3 m over his head, s: in all, and
        // once his pelvis is down, 0.25 m over the ground)
        let over = 0;
        let lying = 0;
        follow(battle, a, Math.ceil(p.time / DT) + 2, (f, t) => {
          const pelvis = pointOf(a, 'pelvis');
          const neck = neckOf(a);
          const head = pointOf(a, 'head');
          assert.ok(rise(pelvis, neck) >= -30, `${name}: head down ${rise(pelvis, neck)}° at ${t}`);
          for (const s of ['l', 'r']) {
            const foot = pointOf(a, `foot_${s}`);
            assert.ok(rise(hipOf(a, s), foot) <= 70, `${name}: leg ${s} up ${rise(hipOf(a, s), foot)}° at ${t}`);
            assert.ok(rise(head, foot) <= 40, `${name}: foot ${s} ${rise(head, foot)}° over his head at ${t}`);
          }
          if (Math.max(pointOf(a, 'foot_l').y, pointOf(a, 'foot_r').y) - head.y > 0.3) {
            over += DT;
            if (pelvis.y - battle.terrain.heightAt(pelvis.x, pelvis.z) < 0.25) lying += DT;
          }
          for (const at of [0.1, 0.2]) if (Math.abs(t - at) < DT / 2) tilt[at] = 90 - rise(pelvis, neck);
        });
        assert.ok(tilt[0.1] >= 10 && tilt[0.2] >= 24, `${name}: leaning out ${tilt[0.1]}° at 0.1 s, ${tilt[0.2]}° at 0.2 s`);
        assert.ok(over <= 0.35 + 1e-9 && lying <= 0.125 + 1e-9, `${name}: a foot over his head ${over} s, ${lying} s of it lying`);
        battle.scene.remove(a.rig.root);
      }
    });
  }
});

// (a leg's pieces: the realistic body's thigh, calf and foot, the procedural
// one's thigh and shin; gauge.js limbsOf)
const legsOf = (a) => limbsOf(a).filter((l) => /^(thigh|calf|foot|shin)/.test(l.name));

test('his legs go round the horse that runs on from under him, not into it (SkinnedHuman.legOut, Agent.lowOut: each turned out about its hip): a piece of a leg apart from the horse in the saddle never in it, one in it never deeper and out by 0.15 s, while he is in the air; where his far leg comes over the croup of a horse riding up a 13° slope, blows from behind and his right (the first part 2: a foot 10 cm into it on the medium preset), on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g = Math.tan((13 * Math.PI) / 180);
  const h = (x, z) => g * (x * Math.sin(0.4) + z * Math.cos(0.4));
  for (const [standard, v, from, id] of [[true, 6.5, 'right', 4321], [true, 8, 'right', 4324], [true, 8, 'behind', 4321], [false, 8, 'right', 4321], [false, 8, 'right', 4324], [false, 8, 'behind', 4324]]) {
    seeded(46432, () => {
      const battle = stubBattle(standard, h);
      const a = mount(battle, 0, -v * 0.2, 0.3, v);
      // (his id: the side he falls to from a blow from behind, how he lies;
      // the horse's stride as he dies, whatever the shared stream drew for
      // its looks: three.js draws it for each new geometry's id)
      a.id = id;
      if (a.horse.rig.skinned) a.horse.rig.cycle = 0;
      else a.horse.phase = 0;
      a.pos.y = h(a.pos.x, a.pos.z);
      ride(battle, a, v);
      const fx = Math.sin(0.3);
      const fz = Math.cos(0.3);
      const way = { behind: [-fx, -fz], right: [-fz, fx] }[from];
      const k = foe(battle, a, way);
      k.id = id + 1000;
      const horse = a.horse;
      const pairs = pairGaps(legsOf(a), horsePartsPosed(horse));
      a.die(k, 'cut');
      const p = a.fallPlan;
      const name = `${standard ? 'medium' : 'lowest'} ${v} m/s from ${from}`;
      const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
      follow(battle, a, Math.ceil(p.air / DT), (f, t) => {
        if (t <= p.air) horseRule(pairs, pairGaps(legsOf(a), horsePartsPosed(horse)), t, rule);
      });
      assert.ok(rule.into <= 0, `${name}: a leg into the horse by ${rule.into}`);
      assert.ok(rule.deeper <= 0 && rule.late <= 0, `${name}: a leg deeper in it by ${rule.deeper}, still in it after 0.15 s by ${rule.late}`);
      battle.scene.remove(a.rig.root);
    });
  }
});

test('his own fall time, and men on foot\'s 0.8 s as they were: fallT the sum of the steps over it, pos where the path ends', () => {
  seeded(46413, () => {
    const battle = stubBattle(false);
    const a = mount(battle, 0, 0, 0, 10);
    ride(battle, a, 10, 4);
    const m = new Agent(battle, { team: 0, x: 5, z: 5, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
    battle.agents.push(m);
    a.die(null, 'cut');
    m.die(null, 'cut');
    assert.equal(m.fallTime, 0.8);
    assert.ok(a.fallTime > 0.8 && a.fallTime <= 1.5 && a.fallTime === a.fallPlan.time);
    let t = 0;
    let want = 0;
    for (let i = 0; i < 120; i++) {
      const dt = i % 3 ? 1 / 60 : 1 / 45;
      a.integrate(dt);
      m.integrate(dt);
      t += dt;
      want = Math.min(1, want + dt / 0.8);
      assert.ok(Object.is(m.fallT, want), 'a man on foot\'s fallT as before');
      if (t < a.fallPlan.time) {
        assert.ok(Math.abs(a.fallT - t / a.fallPlan.time) < 1e-12);
        const g = groundAt(a.fallPlan, t, { x: 0, z: 0 });
        assert.ok(a.pos.x === g.x && a.pos.z === g.z);
      } else assert.ok(a.fallT === 1 && a.pos.x === a.fallPlan.ex && a.pos.z === a.fallPlan.ez && !a.fallPlan.on);
    }
  });
});

test('his horse killed under him and he of the 5 hit points it takes (step 5): thrown, alive until he lands, then dead of them there, falling on from the same arc (root <= 3 cm, <= 3° in the frame he dies), lying off his horse as it lies; the instruments\' wrappers of die keep it so', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  for (const standard of [true, false]) {
    seeded(46414, () => {
      for (const v of [4, 12]) {
        const battle = stubBattle(standard);
        const a = mount(battle, 0, 0, 1.1, v);
        ride(battle, a, v);
        a.hp = 3;
        // (a wrapper as benchmodes.js puts on die: two arguments)
        const die = Agent.prototype.die;
        a.die = function (killer, dtype) {
          return die.call(this, killer, dtype);
        };
        a.killHorse(null);
        const h = battle.deadHorses[0];
        const tp = a.throwPlan;
        assert.ok(a.alive && a.action.s === 'thrown', `${v}: thrown, not dead at once`);
        assert.equal(tp.n, h.fallDir);
        assert.ok(a.yaw === h.yaw);
        const frames = [];
        let diedAt = -1;
        follow(battle, a, Math.ceil(2 / DT), (f, t) => {
          if (!a.alive && diedAt < 0) diedAt = f;
          frames.push({ t, alive: a.alive, root: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone() });
        });
        delete a.die;
        assert.ok(!a.alive && diedAt > 1, `${v}: dead of the fall`);
        assert.ok(Math.abs(frames[diedAt].t - tp.tl) <= DT + 1e-9, `${v}: dead at ${frames[diedAt].t}, landing ${tp.tl}`);
        const p = a.fallPlan;
        assert.ok(p.kind > 0 && p.thrown === 1 && p.dead === 1, 'from the throw');
        const [f0, f1, f2] = [frames[diedAt - 2], frames[diedAt - 1], frames[diedAt]];
        const guess = f1.root.clone().multiplyScalar(2).sub(f0.root);
        assert.ok(f2.root.distanceTo(guess) <= 0.03, `${standard} ${v}: the root jumped ${f2.root.distanceTo(guess)}`);
        const turn = (f2.q.angleTo(f1.q) - f1.q.angleTo(f0.q)) * (180 / Math.PI);
        assert.ok(turn <= 3, `${standard} ${v}: the root turned ${turn}° more`);
        for (let k = 0; k < 8; k++) assert.ok(!inDeadHorse(h, p.ex + Math.sin(k) * 0.8, p.ez + Math.cos(k) * 0.8, 0), 'lies on his horse');
      }
    });
  }
});

test('his things fly with him and lie by him: in the air no farther than 1.5 m from his pelvis, at the end no farther than 1 m from his body, never on a dead horse lying there, done by his own fall time; on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  for (const standard of [true, false]) {
    seeded(46417, () => {
      for (const [v, from, dead] of [[0, 'left', false], [6, 'behind', true], [13, 'ahead', false], [10, 'right', true]]) {
        const battle = stubBattle(standard);
        const a = mount(battle, 0, 0, 0.6, v);
        ride(battle, a, v);
        const fx = Math.sin(0.6);
        const fz = Math.cos(0.6);
        const way = { ahead: [fx, fz], behind: [-fx, -fz], left: [fz, -fx], right: [-fz, fx] }[from];
        a.id = 4170 + v;
        const k = foe(battle, a, way);
        // (a dead horse lying where his first thing would fall without it,
        // just over it, out from his body: put there after he died, so his
        // path is as it was; seen first in a run without it)
        if (dead) {
          const keep = Math.random;
          const twin = stubBattle(standard);
          Math.random = mulberry32(4171);
          const b = mount(twin, 0, 0, 0.6, v);
          b.id = a.id;
          ride(twin, b, v);
          b.die(foe(twin, b, way), 'cut');
          follow(twin, b, 2);
          Math.random = keep;
          const item = b.drops.list[0].c1;
          const pelvis = b.lie.ride.p1;
          const dx = item.x - pelvis.x;
          const dz = item.z - pelvis.z;
          const l = Math.hypot(dx, dz);
          const yaw = Math.atan2(-dz / l, dx / l);
          // (its body's middle, falls.js inDeadHorse: 0.65 m across from
          // its place to the side away from its fall, 0.1 m back)
          const cx = item.x + (dx / l) * 0.75;
          const cz = item.z + (dz / l) * 0.75;
          const across = 0.65;
          const along = -0.1;
          battle.deadHorses.push({ pos: new THREE.Vector3(cx - across * Math.cos(yaw) - along * Math.sin(yaw), 0, cz + across * Math.sin(yaw) - along * Math.cos(yaw)), yaw, fallDir: -1, alive: false, fallT: 1, rig: { skinned: false } });
          assert.ok(inDeadHorse(battle.deadHorses[0], item.x, item.z, 0), 'the twin\'s thing on it');
        }
        a.die(k, 'cut');
        const p = a.fallPlan;
        const name = `${standard ? 'medium' : 'lowest'} ${v} m/s from ${from}${dead ? ' by a dead horse' : ''}`;
        const centre = (d) => d.centre.clone().applyQuaternion(d.h.quaternion).add(d.h.position);
        let fly = 0;
        follow(battle, a, Math.ceil(p.time / DT) + 3, () => {
          if (!a.drops) return;
          for (const d of a.drops.list) fly = Math.max(fly, centre(d).distanceTo(pointOf(a, 'pelvis')));
        });
        assert.ok(a.drops && a.drops.list.length >= 2, `${name}: his things let go`);
        assert.ok(fly <= 1.5, `${name}: a thing ${fly} m from his pelvis in the air`);
        const limbs = limbsOf(a);
        for (const d of a.drops.list) {
          assert.ok(d.t === 1 && d.end, `${name}: still falling at the end`);
          const c = centre(d);
          const near = Math.min(...limbs.map((l) => {
            const b = l.b.clone().sub(l.a).setY(0);
            const r = c.clone().sub(l.a).setY(0);
            const k = b.lengthSq() > 1e-9 ? Math.max(0, Math.min(1, r.dot(b) / b.lengthSq())) : 0;
            return r.distanceTo(b.multiplyScalar(k));
          }));
          assert.ok(near <= 1, `${name}: a thing ${near} m from his body`);
          for (const h of battle.deadHorses) assert.ok(!inDeadHorse(h, c.x, c.z, 0), `${name}: a thing on the dead horse`);
          assert.ok(c.y >= battle.terrain.heightAt(c.x, c.z), `${name}: a thing in the ground`);
        }
        battle.scene.remove(a.rig.root);
      }
    });
  }
});

test('the bench army\'s riders (a knight with his lance and shield, a horse archer with his bow and shield) killed at a gallop: his arms kept out of the horse running on from under him (a part apart from it in the saddle never in it), and the things he let fall never deeper in it than as he let go of them; and so for the sword and shield at any speed; on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const KNIGHT = { weapons: ['lance', 'sword_fine'], shield: 'shield_heater', armor: 'plate', helmet: null, horse: 'destrier' };
  const ARCHER = { weapons: ['bow_short', 'sabre'], shield: 'shield_steppe', armor: 'lamellar', helmet: null, horse: 'steppe_horse' };
  const SWORD = undefined;
  const segGap = (q, c) => {
    const ab = c.b.clone().sub(c.a);
    const k = Math.max(0, Math.min(1, q.clone().sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
    return q.distanceTo(c.a.clone().addScaledVector(ab, k)) - c.r;
  };
  for (const standard of [true, false]) {
    seeded(46423, () => {
      for (const [loadout, v, from] of [[KNIGHT, 13, 'ahead'], [KNIGHT, 11, 'behind'], [ARCHER, 12, 'left'], [ARCHER, 14, 'ahead'], [SWORD, 0, 'left'], [SWORD, 4, 'right'], [SWORD, 8, 'ahead'], [SWORD, 13, 'behind']]) {
        const battle = stubBattle(standard);
        const a = mount(battle, 0, 0, 0.9, v, 1, loadout);
        a.id = 4230 + v;
        ride(battle, a, v);
        const fx = Math.sin(0.9);
        const fz = Math.cos(0.9);
        const way = { ahead: [fx, fz], behind: [-fx, -fz], left: [fz, -fx], right: [-fz, fx] }[from];
        const k = foe(battle, a, way);
        const h = a.horse;
        const pairs = pairGaps(limbsOf(a), horsePartsPosed(h));
        a.die(k, 'cut');
        const p = a.fallPlan;
        const name = `${standard ? 'medium' : 'lowest'} ${loadout ? loadout.weapons[0] : 'sword'} ${v} m/s from ${from}`;
        const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
        const centre = (d) => d.centre.clone().applyQuaternion(d.h.quaternion).add(d.h.position);
        let start = null;
        let deeper = -Infinity;
        follow(battle, a, Math.ceil(p.time / DT) + 2, (f, t) => {
          const parts = horsePartsPosed(h);
          if (t <= p.air) horseRule(pairs, pairGaps(limbsOf(a), parts), t, rule);
          const gaps = a.drops.list.map((d) => parts.map((c) => segGap(centre(d), c)));
          if (!start) start = gaps;
          else for (let i = 0; i < gaps.length; i++) for (let j = 0; j < gaps[i].length; j++) deeper = Math.max(deeper, Math.min(0, start[i][j]) - gaps[i][j]);
        });
        assert.ok(rule.into <= 0, `${name}: into the horse by ${rule.into}`);
        assert.ok(deeper <= 0.005, `${name}: a thing ${deeper} m deeper in the horse than as he let go`);
        battle.scene.remove(a.rig.root);
      }
    });
  }
});

// The legs of a horse as they are posed (the realistic horse's bones: each
// from its elbow or stifle to its knee or hock and on to the hoof; the
// procedural horse's as models.js horseLegGeo shapes them), as capsules.
function horseLegs(h) {
  const rig = h.rig;
  rig.root.updateMatrixWorld(true);
  const out = [];
  const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  if (rig.skinned) {
    for (const n of ['front_l', 'front_r', 'hind_l', 'hind_r']) {
      const knee = v().setFromMatrixPosition(rig.bones[`${n}_3`].matrixWorld);
      out.push({ a: v().setFromMatrixPosition(rig.bones[`${n}_2`].matrixWorld), b: knee, r: 0.07 });
      out.push({ a: knee, b: v(0, 1, 0).transformDirection(rig.bones[`${n}_3`].matrixWorld).multiplyScalar(0.48).add(knee), r: 0.06 });
    }
  } else {
    rig.legs.forEach((l, i) => {
      const [up, low] = i < 2 ? [[[0, 0.05, 0.02], [0, -0.5, 0], 0.09], [[0, -0.5, 0], [0, -1.05, 0.03], 0.05]] : [[[0, 0.05, -0.02], [0, -0.48, -0.1], 0.1], [[0, -0.48, -0.1], [0, -1.05, 0], 0.06]];
      for (const [a, b, r] of [up, low]) out.push({ a: v(...a).applyMatrix4(l.matrixWorld), b: v(...b).applyMatrix4(l.matrixWorld), r });
    });
  }
  return out;
}

test('the long things he lets fall (a lance, a bow, a sword over 1 m) keep their whole length out of the horse he fell from, its body and its legs, no deeper in it than as he let go (477865f kept only their middles out: a lance through its hind legs); on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const KNIGHT = { weapons: ['lance', 'sword_fine'], shield: 'shield_heater', armor: 'plate', helmet: null, horse: 'destrier' };
  const ARCHER = { weapons: ['bow_short', 'sabre'], shield: 'shield_steppe', armor: 'lamellar', helmet: null, horse: 'steppe_horse' };
  const SWORD = undefined;
  // (a thing's length: its box's longest side through its centre)
  const lengthOf = (d) => {
    const size = d.box.getSize(new THREE.Vector3());
    const k = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
    if (size[k] <= 1) return null;
    const half = new THREE.Vector3().setComponent('xyz'.indexOf(k), size[k] / 2);
    const at = (q) => q.applyQuaternion(d.h.quaternion).add(d.h.position);
    return { a: at(d.centre.clone().sub(half)), b: at(d.centre.clone().add(half)), r: 0.02 };
  };
  for (const standard of [true, false]) {
    seeded(46424, () => {
      for (const [loadout, v, from] of [[KNIGHT, 11, 'left'], [KNIGHT, 13, 'ahead'], [ARCHER, 12, 'right'], [SWORD, 0, 'left'], [SWORD, 3, 'behind'], [SWORD, 6, 'right']]) {
        const battle = stubBattle(standard);
        const a = mount(battle, 0, 0, 0.9, v, 1, loadout);
        a.id = 4240 + v;
        ride(battle, a, v);
        const fx = Math.sin(0.9);
        const fz = Math.cos(0.9);
        const way = { ahead: [fx, fz], behind: [-fx, -fz], left: [fz, -fx], right: [-fz, fx] }[from];
        a.die(foe(battle, a, way), 'cut');
        const p = a.fallPlan;
        const h = a.horse || battle.looseHorses[0];
        const name = `${standard ? 'medium' : 'lowest'} ${loadout ? loadout.weapons[0] : 'sword'} ${v} m/s from ${from}`;
        let start = null;
        let deeper = -Infinity;
        let long = 0;
        follow(battle, a, Math.ceil(p.time / DT) + 2, () => {
          const parts = horsePartsPosed(h).concat(horseLegs(h));
          const gaps = a.drops.list.map(lengthOf).filter(Boolean).map((q) => parts.map((c) => segSeg(q.a, q.b, c.a, c.b).d - q.r - c.r));
          long = gaps.length;
          if (!start) start = gaps;
          else for (let i = 0; i < gaps.length; i++) for (let j = 0; j < gaps[i].length; j++) deeper = Math.max(deeper, Math.min(0, start[i][j]) - gaps[i][j]);
        });
        assert.ok(long > 0, `${name}: nothing long let fall`);
        assert.ok(deeper <= 0.01, `${name}: a long thing ${deeper} m deeper in the horse than as he let go`);
        battle.scene.remove(a.rig.root);
      }
    });
  }
});

test('the whole of every thing he lets fall, a shield\'s edges as well as a lance\'s length, no deeper in the horse he fell from (its body and its legs as they are posed) than as he let go, and none jumping (its middle no more than 0.35 m in a 60 Hz frame); blows from his left (the first part 2: his shield\'s edge 13 to 28 cm into the croup and barrel), behind and his right, on flat ground and a 13° slope; on both presets', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g = Math.tan((13 * Math.PI) / 180);
  const KNIGHT = { weapons: ['lance', 'sword_fine'], shield: 'shield_heater', armor: 'plate', helmet: null, horse: 'destrier' };
  const SWORD = undefined;
  // (a thing's box, its twelve edges, as it is drawn)
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const edgesOf = (d) => {
    const m = new THREE.Matrix4().compose(d.h.position, d.h.quaternion, d.h.scale);
    const { min, max } = d.box;
    const c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(m));
    return EDGES.map(([i, j]) => [c[i], c[j]]);
  };
  for (const [standard, loadout, v, from, slope] of [
    [true, SWORD, 6, 'left', false], [true, SWORD, 3, 'left', true], [true, KNIGHT, 12, 'behind', true], [true, KNIGHT, 9, 'right', false],
    [false, SWORD, 3, 'left', false], [false, KNIGHT, 9, 'left', true], [false, SWORD, 12, 'behind', true], [false, KNIGHT, 3, 'behind', false],
  ]) {
    seeded(46425, () => {
      const h = slope ? (x, z) => g * (x * Math.sin(0.4) + z * Math.cos(0.4)) : () => 0;
      const battle = stubBattle(standard, h);
      const a = mount(battle, 0, 0, 0.9, v, 1, loadout);
      // (his id and the horse's stride as he dies, whatever the shared
      // stream drew before: the legs' test)
      a.id = 4250 + v;
      if (a.horse.rig.skinned) a.horse.rig.cycle = 0;
      else a.horse.phase = 0;
      a.pos.y = h(a.pos.x, a.pos.z);
      ride(battle, a, v);
      const fx = Math.sin(0.9);
      const fz = Math.cos(0.9);
      const way = { behind: [-fx, -fz], left: [fz, -fx], right: [-fz, fx] }[from];
      const k = foe(battle, a, way);
      k.id = a.id + 1000;
      a.die(k, 'cut');
      const p = a.fallPlan;
      const horse = a.horse || battle.looseHorses[0];
      const name = `${standard ? 'medium' : 'lowest'} ${loadout ? 'lance and shield' : 'sword and shield'} ${v} m/s from his ${from}${slope ? ' on the slope' : ''}`;
      let start = null;
      let deeper = -Infinity;
      let jump = 0;
      let was = null;
      follow(battle, a, Math.ceil(p.time / DT) + 2, () => {
        const parts = horsePartsPosed(horse).concat(horseLegs(horse));
        const list = a.drops.list;
        const gaps = list.map((d) => parts.map((c) => Math.min(...edgesOf(d).map(([q0, q1]) => segSeg(q0, q1, c.a, c.b).d)) - c.r));
        const at = list.map((d) => d.centre.clone().applyQuaternion(d.h.quaternion).add(d.h.position));
        if (was) for (let i = 0; i < at.length; i++) jump = Math.max(jump, at[i].distanceTo(was[i]));
        was = at;
        if (!start) start = gaps;
        else for (let i = 0; i < gaps.length; i++) for (let j = 0; j < gaps[i].length; j++) deeper = Math.max(deeper, Math.min(0, start[i][j]) - gaps[i][j]);
      });
      assert.ok(a.drops.list.length >= 2, `${name}: ${a.drops.list.length} things let fall`);
      assert.ok(deeper <= 0.01, `${name}: a thing ${deeper} m deeper in the horse than as he let go`);
      assert.ok(jump <= 0.35, `${name}: a thing's middle ${jump} m in a frame`);
      battle.scene.remove(a.rig.root);
    });
  }
});

test('an archer on foot killed between shots falls from the way he is drawn (side-on while he holds his stance, STANCE_HOLD) as on 3687d16, the simulation stepped and posed; once it has eased off, from straight ahead', () => {
  seeded(46427, () => {
    const steps = (a, s, dur, n) => {
      if (s) a.setAction(s, dur);
      for (let i = 0; i < n; i++) {
        a.updateAction(DT);
        a.animate(DT);
      }
    };
    // [what he did, the drawn turn and the heading he lies in (3687d16), for a
    // blow from his left]
    for (const [label, go, drawn, head] of [
      ['idle 0.5 s after a shot', (a) => { steps(a, 'draw', 0.8, 48); steps(a, 'recover', 0.4, 24); steps(a, null, 0, 30); }, -0.95, 1.571],
      ['idle 1.3 s after a shot', (a) => { steps(a, 'draw', 0.8, 48); steps(a, 'recover', 0.4, 24); steps(a, null, 0, 78); }, -0.95, 1.571],
      ['half way into a draw', (a) => { steps(a, 'draw', 0.8, 12); }, -0.475, 1.967],
      ['idle 2.5 s after a shot', (a) => { steps(a, 'draw', 0.8, 48); steps(a, 'recover', 0.4, 24); steps(a, null, 0, 150); }, 0, 0.7],
    ]) {
      const battle = stubBattle(false);
      battle.resolveMelee = () => {};
      const a = new Agent(battle, { team: 0, x: 0, z: 0, yaw: 0, loadout: { weapons: ['bow_short'], shield: null, armor: 'padded', helmet: null } });
      a.id = 4242;
      a.aimYaw = 0;
      battle.scene.add(a.rig.root);
      const k = new Agent(battle, { team: 1, x: -1.5, z: 0, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
      go(a);
      assert.ok(Math.abs(a.bodyYaw - drawn) < 2e-3, `${label}: drawn at ${a.bodyYaw}`);
      a.die(k, 'cut');
      assert.ok(Math.abs(a.yaw - a.bodyYaw) < 2e-3, `${label}: falls from ${a.yaw}, drawn at ${a.bodyYaw}`);
      assert.ok(Math.abs(Math.atan2(a.lie.dx, a.lie.dz) - head) < 2e-3, `${label}: lies to ${Math.atan2(a.lie.dx, a.lie.dz)}`);
      battle.scene.remove(a.rig.root);
    }
  });
});

test('the procedural rider (the lowest preset) at 0, 5, 10 and 14 m/s and killed with his horse, on flat ground and a 13° slope: legs no more than 0.28 rad in a 30 Hz frame, root as in the saddle (<= 3 cm), feet out of the stirrups, nothing under the ground (hands 5 cm), lying by the rule of 4.5 on the slope', () => {
  const tan13 = Math.tan((13 * Math.PI) / 180);
  for (const slope of [0, 1]) {
    seeded(46418 + slope, () => {
      for (const [v, horse] of [[0, false], [5, false], [10, false], [14, false], [12, true]]) {
        const battle = stubBattle(false, slope ? (x, z) => tan13 * (0.6 * x + 0.8 * z) : () => 0);
        const a = mount(battle, 0, 0, 2.2, v);
        a.pos.y = battle.terrain.heightAt(0, 0);
        ride(battle, a, v);
        const pre = a.rig.root.position.clone();
        let legs = [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
        const feet = ['foot_l', 'foot_r'].map((n) => pointOf(a, n));
        if (horse) {
          // (thrown, dead of the 5 hit points as he lands, step 5: followed
          // until he lies)
          a.hp = 3;
          a.killHorse(null);
        } else a.die(foe(battle, a, [1, 0]), 'cut');
        const p = a.fallPlan;
        const name = `${slope ? '13°' : 'flat'} ${v} m/s${horse ? ' with his horse' : ''}`;
        const roots = [];
        follow(battle, a, horse ? Math.ceil(2 / DT) : Math.ceil(p.time / DT) + 3, (f, t) => {
          roots.push(a.rig.root.position.clone());
          if (f % 2 === 1) {
            const now = [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
            for (let i = 0; i < 2; i++) assert.ok(now[i].angleTo(legs[i]) <= 0.28, `${name}: a leg turned ${now[i].angleTo(legs[i])} at ${t}`);
            legs = now;
          }
          if (f === 5) for (let i = 0; i < 2; i++) assert.ok(pointOf(a, i ? 'foot_r' : 'foot_l').distanceTo(feet[i]) >= 0.15, `${name}: a foot held where it was`);
          for (const [n, most] of [['head', 0.03], ['pelvis', 0.03], ['hand_l', 0.05], ['hand_r', 0.05], ['foot_l', 0.03], ['foot_r', 0.03]]) {
            const at = pointOf(a, n);
            assert.ok(at.y >= battle.terrain.heightAt(at.x, at.z) - most, `${name}: ${n} under the ground at ${t}`);
          }
        });
        const v0 = roots[1].clone().sub(roots[0]);
        assert.ok(roots[0].clone().sub(v0).distanceTo(pre) <= 0.03, `${name}: the root jumped`);
        if (slope) {
          for (const n of ['head', 'pelvis', 'hand_l', 'hand_r', 'foot_l', 'foot_r']) {
            const at = pointOf(a, n);
            const over = at.y - battle.terrain.heightAt(at.x, at.z);
            assert.ok(over >= (n.startsWith('hand') ? -0.05 : -0.03) && over <= 0.3, `${name}: ${n} lies ${over} m over the slope`);
          }
        }
        battle.scene.remove(a.rig.root);
      }
    });
  }
});

test('thrown up over the back of the horse that runs on (a pose: the path stays as planned): not when it is slow, dead, or he leaves it from behind; more the faster it runs on from under him, and for a hand hanging over its croup; up at once, eased back to the path by the end of LIFT[0] s', () => {
  const at = (r) => plan(r);
  // (his pelvis, a ball of 0.22 m kept out of every part of its back)
  const pelvis = [0, 0, 0, 0.22, 0xff];
  for (const [v, from] of [[0, 'left'], [2, 'behind']]) assert.ok(overHorse(at(rider(v, from)), flat, HORSE_BACK, pelvis, 0, 0, 0) < 0.3, `${v} ${from}`);
  const fast = overHorse(at(rider(14, 'ahead')), flat, HORSE_BACK, pelvis, 0, 0, 0);
  const mid = overHorse(at(rider(8, 'ahead')), flat, HORSE_BACK, pelvis, 0, 0, 0);
  assert.ok(fast > mid && fast > 0.5 && fast <= LIFT[2], `lift ${mid}, ${fast}`);
  const dead = planSaddleFall(fallPlan(), { ...rider(12, 'left'), dead: true, fallDir: 1, horse: null }, flat, world());
  assert.equal(overHorse(dead, flat, HORSE_BACK, pelvis, 0, 0, 0), 0);
  // a hand hanging to the horse's side of him, low over its back: more,
  // and only for the parts it is let keep out of (its mask)
  {
    const q = at(rider(11, 'right'));
    const near = -q.side * 0.25;
    const hand = [...pelvis, near, -0.3, 0.1, 0.06, 0xff];
    const withHand = overHorse(q, flat, HORSE_BACK, hand, 0, 0, 0);
    assert.ok(withHand > overHorse(q, flat, HORSE_BACK, pelvis, 0, 0, 0), `lift with a hand ${withHand}`);
    assert.equal(overHorse(q, flat, HORSE_BACK, [...pelvis, near, -0.3, 0.1, 0.06, 0], 0, 0, 0), overHorse(q, flat, HORSE_BACK, pelvis, 0, 0, 0));
  }
  // (its shape: up at the speed at once, no faster at first, back to the path)
  const p = at(rider(14, 'ahead'));
  const T = Math.min(LIFT[0], LIFT[3] * p.air);
  assert.equal(overLift(p, fast, 0), 0);
  assert.ok(Math.abs(overLift(p, fast, 1e-4) / 1e-4 - fast) < 1e-3);
  assert.equal(overLift(p, fast, T), 0);
  assert.ok(Math.abs(overLift(p, fast, T - 1e-4)) < 1e-6);
  let prev = 0;
  for (let t = 1 / 60; t < T; t += 1 / 60) {
    const now = overLift(p, fast, t);
    assert.ok(now >= 0 && Math.abs(now - prev) <= fast / 60 + 1e-9);
    prev = now;
  }
});

test('where he lands, more: off a horse killed under him to the side it does not fall to, with no room there over it past where it lies, never into a tree when a way clear of them is left; a slide off goes on along the way if that has more room; his head and feet as he lies clear of a tree by the end of his path', () => {
  // off a dead horse: never the side it falls to while the other has room
  // (one way tried there only)
  for (const fallDir of [1, -1]) {
    for (const v of [4, 9, 13]) {
      const h = { pos: new THREE.Vector3(), yaw: 0.4, fallDir, alive: false };
      const q = planSaddleFall(fallPlan(), { ...rider(v, 'left', 0.4), dead: true, fallDir, horse: h }, flat, world([], [h]));
      assert.equal(q.side, fallDir, `${v} m/s`);
    }
  }
  // off a dead horse with a tree and another dead horse on that side (the
  // sweep's case 214: tools/measure/saddle.mjs): over it, past where it
  // lies, clear of the tree; with trees there too, never into one where a
  // way clear of them is left
  const trunkRoom = (q, trees) => {
    // (his pelvis at the end, and his head and feet the way he lies)
    const hd = headOf(q);
    let room = Infinity;
    for (const o of trees) {
      room = Math.min(room, Math.hypot(q.ex - o.x, q.ez - o.z) - o.r - FALL.clear);
      room = Math.min(room, Math.hypot(q.ex + Math.sin(hd) * 0.75 - o.x, q.ez + Math.cos(hd) * 0.75 - o.z) - o.r - 0.2);
      room = Math.min(room, Math.hypot(q.ex - Math.sin(hd) * 0.85 - o.x, q.ez - Math.cos(hd) * 0.85 - o.z) - o.r - 0.25);
    }
    return room;
  };
  {
    const yaw = 2.94;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // (along the horse's way and to its left, m)
    const at = (al, le) => ({ x: fx * al + fz * le, z: fz * al - fx * le });
    const own = { pos: new THREE.Vector3(), yaw, fallDir: 1, alive: false };
    const other = { pos: new THREE.Vector3(at(-0.91, 1.77).x, 0, at(-0.91, 1.77).z), yaw: yaw + 1.15, fallDir: 1, alive: false };
    const trees = [{ ...at(1.03, 1.14), r: 0.29 }, { ...at(-1.74, 2.93), r: 0.34 }, { ...at(2.34, -2.52), r: 0.41 }];
    const q = planSaddleFall(fallPlan(), { x: 0, z: 0, yaw, speed: 13, id: 100214, fromX: at(0, 1.5).x, fromZ: at(0, 1.5).z, dead: true, fallDir: 1, horse: own }, flat, world(trees, [own, other]));
    assert.equal(q.kind, KIND.slide);
    assert.equal(q.side, -1, 'over the dead horse');
    assert.ok(q.u >= FALL.overDead[0] && q.aside <= FALL.aside[1] + 1e-9, `aside ${q.aside}`);
    assert.ok(trunkRoom(q, trees) >= 0, 'clear of the trees');
    for (const h of [own, other]) assert.ok(!inDeadHorse(h, q.ex, q.ez, FALL.lieClear), 'not on a dead horse');
  }
  // no room anywhere: off a dead horse, the side it does not fall to beside
  // a tree, or on another dead horse there, or over it into a row of trees:
  // the one clear of the trees (on the dead horse) over the one with more
  // room by a tree's side
  {
    const own = { pos: new THREE.Vector3(), yaw: 0, fallDir: 1, alive: false };
    const other = { pos: new THREE.Vector3(2.25, 0, -1.9), yaw: 0, fallDir: 1, alive: false };
    const trees = [{ x: 1.45, z: 0.55, r: 0.3 }, { x: 1.45, z: 1.55, r: 0.3 }, { x: 1.45, z: 2.85, r: 0.3 }, { x: 2.3, z: 0.6, r: 0.3 }];
    for (let z = -1.6; z <= 2.6; z += 0.6) trees.push({ x: -2.8, z, r: 0.3 });
    const q = planSaddleFall(fallPlan(), { x: 0, z: 0, yaw: 0, speed: 12, id: 77, fromX: -1.5, fromZ: 0, dead: true, fallDir: 1, horse: own }, flat, world(trees, [own, other]));
    assert.equal(q.kind, KIND.slide);
    assert.ok(trunkRoom(q, trees) >= 0, `into a tree by ${trunkRoom(q, trees)}`);
  }
  for (const fallDir of [1, -1]) {
    const h = { pos: new THREE.Vector3(), yaw: 0, fallDir, alive: false };
    const trees = [];
    for (let a = 0; a < 12; a++) for (const d of [1.2, 2.2, 3.4]) trees.push({ x: Math.sin(a * 0.52) * d, z: Math.cos(a * 0.52) * d, r: 0.3 });
    // (a gap where he would slide off to the side it does not fall to, for
    // a way clear of the trees)
    const open = trees.filter((o) => Math.hypot(o.x - 1.3 * fallDir, o.z) > 2.2);
    for (const list of [trees, open]) {
      const q = planSaddleFall(fallPlan(), { ...rider(12, 'left'), dead: true, fallDir, horse: h }, flat, world(list, [h]));
      if (list === trees) assert.equal(q.kind, KIND.slide);
      else assert.ok(trunkRoom(q, list) >= 0, `fallDir ${fallDir}: into a tree with a way clear of them left`);
    }
  }
  // a slide off, a tree where he would come down beside the horse: on
  // along its way instead
  {
    const trees = [];
    for (let a = 0; a < 16; a++) for (const d of [2.4, 3.2, 4.4, 5.6]) trees.push({ x: Math.sin(a * 0.3927) * d, z: Math.cos(a * 0.3927) * d, r: 0.3 });
    trees.push({ x: 1, z: 0, r: 0.3 }, { x: -1, z: 0, r: 0.3 });
    const q = plan(rider(10, 'left'), flat, world(trees));
    assert.equal(q.kind, KIND.slide);
    assert.ok(q.vf !== 0, 'slid off on along the way');
  }
  // a sapling where his feet would go (the other way from his head, headOf)
  // as he slides, his pelvis well clear of it: elsewhere
  {
    const free = plan(rider(12, 'behind'));
    const hd = headOf(free);
    const mid = groundAt(free, free.air + 0.15, { x: 0, z: 0 });
    const tree = { x: mid.x - Math.sin(hd) * 0.85, z: mid.z - Math.cos(hd) * 0.85, r: 0.12 };
    assert.ok(Math.hypot(free.ex - tree.x, free.ez - tree.z) > 0.75 + 0.12 + FALL.lieClear + 0.1, 'the sapling clear of where he lies');
    const q = plan(rider(12, 'behind'), flat, world([tree]));
    assert.ok(q.side !== free.side || q.vf !== free.vf, 'slides with his feet through it');
  }
});

test('on a slope with nothing in the way he keeps his speed: a 13° plane, every way up, down and across it, 0-14 m/s, the blow from ahead, the side and behind: the path at min(f v, 6) on either side, or shorter only where that would break FALL\'s limits (going down it), never slid off', () => {
  const g = Math.tan((13 * Math.PI) / 180);
  const slope = ground((x) => g * x);
  for (let h = 0; h < 24; h++) {
    const yaw = (h * 15 * Math.PI) / 180;
    for (let v = 0; v <= 14; v += 1) {
      for (const from of ['ahead', 'left', 'behind']) {
        const r = rider(v, from, yaw, 1000 + h * 45 + v * 3);
        const p = plan(r, slope);
        const name = `heading ${h * 15}° ${v} m/s from ${from}: kind ${p.kind} vf ${p.vf} of ${p.vf0}`;
        assert.notEqual(p.kind, KIND.slide, name);
        if (p.kind === KIND.shorter) {
          // (the path at full speed breaks the limits)
          const full = fallPlan();
          Object.assign(full, p);
          shape(full, p.vf0, p.u0, p.n);
          finish(full, slope);
          const within = full.along <= FALL.along + 1e-9 && full.aside <= FALL.aside[1] + 1e-9 && full.time <= FALL.most + 1e-9;
          assert.ok(!within, name);
        } else assert.ok(Math.abs(p.vf - p.vf0) < 1e-9, name);
      }
    }
  }
  // a horse standing still facing straight up it: he lands to the side as on
  // level ground, not slid off where he sat
  const up = plan(rider(0, 'left', Math.PI / 2, 7), slope);
  assert.equal(up.kind, KIND.away);
  assert.ok(up.aside > 1.5, `aside ${up.aside}`);
});

// a body lying (Agent.lieAt as Agent.lieSketch makes it: six points along
// his trunk, his pelvis the third, then his wrists and ankles), its pelvis
// at (x, z), its head along (dx, dz)
function lying(x, z, dx, dz) {
  const pts = [];
  for (const y of [0.35, 0.65, 0.95, 1.2, 1.45, 1.65]) pts.push(x + dx * (y - 0.95) * 1.8, z + dz * (y - 0.95) * 1.8);
  for (const [w, y] of [[0.6, 1.3], [-0.5, 1.1], [0.25, 0.1], [-0.25, 0.1]]) pts.push(x + dx * (y - 0.95) * 1.8 - dz * w, z + dz * (y - 0.95) * 1.8 + dx * w);
  return { lieAt: Float64Array.from(pts), disposed: false };
}

test('he does not land on the bodies lying there: a body where he would lie, he lands elsewhere (the other side, or shorter), his body as it lies FALL.lieClear off theirs; bodies put away (disposed) or elsewhere change nothing', () => {
  for (const [v, from] of [[0, 'left'], [6, 'right'], [12, 'behind'], [9, 'ahead']]) {
    const r = rider(v, from, 0.8, 23);
    const free = plan(r);
    const hd = headOf(free);
    const body = lying(free.ex, free.ez, Math.sin(hd + 0.4), Math.cos(hd + 0.4));
    const w = { ...world(), corpses: [body] };
    const q = plan(r, flat, w);
    const name = `${v} m/s from ${from}`;
    assert.ok(q.kind !== free.kind || q.side !== free.side || q.vf !== free.vf, `${name}: on the body`);
    // (his body as it lies: head, chest, pelvis, knees, feet along headOf)
    const qd = headOf(q);
    for (const a of [0.75, 0.4, 0, -0.45, -0.85]) {
      const x = q.ex + Math.sin(qd) * a;
      const z = q.ez + Math.cos(qd) * a;
      for (let j = 0; j < body.lieAt.length; j += 2) assert.ok(Math.hypot(x - body.lieAt[j], z - body.lieAt[j + 1]) >= FALL.lieClear - 1e-9, `${name}: lies on the body`);
    }
    // (put away, or far off: as if it were not there)
    const gone = plan(r, flat, { ...world(), corpses: [{ ...body, disposed: true }, lying(free.ex + 30, free.ez, 1, 0)] });
    assert.ok(gone.ex === free.ex && gone.ez === free.ez && gone.kind === free.kind);
  }
});

test('the landing search looks only at the trees and rocks near each path tried (a matter of speed): the same plans with all of them looked at, on seeded ground with trees, rocks, dead horses and bodies lying', () => {
  const rnd = mulberry32(46455);
  const bumpy = ground((x, z) => 1.5 * Math.sin(x * 0.21) * Math.cos(z * 0.17) + 0.3 * Math.sin(x * 0.9 + z * 0.5));
  const cases = [];
  for (let i = 0; i < 160; i++) {
    const obstacles = [];
    const n = 2 + Math.floor(rnd() * 8);
    for (let k = 0; k < n; k++) {
      const rock = rnd() < 0.25;
      const r = rock ? 0.6 + rnd() * 0.6 : 0.25 + rnd() * 0.25;
      const d = r + 0.8 + rnd() * 5;
      const a = rnd() * 2 * Math.PI;
      obstacles.push({ x: Math.sin(a) * d, z: Math.cos(a) * d, r });
    }
    const dead = [];
    if (i % 3 === 0) dead.push({ pos: new THREE.Vector3(Math.sin(rnd() * 6.3) * 2.5, 0, Math.cos(rnd() * 6.3) * 2.5), yaw: rnd() * 6.3, fallDir: rnd() < 0.5 ? 1 : -1, alive: false });
    const corpses = [];
    if (i % 4 === 1) for (let k = 0; k < 3; k++) corpses.push(lying(Math.sin(rnd() * 6.3) * 3, Math.cos(rnd() * 6.3) * 3, Math.sin(k), Math.cos(k)));
    const own = i % 5 === 2 ? { pos: new THREE.Vector3(), yaw: 0.3, fallDir: 1, alive: false } : null;
    if (own) dead.push(own);
    const r = { ...rider((i * 7.31) % 14, ['ahead', 'left', 'behind', 'right'][i % 4], rnd() * 6.3, 500 + i), ...(own ? { yaw: 0.3, dead: true, fallDir: 1, horse: own } : {}) };
    cases.push({ r, w: { ...world(obstacles, dead), corpses } });
  }
  const run = () => cases.map((c) => {
    const p = plan(c.r, bumpy, c.w);
    return [p.kind, p.side, p.vf, p.u, p.ex, p.ez, p.time].join(' ');
  });
  const near = run();
  SEARCH.prefilter = false;
  let all;
  try {
    all = run();
  } finally {
    SEARCH.prefilter = true;
  }
  assert.deepEqual(near, all);
  // (and enough of them shortened or slid off for it to count)
  assert.ok(near.filter((x) => x[0] !== '1').length > 30, 'a search worth checking');
});

test('a rider lying on his side lies on the side he fell to', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  seeded(46419, () => {
    let sides = 0;
    for (let id = 1; id < 60 && sides < 4; id++) {
      const battle = stubBattle(false);
      const a = mount(battle, 0, 0, 0, 6);
      a.id = id;
      ride(battle, a, 6, 2);
      a.die(foe(battle, a, [id % 2 ? 1 : -1, 0]), 'cut');
      if (!Array.isArray(LIE_OF[a.lie.variant])) continue;
      sides++;
      assert.equal(a.lie.mirror, -a.fallPlan.side, `id ${id}`);
    }
    assert.ok(sides >= 2);
  });
});

// A battle scripted for the determinism of where the dead lie: riders at
// 0-14 m/s near each other and a tree, men on foot turning every step and an
// archer drawing, killed at fixed steps; dead horses among them. Run with
// the bodies posed every `pace` steps (0: never) and `perFrame` steps a
// frame; returns each corpse's pos (all of it, every step), fall time, path
// end and lieAt.
function scripted(standard, pace, perFrame = 1) {
  return seeded(46415, () => {
    const battle = stubBattle(standard, (x, z) => 0.08 * x + 0.03 * Math.sin(z), [{ x: 6, z: 9, r: 0.4 }]);
    const riders = [];
    for (let i = 0; i < 8; i++) {
      const a = mount(battle, (i % 4) * 2.2, Math.floor(i / 4) * 3, 0.2 * i, (i * 1.9) % 14, i + 1);
      a.id = 900 + i;
      riders.push(a);
    }
    const foot = [];
    for (let i = 0; i < 5; i++) {
      const m = new Agent(battle, { team: 0, x: 2 + i, z: 6 + (i % 2), yaw: i, loadout: { weapons: [i === 4 ? 'bow_short' : 'sword_fine'], shield: null, armor: i % 2 ? 'mail' : 'padded', helmet: null }, stature: stature(20 + i) });
      m.id = 950 + i;
      battle.agents.push(m);
      battle.scene.add(m.rig.root);
      foot.push(m);
    }
    const killer = new Agent(battle, { team: 1, x: 3, z: 3, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
    // (posed once, in every run: what the first pose makes (three.js
    // objects, each drawing its id from Math.random) made before the battle
    // runs, as the game's first frames do)
    for (const x of [...battle.agents, killer]) {
      if (x.body) x.body.frameNo = 0;
      x.animate(DT);
    }
    // (the battle's own stream from here: what the soldiers drew as they
    // were made depends on what earlier runs in this process made and keep)
    Math.random = mulberry32(46416);
    const trace = [];
    let since = 0;
    for (let s = 0; s < 150; s++) {
      // (the men on foot turning every step, the archer drawing)
      for (const m of foot) if (m.alive) m.faceYaw = m.yaw + 1;
      if (s === 3) foot[4].setAction('draw', 1);
      for (const a of riders) if (a.alive && a.horse) a.horse.speed = a.ride.throttle ? (a.id % 14) + 0.5 : 0;
      battle.time += DT;
      for (const x of battle.agents) x.integrate(DT);
      battle.updateHorses(DT);
      if (s % 12 === 5 && s < 100) {
        const i = (s - 5) / 12;
        const a = riders[i % 8];
        if (i === 3) {
          a.hp = 3;
          a.killHorse(killer);
        } else a.die(i % 2 ? killer : null, 'cut');
        if (i < 5 && foot[i].alive) foot[i].die(killer, 'cut');
      }
      since++;
      if (pace && since >= pace * perFrame) {
        for (const x of battle.agents) {
          if (x.body) x.body.frameNo = 0;
          if (x.alive || !x.settled) x.animate(since * DT);
        }
        since = 0;
      }
      trace.push(battle.corpses.map((c) => [c.id, c.pos.x, c.pos.y, c.pos.z]));
    }
    return { trace, corpses: battle.corpses.map((c) => ({ id: c.id, fallTime: c.fallTime, E: [c.fallPlan.ex, c.fallPlan.ez, c.fallPlan.kind], lieAt: Array.from(c.lieAt), yaw: c.yaw })) };
  });
}

test('where the dead lie, the same whatever is posed (every frame, every 4th, never), on either preset and at two steps a frame: each corpse\'s pos every step, fall time, path\'s end and lieAt, to the bit', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const ref = scripted(true, 1);
  assert.ok(ref.corpses.length >= 12, `${ref.corpses.length} dead`);
  assert.ok(ref.corpses.filter((c) => c.E[2] > 0).length >= 7, 'riders');
  for (const [standard, pace, perFrame] of [[true, 4, 1], [true, 0, 1], [true, 1, 2], [false, 1, 1], [false, 0, 1], [false, 4, 1]]) {
    const run = scripted(standard, pace, perFrame);
    const name = `${standard ? 'medium' : 'lowest'}, posed every ${pace} x ${perFrame} steps`;
    assert.equal(run.trace.length, ref.trace.length);
    for (let s = 0; s < ref.trace.length; s++) {
      const a = run.trace[s];
      const b = ref.trace[s];
      assert.equal(a.length, b.length, `${name}, step ${s}`);
      for (let i = 0; i < a.length; i++) for (let j = 0; j < 4; j++) assert.ok(Object.is(a[i][j], b[i][j]), `${name}, step ${s}: corpse ${a[i][0]} pos ${j}: ${a[i][j]} vs ${b[i][j]}`);
    }
    for (let i = 0; i < ref.corpses.length; i++) {
      const a = run.corpses[i];
      const b = ref.corpses[i];
      assert.ok(Object.is(a.fallTime, b.fallTime) && a.E.every((x, j) => Object.is(x, b.E[j])), `${name}: corpse ${b.id}'s path`);
      assert.ok(a.lieAt.length === b.lieAt.length && a.lieAt.every((x, j) => Object.is(x, b.lieAt[j])), `${name}: corpse ${b.id}'s lieAt`);
    }
  }
});

// (his own way of standing set, not drawn: the clips' times and the walk's
// phase; the same in any run of the tests)
function steady(a) {
  a.walkPhase = 0;
  if (!a.body) return;
  const idle = a.body.actions.idle;
  a.body.idleTime = idle ? idle.clip.dur / 3 : 0;
  a.body.idleRate = 1;
  a.body.phase = 0;
  a.body.frameNo = 0;
}

// (recorded on 3687d16 by the same script: the root at frame 24 and a sum
// of every bone's (the procedural rig's parts') quaternion weighted by its
// index, at frames 0, 12 and 24 of the fall; the procedural sums without its
// neck, turned up out of the ground since (Agent.lowHead), recorded on
// 568b0b8, where the sums with it still held)
const FOOT_BEFORE = {
  medium: [[4242, 2360.804066628, 2270.595488216, 2374.518186787, [0, 0.197632046, 0.548717742]], [4243, 2360.536493734, 2238.857279092, 2326.423915245, [0.442916775, 0.139372954, 0.225430512]], [4244, 2298.400776178, 2295.8935985, 2377.924572284, [-0.443636321, 0.197673015, -0.322921004]]],
  lowest: [[4242, 27.542856147, 15.463987337, 5.27603387, [0, 0.197632046, 0.538019516]], [4243, 27.615226749, 29.882803149, 30.490839522, [0.433382438, 0.139372954, 0.220577838]], [4244, 24.38918138, 23.391942163, 19.788518157, [-0.434986844, 0.197673015, -0.316625087]]],
};

test('men on foot fall as they did before (3687d16): the same root and bones over the fall (the procedural neck apart: Agent.lowHead), on both presets, for a blow from ahead, the side and behind', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  for (const preset of ['medium', 'lowest']) {
    const want = FOOT_BEFORE[preset];
    for (const [id, dir, weapon, armor] of [[4242, 0, 'sword_arming', 'padded'], [4243, 1.3, 'axe_war', 'mail'], [4244, -2.2, 'spear', 'leather']]) {
      seeded(id, () => {
        const battle = stubBattle(preset === 'medium');
        battle.terrain.walkable = () => true;
        const a = new Agent(battle, { team: 0, x: 0, z: 0, yaw: 0.4, loadout: { weapons: [weapon], shield: null, armor, helmet: null }, stature: stature(3), appearance: { idle: 'idle2' } });
        a.id = id;
        steady(a);
        battle.scene.add(a.rig.root);
        const k = new Agent(battle, { team: 1, x: Math.sin(dir) * 1.5, z: Math.cos(dir) * 1.5, loadout: { weapons: ['sword_arming'], shield: null, armor: 'padded', helmet: null }, stature: stature(4) });
        for (let i = 0; i < 6; i++) {
          if (a.body) a.body.frameNo = 0;
          a.animate(1 / 30);
        }
        a.die(k, 'cut');
        const got = {};
        for (let f = 0; f <= 24; f++) {
          a.integrate(1 / 60);
          a.integrate(1 / 60);
          if (a.body) a.body.frameNo = 0;
          a.animate(1 / 30);
          if (f === 0 || f === 12 || f === 24) {
            let h = 0;
            // (the procedural neck apart: turned up to keep his head as
            // drawn out of the ground, Agent.lowHead)
            const qs = a.body ? Object.values(a.body.bones) : [a.rig.torso, a.rig.legL, a.rig.legR, a.rig.armL, a.rig.armR];
            qs.forEach((o, i) => {
              const q = o.quaternion;
              h += (i + 1) * (q.x * 1.1 + q.y * 1.3 + q.z * 1.7 + q.w * 1.9);
            });
            got[f] = h;
          }
        }
        const w = want.find((x) => x[0] === id);
        assert.ok(Math.abs(got[0] - w[1]) < 1e-6 && Math.abs(got[12] - w[2]) < 1e-6 && Math.abs(got[24] - w[3]) < 1e-6, `${preset} ${id}: ${got[0]}, ${got[12]}, ${got[24]} vs ${w.slice(1, 4)}`);
        const r = a.rig.root.position;
        assert.ok(Math.abs(r.x - w[4][0]) < 1e-6 && Math.abs(r.y - w[4][1]) < 1e-6 && Math.abs(r.z - w[4][2]) < 1e-6, `${preset} ${id}: root ${r.toArray()}`);
      });
    }
  }
});

// (his skull as gauge.js limbsOf has it: its capsule's lowest over the
// ground under either end, m)
function skullOver(a, h) {
  const s = limbsOf(a).find((l) => l.name === 'head');
  return Math.min(s.a.y - h(s.a.x, s.a.z), s.b.y - h(s.b.x, s.b.z)) - s.r;
}

test('a rider killed in the saddle who lies on his face: his skull (gauge.js limbsOf\'s capsule) never more than 6 cm under the ground as he rolls over onto it (600f13f: down to 18 cm, across his shoulder before his root has turned to lie), his trunk turned up from his waist for it (SkinnedHuman.trunkUp) straight again in the pose he lies in (the first that leaves him settled, the last the game makes of him: Battle.animateAgents); flat ground and a 13° slope up, down and across, the blow from behind and either side', { skip: !built && 'dist/characters.js not built' }, async () => {
  await loadRealistic();
  const g13 = Math.tan((13 * Math.PI) / 180);
  const grounds = [['flat', () => 0], ['up', (x, z) => g13 * z], ['down', (x, z) => -g13 * z], ['across', (x, z) => g13 * x]];
  seeded(46413, () => {
    for (const [gname, h] of grounds) {
      for (const v of [5, 10, 12.5, 14]) {
        for (const from of ['behind', 'left', 'right']) {
          // (ids whose way of lying on the face is LIE[2], either mirror:
          // Agent.lieOf)
          for (const id of [4, 7]) {
            const battle = stubBattle(true, h);
            const a = mount(battle, 0, -v * 0.2, 0, v);
            a.pos.y = h(a.pos.x, a.pos.z);
            ride(battle, a, v);
            const way = { behind: [0, -1], left: [1, 0], right: [-1, 0] }[from];
            const k = foe(battle, a, way);
            a.id = id;
            a.die(k, 'cut');
            const name = `${gname} ${v} m/s from ${from}, id ${id} (lies as LIE[${a.lie.variant}])`;
            // (his poses up to the one he lies in; follow's after it the
            // game does not make)
            let lie = null;
            follow(battle, a, Math.ceil(a.fallPlan.time / DT) + 4, (f, t) => {
              if (lie) return;
              const s = skullOver(a, h);
              assert.ok(s >= -0.06, `${name}: his skull ${(s * 100).toFixed(1)} cm under the ground at ${t.toFixed(3)} s`);
              if (a.settled) lie = { up: a.body.fallen.up, t };
            });
            assert.ok(lie && !(lie.up > 0), `${name}: his trunk still turned up ${lie && lie.up} rad in the pose he lies in`);
            battle.scene.remove(a.rig.root);
          }
        }
      }
    }
  });
});

// (the procedural head as drawn, gauge.js drawnHead: its skull and the
// whole of it over the ground, m)
const G13 = Math.tan((13 * Math.PI) / 180);
const HEAD_GROUNDS = {
  flat: () => 0,
  up: (x, z) => G13 * (x * Math.sin(0.4) + z * Math.cos(0.4)),
  down: (x, z) => -G13 * (x * Math.sin(0.4) + z * Math.cos(0.4)),
  across: (x, z) => G13 * (x * Math.cos(0.4) - z * Math.sin(0.4)),
};
// (each frame of his fall, his world matrices up to date: his head as drawn
// out of the ground, his neck turning no more than 0.25 rad from the frame
// before)
function headWatch(a, h, name) {
  const neck = a.rig.neck.quaternion.clone();
  return (t) => {
    const d = drawnHead(a, h);
    assert.ok(d.skull >= -0.01, `${name}: his skull ${d.skull} m under the ground at ${t}`);
    assert.ok(d.all >= -0.03, `${name}: his head ${d.all} m under the ground at ${t}`);
    const turn = a.rig.neck.quaternion.angleTo(neck);
    assert.ok(turn <= 0.25, `${name}: his neck turned ${turn} rad at ${t}`);
    neck.copy(a.rig.neck.quaternion);
  };
}

test('the lowest preset\'s head as drawn out of the ground (Agent.lowHead): men on foot killed by a blow from ahead or behind, facing two ways, lying every way (LIE, both mirrors), and riders killed in the saddle at 0, 7 and 14 m/s, the blow from his left, behind and ahead, on flat ground and a 13° slope up, down and across: from his death until he lies its skull (models.js headGeo) never more than 1 cm under the ground and the whole head (face, hair) 3 cm (568b0b8: 13 cm on his back, 7 on his side: lieRig turned his neck by the whole of LIE\'s head turn), his neck turning no more than 0.25 rad in a 60 Hz frame', () => {
  for (const [gname, h] of Object.entries(HEAD_GROUNDS)) {
    // men on foot: an id for each way of lying (Agent.lieOf)
    for (const [variant, back] of [[0, true], [1, true], [3, true], [2, false], [3, false]]) {
      for (const mirror of [1, -1]) {
        for (const side of [0, 1]) {
          seeded(46851 + variant, () => {
            const battle = stubBattle(false, h);
            battle.terrain.walkable = () => true;
            const yaw = 0.4 + side * 1.3;
            const a = new Agent(battle, { team: 0, x: 0, z: 0, yaw, loadout: { weapons: ['sword_arming'], shield: 'shield_heater', armor: 'padded', helmet: null }, stature: stature(3) });
            let id = 5000;
            for (; id < 6000; id++) {
              a.id = id;
              const [v, m] = a.lieOf(back);
              if (v === variant && m === mirror) break;
            }
            a.pos.y = h(0, 0);
            battle.scene.add(a.rig.root);
            for (let i = 0; i < 6; i++) a.animate(DT);
            const way = back ? 1 : -1;
            const k = new Agent(battle, { team: 1, x: way * Math.sin(yaw) * 1.5, z: way * Math.cos(yaw) * 1.5, loadout: { weapons: ['sword_arming'], shield: null, armor: 'padded', helmet: null }, stature: stature(4) });
            a.die(k, 'cut');
            const name = `${gname}, on foot, LIE ${variant}${mirror > 0 ? '+' : '-'} ${back ? 'on his back' : 'on his face'}, turned ${side}`;
            const watch = headWatch(a, h, name);
            for (let f = 0; f < 120 && !a.settled; f++) {
              a.integrate(DT);
              a.animate(DT);
              a.rig.root.updateMatrixWorld(true);
              watch((f + 1) * DT);
            }
            assert.ok(a.settled, `${name}: lies`);
            assert.equal(a.lie.variant, variant, `${name}: the way he lies`);
            battle.scene.remove(a.rig.root);
          });
        }
      }
    }
    // riders killed in the saddle
    seeded(46861, () => {
      for (const v of [0, 7, 14]) {
        for (const [from, way] of [['left', [1, 0]], ['behind', [0, -1]], ['ahead', [0, 1]]]) {
          for (const n of [5, 6]) {
            const battle = stubBattle(false, h);
            const a = mount(battle, 0, 0, 0, v, n);
            a.id = 300 + n;
            a.pos.y = h(0, 0);
            ride(battle, a, v);
            a.die(foe(battle, a, way), 'cut');
            const name = `${gname}, ${v} m/s, the blow from his ${from}, man ${n} (LIE ${a.lie.variant})`;
            const watch = headWatch(a, h, name);
            follow(battle, a, Math.ceil(a.fallPlan.time / DT) + 3, (f, t) => watch(t));
            battle.scene.remove(a.rig.root);
          }
        }
      }
    });
  }
});
