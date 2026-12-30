// Riders killed in the saddle (stage 4.6, step 4, docs/soldiers-plan.md
// "Падіння з сідла"), measured in Node without a browser: the game's Agent
// (die, killHorse, integrate, animate) on a stub battle whose horses are the
// game's (Battle.prototype: releaseHorse, addCorpseHorse, updateHorses, the
// trees' grid), the realistic body on the realistic horse (dist/characters.js,
// the medium preset) or the procedural ones (--low, the lowest preset).
//
// 200 deaths with a seed (--seed, 46401 by default: the cases drawn from a
// mulberry32 stream, Math.random one of its own for each case), 50 on each ground: flat; a 13° slope (its way
// drawn); by trees and rocks (2 to 6 within 0.8 to 5 m of the horse's
// collision radius); by the map's edge (1 to 6 m from it, riding along it or
// at it). The horse at 0 to 14 m/s (i * 7.31 m/s mod 14), the blow from
// ahead, the side or behind by turns (the killer 1.5 m off), a dead horse
// lying 1.5 to 4 m off in one case of five; and 20 more riders killed by the
// 5 hit points their horse's death takes (Agent.killHorse); and 20 more
// armed as the bench army's riders (a knight with his lance and shield, a
// horse archer with his bow and shield, by turns) on flat ground at 11 to
// 14 m/s (their arms by the croup of the horse running on). Each rides 20
// frames first (60 Hz), then falls, followed frame by frame (60 Hz, a step
// each, every body posed every frame) for 1.7 s.
//
// The gauges (each death; then their spread): the root's jump as he dies
// (cm, degrees; ?falls' rootJumpAtDeathCm); the pelvis' horizontal speed in
// the first frame, along the horse's way and across it (m/s; against the
// plan's: falls.js, where there is one), how much it changes in the air
// (share); when the pelvis comes down to 0.25 m over the ground and how fast
// (s, m/s); when his fall is over (settled, s); how far the body went along
// the horse's way and to its side (m; pos and pelvis at the end); his body
// (gauge.js limbsOf) against the horse he fell from, part by part
// (horseParts: the one running on, or the dead one), as the plan's rule asks
// (horseEntry, below); against the trees and rocks (every frame) and the
// dead horses lying (the head, pelvis, hands and feet); the head, pelvis,
// hands and feet under the ground (cm, every frame after he touches it),
// the realistic body's elbows and knees and the skull (limbsOf's head
// capsule) under it (cm, every frame, and how long a joint is over 5 cm
// under, s) and
// over it as he lies (on the slope: -3..+30 cm, the rule of 4.5; the skull's
// capsule too, cm); his feet
// out of the stirrups (each foot's way less the pelvis' in the first 0.1 and
// 0.2 s, and its distance from the stirrup then: m); his pos off his pelvis
// (m); the largest turn of a bone in a frame in the first 0.2 s and in all
// the fall (rad); the pelvis slowing on the ground (m/s^2); the low
// graphics' legs per 30 Hz frame (rad); the things he let fall (how far from
// his pelvis in the air, from his body at the end, on a dead horse, in the
// ground, done; their middles against the horse he fell from: in it, deeper
// than as he let go, cm; the long ones', over ITEM_LONG m, whole length, and
// every one's box, its twelve edges, against the horse's body and its legs,
// its posed bones; how far a thing's middle moves in a frame, cm, none
// jumping); his pelvis thrown up over its height in the saddle in the first
// 0.2 s (cm); how upright he is
// as he falls, until he lies (his trunk, pelvis to neck, over the level at
// its lowest and from the upright 0.1, 0.2 and 0.3 s in, and how much of
// that is out to the side he ends up on; his head's middle over the ground
// before his pelvis comes down; each leg, hip to foot, over the level at its
// highest, and the higher foot over it from his head: degrees; how long a
// foot is more than 0.3 m over his head, in all and once his pelvis is down,
// s, and a leg's most over the level then; the root's turn to how it lies
// going back the other way); how long Agent.die took
// and his pose a frame (us). The
// horse: the realistic one's parts posed with its back, the procedural one's
// own shapes (gauge.js horsePartsPosed, LOW_HORSE_PARTS). The gauges are
// this tree's whatever tree runs (--root: the same instrument before and
// after).
//
// horseEntry (per pair: a capsule of his body and a part of the horse): a
// pair apart in the saddle (the last frame before he dies) never closer than
// -1 cm; a pair in each other in the saddle (the realistic rider's thighs in
// the barrel's capsule) never deeper than then (+0.5 cm) and apart by 0.15 s.
// The worst over every pair, cm (> 0: the rule broken by that much).
//
// Runs on any tree of the game (--root DIR: before and after a change).
//   node tools/measure/saddle.mjs [--low] [--out FILE] [--seed N] [--root DIR] [--n 200]
//     [--only i,j --trace: those cases' frames]
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(arg('root') || path.join(HERE, '../..'));
const LOW = process.argv.includes('--low');
const seed = Number(arg('seed')) || 46401;
const COUNT = Number(arg('n')) || 200;
// (only these cases in the report, by their number: --only 3,17; their
// frames too: --trace. All are run: the soldiers' looks go by how many were
// made before)
const ONLY = arg('only') ? new Set(arg('only').split(',').map(Number)) : null;
const TRACE = process.argv.includes('--trace');

// the realistic body and horse (the medium preset)
const assets = path.join(HERE, '../../dist/characters.js');
if (!LOW) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(assets, 'utf8'), ctx);
  globalThis.window = { __CHARACTER_ASSETS: { soldier: ctx.window.__CHARACTER_ASSETS.soldier, horse: ctx.window.__CHARACTER_ASSETS.horse } };
  globalThis.self = globalThis;
}
const THREE = await import('three');
const ch = await import(`${ROOT}/src/battle/character.js`);
if (!LOW) await ch.loadCharacters();
const { Agent } = await import(`${ROOT}/src/battle/agent.js`);
const { Battle } = await import(`${ROOT}/src/battle/battle.js`);
const { BattleTerrain } = await import(`${ROOT}/src/battle/terrain.js`);
// (the gauges are this tree's, whichever tree runs: the same instrument
// before and after)
const G = await import(path.join(HERE, '../../src/battle/gauge.js'));
const FG = await import(path.join(HERE, '../../src/battle/falls.js'));
const { mulberry32 } = await import(`${ROOT}/src/core/rng.js`);
let falls = null;
try {
  falls = await import(`${ROOT}/src/battle/falls.js`);
} catch {
  // (a tree from before step 4)
}
Math.random = mulberry32(seed);
const rnd = mulberry32(seed + 1);

// ---- the stub battle ----------------------------------------------------------------------------

const SIZE = 256;
const LIM = SIZE / 2 - 2;
const ground = { f: () => 0 };
const terrain = {
  type: 'plains',
  size: SIZE,
  half: SIZE / 2,
  obstacles: [],
  heightAt: (x, z) => ground.f(x, z),
  // (the tree's own terrain.js walkable, its limit size / 2 - 2: no fort
  // here)
  walkable: BattleTerrain.prototype.walkable,
};
const battle = {
  terrain,
  scene: new THREE.Scene(),
  camera: new THREE.PerspectiveCamera(),
  gfx: { standard: !LOW },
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
      const h = new THREE.Object3D();
      h.userData.prop = { geo };
      return h;
    },
    remove(h) {
      if (h.parent) h.parent.remove(h);
      h.userData.prop = null;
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

// ---- the cases ------------------------------------------------------------------------------------

const KINDS = ['flat', 'slope', 'trees', 'edge'];
const BLOWS = ['front', 'side', 'behind'];
// (the bench army's riders: benchmodes.js, data/troops.js velmar_knight,
// kag_horse_archer)
const ARMED = [
  { weapons: ['lance', 'sword_fine'], shield: 'shield_heater', armor: 'plate', helmet: null, horse: 'destrier' },
  { weapons: ['bow_short', 'sabre'], shield: 'shield_steppe', armor: 'lamellar', helmet: null, horse: 'steppe_horse' },
];
function caseOf(i, horseDeath, armed = false) {
  const kind = armed ? 'flat' : KINDS[i % 4];
  const c = { i, kind, v: (i * 7.31) % 14, blow: BLOWS[i % 3], left: (i >> 2) % 2 === 0, horseDeath, armed, deadNear: !armed && i % 5 === 4, x: 0, z: 0, yaw: rnd() * 2 * Math.PI, slopeDir: 0, obstacles: [] };
  if (horseDeath || armed) c.v = 11 + (i % 4);
  if (armed) c.loadout = ARMED[i % 2];
  if (kind === 'slope') c.slopeDir = rnd() * 2 * Math.PI;
  if (kind === 'trees') {
    const n = 2 + Math.floor(rnd() * 5);
    for (let k = 0; k < n; k++) {
      const rock = rnd() < 0.2;
      const r = rock ? 1.0 * (0.6 + rnd() * 0.6) : 0.35 * (0.8 + rnd() * 0.6);
      const d = r + 0.85 + rnd() * (5 - 0.85);
      const a = rnd() * 2 * Math.PI;
      c.obstacles.push({ x: Math.sin(a) * d, z: Math.cos(a) * d, r });
    }
  }
  if (c.deadNear) {
    c.dead = { d: 1.5 + rnd() * 2.5, ang: rnd() * 2 * Math.PI, yaw: rnd() * 2 * Math.PI };
  }
  if (kind === 'edge') {
    // 1-6 m from the edge at +x, riding along it or at it
    const off = 1 + rnd() * 5;
    c.x = LIM - off;
    c.z = (rnd() - 0.5) * 40;
    c.yaw = rnd() < 0.5 ? (rnd() < 0.5 ? 0 : Math.PI) : Math.PI / 2 + (rnd() - 0.5) * 0.6;
  }
  return c;
}

function setGround(c) {
  if (c.kind === 'slope') {
    const g = Math.tan((13 * Math.PI) / 180);
    const sx = Math.sin(c.slopeDir);
    const sz = Math.cos(c.slopeDir);
    ground.f = (x, z) => g * (x * sx + z * sz);
  } else ground.f = () => 0;
  terrain.obstacles = c.obstacles;
  battle.buildObstacleGrid();
}

const v3 = () => new THREE.Vector3();
function bone(a, name, out = v3()) {
  if (a.body) return G.boneAt(a, name, out);
  const r = a.rig;
  const o = { pelvis: r.hips, head: r.neck, hand_l: r.handL, hand_r: r.handR }[name];
  if (o) return out.setFromMatrixPosition(o.matrixWorld);
  // the low rig's ankles
  const leg = name === 'foot_l' ? r.legL : r.legR;
  return out.fromArray([0, -0.9, 0]).applyMatrix4(leg.matrixWorld);
}
const POINTS = ['head', 'pelvis', 'hand_l', 'hand_r', 'foot_l', 'foot_r'];
// (the helmets' looks the procedural head is gauged with, models.js
// helmetGeo; '' none)
const HEAD_LOOKS = ['', 'hood', 'fur', 'cap', 'nasal', 'spangen', 'kettle', 'spiked', 'great'];
// (and the realistic body's elbows and knees, the joints' middles: their
// bones' origins)
const JOINTS = ['lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r'];
// (his trunk's top, for its long axis from the pelvis: the realistic body's
// neck bone, the procedural rig's neck; and his head's middle: the realistic
// body's head bone, the procedural head's skull, models.js headGeo)
const SKULL = new THREE.Vector3(0, 0.185, 0);
function neckOf(a, out = v3()) {
  if (a.body) return G.boneAt(a, 'neck_01', out);
  return out.setFromMatrixPosition(a.rig.neck.matrixWorld);
}
function skullOf(a, out = v3()) {
  if (a.body) return G.boneAt(a, 'head', out);
  return out.copy(SKULL).applyMatrix4(a.rig.neck.matrixWorld);
}
// (a hip: the realistic body's thigh bone, the procedural leg's root)
function hipOf(a, i, out = v3()) {
  if (a.body) return G.boneAt(a, i ? 'thigh_r' : 'thigh_l', out);
  return out.setFromMatrixPosition((i ? a.rig.legR : a.rig.legL).matrixWorld);
}
// the bones whose turn in a frame counts (the realistic body's; the low
// rig's parts)
const TURNERS_MED = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r', 'upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r'];
function turners(a) {
  if (a.body) return TURNERS_MED.map((n) => a.body.bones[n]);
  const r = a.rig;
  return [r.torso, r.neck, r.legL, r.legR, r.armL, r.armR];
}
function poseAll(a) {
  if (a.body) a.body.frameNo = 0;
  a.animate(DT);
  a.rig.root.updateMatrixWorld(true);
}
function stepAll(dt) {
  battle.time += dt;
  for (const x of battle.agents) x.integrate(dt);
  battle.updateHorses(dt);
}
const DT = 1 / 60;
// a stirrup's tread in the world (the realistic horse's; the procedural one's
// where the rider's foot would be: character.js ride)
function stirrup(h, s, rider, out) {
  if (h.rig.skinned) return h.rig.stirrup(s, out);
  const side = s === 'l' ? 1 : -1;
  out.set(side * 0.3, 0.98, 0.18).applyAxisAngle(new THREE.Vector3(0, 1, 0), h.yaw).add(h.pos);
  return out;
}
// (a pair's depth: the gap of two capsules, negative)
const SS = { d: 0, s: 0, t: 0 };
const gapOf = (c, d) => G.segSeg(c.a, c.b, d.a, d.b, SS).d - c.r - d.r;
// The horse's parts as it is posed now (gauge.js horsePartsPosed: the
// realistic horse's moved and turned with its back, the procedural one's on
// its body and legs)
const horsePartsNow = (h) => G.horsePartsPosed(h);
// The horse's legs as they are posed now, as capsules (the realistic
// horse's bones: each leg from its elbow or stifle to its knee or hock, and
// on to the hoof, along the bone; the procedural horse's legs as models.js
// horseLegGeo shapes them)
const LEG_BONES = ['front_l', 'front_r', 'hind_l', 'hind_r'];
const LOW_LEGS = [
  [[0, 0.05, 0.02], [0, -0.5, 0], 0.09], [[0, -0.5, 0], [0, -1.05, 0.03], 0.05],
  [[0, 0.05, -0.02], [0, -0.48, -0.1], 0.1], [[0, -0.48, -0.1], [0, -1.05, 0], 0.06],
];
function horseLegsNow(h) {
  const rig = h.rig;
  if (!rig) return [];
  rig.root.updateMatrixWorld(true);
  const out = [];
  if (rig.skinned) {
    for (const n of LEG_BONES) {
      const b2 = rig.bones[`${n}_2`];
      const b3 = rig.bones[`${n}_3`];
      const knee = v3().setFromMatrixPosition(b3.matrixWorld);
      out.push({ name: n, a: v3().setFromMatrixPosition(b2.matrixWorld), b: knee, r: 0.07 });
      out.push({ name: n, a: knee, b: v3(0, 1, 0).transformDirection(b3.matrixWorld).multiplyScalar(0.48).add(knee), r: 0.06 });
    }
    return out;
  }
  rig.legs.forEach((l, i) => {
    for (const [a, b, r] of LOW_LEGS.slice(i < 2 ? 0 : 2, i < 2 ? 2 : 4)) out.push({ name: `leg${i}`, a: v3().fromArray(a).applyMatrix4(l.matrixWorld), b: v3().fromArray(b).applyMatrix4(l.matrixWorld), r });
  });
  return out;
}
// (a thing he let fall longer than ITEM_LONG m: the segment along its box's
// longest side through its centre, in the world, and its radius)
const ITEM_LONG = 1;
function itemSeg(d) {
  const size = d.box.getSize(v3());
  const k = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
  if (size[k] <= ITEM_LONG) return null;
  const half = v3().setComponent('xyz'.indexOf(k), size[k] / 2);
  const c = d.centre;
  const at = (v) => v.applyQuaternion(d.h.quaternion).add(d.h.position);
  return { a: at(c.clone().sub(half)), b: at(c.clone().add(half)), r: 0.02 };
}
// (a thing he let fall: its box's twelve edges, in the world, as segments)
const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
function itemEdges(d) {
  const { min, max } = d.box;
  const c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => v3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyQuaternion(d.h.quaternion).add(d.h.position));
  return BOX_EDGES.map(([i, j]) => ({ a: c[i], b: c[j], r: 0 }));
}

function runCase(c) {
  // (each case its own stream of Math.random: --only gives the same case)
  Math.random = mulberry32(seed * 1000 + c.i);
  setGround(c);
  battle.corpses.length = 0;
  battle.looseHorses.length = 0;
  battle.deadHorses.length = 0;
  battle.agents.length = 0;
  battle.time = 0;
  const y = ground.f(c.x, c.z);
  const a = new Agent(battle, { team: 0, x: c.x, z: c.z, yaw: c.yaw, loadout: c.loadout || { weapons: ['sword_fine'], shield: 'shield_heater', armor: c.i % 3 === 0 ? 'mail' : 'padded', helmet: null, horse: 'courser' } });
  // (his id by the case: the side he falls to and how he lies go by it)
  a.id = 100000 + c.i;
  a.pos.y = y;
  a.horse.yaw = c.yaw;
  a.yaw = c.yaw;
  battle.scene.add(a.rig.root);
  battle.agents.push(a);
  // (a dead horse lying by him)
  if (c.deadNear) {
    const o = new Agent(battle, { team: 0, x: c.x, z: c.z, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null, horse: 'courser' } });
    const { d, ang } = c.dead;
    o.pos.set(c.x + Math.sin(ang) * d, 0, c.z + Math.cos(ang) * d);
    o.pos.y = ground.f(o.pos.x, o.pos.z);
    o.horse.yaw = c.dead.yaw;
    o.hp = 1e6;
    o.killHorse(null);
    o.pos.set(1e4, 0, 1e4);
    battle.scene.remove(o.rig.root);
    for (let k = 0; k < 40; k++) battle.updateHorses(DT);
  }
  // ride (the horse at its speed along its heading)
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  // (started back so that he is where the case puts him as he dies)
  a.ride.throttle = c.v > 0.5 ? 1 : 0;
  a.pos.x = c.x - fx * c.v * DT * 20;
  a.pos.z = c.z - fz * c.v * DT * 20;
  for (let k = 0; k < 20; k++) {
    a.horse.speed = c.v;
    a.horse.yaw = c.yaw;
    a.ride.turn = 0;
    battle.time += DT;
    a.integrate(DT);
    a.horse.speed = c.v;
    if (a.horse.rig.skinned) a.horse.rig.frameNo = 0;
    poseAll(a);
  }
  // the killer
  const k = new Agent(battle, { team: 1, x: 0, z: 0, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
  const lx = fz * (c.left ? 1 : -1);
  const lz = -fx * (c.left ? 1 : -1);
  const dir = c.blow === 'front' ? [fx, fz] : c.blow === 'behind' ? [-fx, -fz] : [lx, lz];
  k.pos.set(a.pos.x + dir[0] * 1.5, 0, a.pos.z + dir[1] * 1.5);
  const h = a.horse;
  // the saddle: the last frame before he dies
  const pre = { root: a.rig.root.position.clone(), rootQ: a.rig.root.quaternion.clone(), pelvis: bone(a, 'pelvis'), limbs: G.limbsOf(a), parts: horsePartsNow(h), place: a.pos.clone(), yaw: h.yaw, speed: h.speed };
  pre.pairs = pre.limbs.map((l) => pre.parts.map((p) => gapOf(l, p)));
  const legs0 = a.body ? null : [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
  const preFeet = [bone(a, 'foot_l'), bone(a, 'foot_r')];
  const st0 = ['l', 'r'].map((s) => stirrup(h, s, a, v3()));
  const t0 = performance.now();
  if (c.horseDeath) {
    a.hp = 3;
    a.killHorse(k);
  } else a.die(k, 'cut');
  const dieUs = (performance.now() - t0) * 1000;
  if (a.alive) return null;
  const plan = falls && a.fallPlan && a.fallPlan.kind ? { ...a.fallPlan } : null;
  const frames = [];
  const tops = turners(a);
  let prevQ = tops.map((o) => o.quaternion.clone());
  let lowLegs = legs0;
  const out = { dieUs: +dieUs.toFixed(1), i: c.i, kind: c.kind, blow: c.blow, v: +c.v.toFixed(2), horseDeath: c.horseDeath, armed: !!c.armed, deadNear: c.deadNear, yaw: +c.yaw.toFixed(4), slopeDir: +c.slopeDir.toFixed(4) };
  if (a.lie && a.lie.ride) out.lift = +a.lie.ride.lift.toFixed(3);
  if (plan) Object.assign(out, { plan: { kind: plan.kind, tries: plan.tries, vf: +plan.vf.toFixed(3), u: +plan.u.toFixed(3), side: plan.side, ease: plan.ease, air: +plan.air.toFixed(3), time: +plan.time.toFixed(3), along: +plan.along.toFixed(3), aside: +plan.aside.toFixed(3), vf0: +plan.vf0.toFixed(3) } });
  let t = 0;
  let turnMax = 0;
  let turnAll = 0;
  let lowLegMax = 0;
  let settledAt = null;
  let animUs = 0;
  let animN = 0;
  for (let f = 0; f < 102; f++) {
    stepAll(DT);
    t += DT;
    const a0 = performance.now();
    poseAll(a);
    if (!a.settled) {
      animUs += (performance.now() - a0) * 1000;
      animN++;
    }
    const fr = { t, root: a.rig.root.position.clone(), rootQ: a.rig.root.quaternion.clone(), pos: a.pos.clone() };
    if (!a.body && TRACE) {
      // (each leg's way in the hips' frame and its twist about it)
      fr.lowLegs = [a.rig.legL, a.rig.legR].map((o) => {
        const d = new THREE.Vector3(0, -1, 0).applyQuaternion(o.quaternion);
        const r = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d).invert().multiply(o.quaternion);
        return [d.x, d.y, d.z, 2 * Math.atan2(r.y, r.w)].map((v) => +v.toFixed(2));
      });
    }
    for (const n of POINTS) fr[n] = bone(a, n);
    fr.neck = neckOf(a);
    fr.skull = skullOf(a);
    fr.hips = [hipOf(a, 0), hipOf(a, 1)];
    fr.settled = !!a.settled;
    fr.ground = ground.f(fr.pelvis.x, fr.pelvis.z);
    // (the horse he fell from)
    fr.limbs = G.limbsOf(a);
    // (the procedural head as drawn, and with each helmet: gauge.js drawnHead)
    fr.dh = G.drawnHead(a, ground.f, a.body ? null : HEAD_LOOKS);
    // (the realistic body's elbows and knees: under the ground, joints)
    if (a.body) fr.joints = JOINTS.map((n) => bone(a, n));
    fr.parts = h.alive || h.rig ? horsePartsNow(h) : null;
    if (TRACE) fr.turns = tops.map((o, j) => +o.quaternion.angleTo(prevQ[j]).toFixed(2));
    for (let j = 0; j < tops.length; j++) {
      const turn = tops[j].quaternion.angleTo(prevQ[j]);
      if (t <= 0.2 + 1e-9) turnMax = Math.max(turnMax, turn);
      if (turn > turnAll) {
        turnAll = turn;
        out.boneTurnAllOf = `${a.body ? TURNERS_MED[j] : j}@${t.toFixed(3)}`;
      }
    }
    prevQ = tops.map((o) => o.quaternion.clone());
    if (!a.body && f % 2 === 1) {
      const now = [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
      for (let j = 0; j < 2; j++) {
        const turn = now[j].angleTo(lowLegs[j]);
        if (turn > lowLegMax) {
          lowLegMax = turn;
          out.lowLegOf = `${j ? 'legR' : 'legL'}@${t.toFixed(3)}`;
        }
      }
      lowLegs = now;
    }
    fr.stirrups = ['l', 'r'].map((s) => stirrup(h, s, a, v3()));
    // (the things he let fall: their boxes' centres)
    fr.items = a.drops ? a.drops.list.map((d) => d.centre.clone().applyQuaternion(d.h.quaternion).add(d.h.position)) : [];
    // (the long ones, over ITEM_LONG m: their length, as a segment along
    // their boxes' longest side through their centres)
    fr.itemSegs = a.drops ? a.drops.list.map((d) => itemSeg(d)).filter(Boolean) : [];
    // (and every one's box, its twelve edges, in the world)
    fr.itemBoxes = fr.parts && a.drops ? a.drops.list.map((d) => itemEdges(d)) : [];
    fr.legs = fr.parts ? horseLegsNow(h) : null;
    frames.push(fr);
    if (a.settled && settledAt == null) settledAt = t;
    if (settledAt != null && t > settledAt + 0.1) break;
  }
  out.settledAt = settledAt == null ? null : +settledAt.toFixed(3);
  // (the pose of his fall: us a frame, the first frame apart)
  out.animUs = +(animUs / Math.max(1, animN)).toFixed(1);
  // root jump as he dies (?falls' rootJumpAtDeathCm: the saddle's root
  // against the first frame less the fall's speed since)
  const [f0, f1] = frames;
  const vroot = f1.root.clone().sub(f0.root).divideScalar(f1.t - f0.t);
  const start = f0.root.clone().addScaledVector(vroot, -f0.t);
  out.rootJumpCm = +(start.distanceTo(pre.root) * 100).toFixed(2);
  out.rootFirstCm = +(f0.root.distanceTo(pre.root) * 100).toFixed(2);
  out.rootTurnDeg = +((f0.rootQ.angleTo(pre.rootQ) * 180) / Math.PI).toFixed(2);
  out.pelvisJumpCm = +((f0.pelvis.clone().addScaledVector(f1.pelvis.clone().sub(f0.pelvis).divideScalar(f1.t - f0.t), -f0.t).distanceTo(pre.pelvis)) * 100).toFixed(2);
  // the pelvis' horizontal speed: along the horse's way and across (to the
  // side it falls to)
  const lxs = Math.cos(pre.yaw);
  const lzs = -Math.sin(pre.yaw);
  const hv = (p, q, dt) => [((q.x - p.x) * Math.sin(pre.yaw) + (q.z - p.z) * Math.cos(pre.yaw)) / dt, ((q.x - p.x) * lxs + (q.z - p.z) * lzs) / dt];
  const v0 = hv(f0.pelvis, f1.pelvis, f1.t - f0.t);
  out.pelvisV0 = { along: +v0[0].toFixed(3), across: +v0[1].toFixed(3), h: +Math.hypot(v0[0], v0[1]).toFixed(3) };
  if (plan) {
    const want = [plan.vf, plan.ease ? NaN : plan.u * plan.side * (lxs * (plan.fz * plan.side) + lzs * (-plan.fx * plan.side)) * plan.side];
    // (the plan's across speed signed to the horse's left)
    const across = plan.ease ? NaN : plan.u * plan.side;
    out.pelvisV0.planAlong = +plan.vf.toFixed(3);
    out.pelvisV0.planAcross = Number.isNaN(across) ? null : +across.toFixed(3);
    out.pelvisV0.ratioH = plan.ease ? null : +(Math.hypot(v0[0], v0[1]) / Math.hypot(plan.vf, plan.u)).toFixed(3);
    out.pelvisV0.errAlong = +(v0[0] - plan.vf).toFixed(3);
    out.pelvisV0.errAcross = plan.ease ? null : +(v0[1] - across).toFixed(3);
    void want;
  }
  // in the air: how much the horizontal speed changes against the first
  // frame's (to touch-down)
  const downK = frames.findIndex((x) => x.pelvis.y - x.ground < 0.25);
  // (to touch-down: the plan's, or the pelvis down)
  const airK = plan ? frames.findIndex((x) => x.t > plan.air - 1e-9) : downK;
  let airChange = 0;
  for (let j = 1; j < (airK > 0 ? airK : frames.length) - 1; j++) {
    const v = hv(frames[j].pelvis, frames[j + 1].pelvis, DT);
    airChange = Math.max(airChange, Math.hypot(v[0] - v0[0], v[1] - v0[1]) / Math.max(0.3, Math.hypot(v0[0], v0[1])));
  }
  out.airSpeedChange = +airChange.toFixed(3);
  if (downK > 0) {
    const [p, q] = [frames[downK - 1], frames[downK]];
    const hp = p.pelvis.y - p.ground;
    const hq = q.pelvis.y - q.ground;
    out.downAt = +(p.t + ((hp - 0.25) / Math.max(1e-6, hp - hq)) * (q.t - p.t)).toFixed(3);
    const o = frames[Math.max(0, downK - 2)];
    out.downSpeed = +((o.pelvis.y - p.pelvis.y) / Math.max(DT, p.t - o.t)).toFixed(3);
  } else out.downAt = downK === 0 ? +frames[0].t.toFixed(3) : null;
  // slowing on the ground (from 0.08 s after touch-down to 0.08 s before it stops)
  if (downK > 0) {
    const sp = [];
    for (let j = downK + 5; j < frames.length - 1; j++) {
      const v = hv(frames[j].pelvis, frames[j + 1].pelvis, DT);
      sp.push([frames[j].t, Math.hypot(v[0], v[1])]);
    }
    const moving = sp.filter((x) => x[1] > 0.6);
    if (moving.length > 4) {
      const n = moving.length;
      const mt = moving.reduce((s, x) => s + x[0], 0) / n;
      const mv = moving.reduce((s, x) => s + x[1], 0) / n;
      const k2 = moving.reduce((s, x) => s + (x[0] - mt) * (x[1] - mv), 0) / moving.reduce((s, x) => s + (x[0] - mt) ** 2, 0);
      out.groundDecel = +(-k2).toFixed(2);
    }
  }
  // along the horse's way and to its side, at the end
  const last = frames[frames.length - 1];
  const rel = (p) => [(p.x - pre.place.x) * Math.sin(pre.yaw) + (p.z - pre.place.z) * Math.cos(pre.yaw), Math.abs((p.x - pre.place.x) * lxs + (p.z - pre.place.z) * lzs)];
  const rp = rel(last.pos);
  const rv = rel(last.pelvis);
  out.along = +rp[0].toFixed(3);
  out.aside = +rp[1].toFixed(3);
  out.pelvisAlong = +rv[0].toFixed(3);
  out.pelvisAside = +rv[1].toFixed(3);
  // His body's long axis as it falls (pelvis to neck), every frame from his
  // death until it lies: its angle to the level (degrees, < 0 with the head
  // below the pelvis), the lowest; its tilt from the upright 0.1, 0.2 and
  // 0.3 s in (degrees; and how much of it is out to the side he ends up on,
  // signed: > 0 away from the horse); his head's middle over the ground at
  // its lowest before his pelvis comes down (cm); and the root's turn to how
  // it lies going back the other way after it had come nearer (degrees, the
  // most: 0 if it only ever comes nearer).
  {
    const end = frames.findIndex((x) => x.settled);
    const upto = end < 0 ? frames.length : end + 1;
    const fin = frames[upto - 1];
    const out2 = (p) => (p.x - pre.place.x) * lxs + (p.z - pre.place.z) * lzs;
    const sideOut = Math.sign(out2(fin.pelvis)) || 1;
    let least = Infinity;
    let leastAt = null;
    for (let j = 0; j < upto; j++) {
      const fr = frames[j];
      const d = fr.neck.clone().sub(fr.pelvis);
      const ang = (Math.asin(Math.max(-1, Math.min(1, d.y / d.length()))) * 180) / Math.PI;
      if (ang < least) {
        least = ang;
        leastAt = fr.t;
      }
    }
    out.axisMinDeg = +least.toFixed(1);
    out.axisMinAt = +leastAt.toFixed(3);
    for (const tt of [0.1, 0.2, 0.3]) {
      const fr = frames.reduce((x, y) => (Math.abs(y.t - tt) < Math.abs(x.t - tt) ? y : x));
      const d = fr.neck.clone().sub(fr.pelvis).normalize();
      out[`tilt${tt * 10}`] = +((Math.acos(Math.max(-1, Math.min(1, d.y))) * 180) / Math.PI).toFixed(1);
      out[`leanOut${tt * 10}`] = +((Math.atan2(sideOut * (d.x * lxs + d.z * lzs), d.y) * 180) / Math.PI).toFixed(1);
    }
    const landK = downK > 0 ? downK : upto;
    let headLow = Infinity;
    for (let j = 0; j < landK; j++) headLow = Math.min(headLow, frames[j].skull.y - ground.f(frames[j].skull.x, frames[j].skull.z));
    out.headLowCm = Number.isFinite(headLow) ? +(headLow * 100).toFixed(1) : null;
    let near = Infinity;
    let back = 0;
    for (let j = 0; j < upto; j++) {
      const ang = (frames[j].rootQ.angleTo(fin.rootQ) * 180) / Math.PI;
      if (ang < near) near = ang;
      else back = Math.max(back, ang - near);
    }
    out.rootTurnBackDeg = +back.toFixed(1);
    // (upside down: a foot above his head, as the line from the head to
    // the higher foot rises over the level, degrees, the most; a leg
    // pointing up, its hip to its foot over the level, degrees, the most;
    // and how long, s, the higher foot is more than 0.3 m over his head)
    let hf = -90;
    let hfAt = null;
    let legUp = -90;
    let legUpAt = null;
    let feetOver = 0;
    // (and once his pelvis is down: how long a foot is still so, s; a leg's
    // most over the level from 0.05 s after)
    let feetLying = 0;
    let legUpLying = -Infinity;
    const elev = (p, q) => (Math.asin(Math.max(-1, Math.min(1, (q.y - p.y) / Math.max(1e-6, p.distanceTo(q))))) * 180) / Math.PI;
    for (let j = 0; j < upto; j++) {
      const fr = frames[j];
      const feet = [fr.foot_l, fr.foot_r];
      for (let i = 0; i < 2; i++) {
        const e = elev(fr.skull, feet[i]);
        if (e > hf) {
          hf = e;
          hfAt = fr.t;
        }
        const u = elev(fr.hips[i], feet[i]);
        if (u > legUp) {
          legUp = u;
          legUpAt = fr.t;
        }
      }
      if (Math.max(feet[0].y, feet[1].y) - fr.skull.y > 0.3) {
        feetOver += DT;
        if (downK >= 0 && j >= downK) feetLying += DT;
      }
      if (downK >= 0 && j >= downK + 3) legUpLying = Math.max(legUpLying, elev(fr.hips[0], feet[0]), elev(fr.hips[1], feet[1]));
    }
    out.feetOverLying = +feetLying.toFixed(3);
    out.legUpLyingDeg = Number.isFinite(legUpLying) ? +legUpLying.toFixed(1) : null;
    out.headFootDeg = +hf.toFixed(1);
    out.headFootAt = +hfAt.toFixed(3);
    out.legUpDeg = +legUp.toFixed(1);
    out.legUpAt = +legUpAt.toFixed(3);
    out.feetOverHead = +feetOver.toFixed(3);
  }
  // his pelvis thrown up over its height in the saddle, over the ground
  // under it, in the first 0.2 s (cm, the most)
  {
    const h0 = pre.pelvis.y - ground.f(pre.pelvis.x, pre.pelvis.z);
    let rise = -Infinity;
    for (const fr of frames) if (fr.t <= 0.2 + 1e-9) rise = Math.max(rise, fr.pelvis.y - fr.ground - h0);
    out.riseCm = +(rise * 100).toFixed(1);
  }
  // pos off the pelvis (on the ground under it)
  out.posOffPelvis = +Math.max(...frames.map((x) => Math.hypot(x.pos.x - x.pelvis.x, x.pos.z - x.pelvis.z))).toFixed(3);
  out.posOffPelvisEnd = +Math.hypot(last.pos.x - last.pelvis.x, last.pos.z - last.pelvis.z).toFixed(3);
  // the horse (its parts), pair by pair against the saddle's
  let entry = -Infinity;
  let entryOf = null;
  // (each way of breaking it apart: a pair apart in the saddle into each
  // other; a pair in each other deeper than then; still in each other after
  // 0.15 s, after he touches the ground)
  const worst = { into: -Infinity, deeper: -Infinity, late: -Infinity, landed: -Infinity };
  const worstOf = {};
  const note = (k, v, what) => {
    if (v > worst[k]) {
      worst[k] = v;
      worstOf[k] = what;
    }
  };
  const air = plan ? plan.air : 0.57;
  let gapMin = Infinity;
  let gapMinOf = null;
  let deepestSaddle = 0;
  for (let li = 0; li < pre.limbs.length; li++) for (let pi = 0; pi < pre.parts.length; pi++) deepestSaddle = Math.min(deepestSaddle, pre.pairs[li][pi]);
  for (const fr of frames) {
    if (!fr.parts) continue;
    for (let li = 0; li < fr.limbs.length; li++) {
      for (let pi = 0; pi < fr.parts.length; pi++) {
        const g = gapOf(fr.limbs[li], fr.parts[pi]);
        const g0 = pre.pairs[li][pi];
        if (g < gapMin) {
          gapMin = g;
          gapMinOf = `${fr.limbs[li].name}/${fr.parts[pi].name}@${fr.t.toFixed(3)}`;
        }
        // the rule broken by (m): apart in the saddle, closer than -1 cm; in
        // it, deeper than then (+0.5 cm), or not apart by 0.15 s
        const broken = g0 >= 0 ? -0.01 - g : fr.t >= 0.15 ? -g : g0 - 0.005 - g;
        const what = `${fr.limbs[li].name}/${fr.parts[pi].name}@${fr.t.toFixed(3)}`;
        if (broken > entry) {
          entry = broken;
          entryOf = what;
        }
        if (TRACE && g0 >= 0 && -0.01 - g > 0) (out.intoTrace ||= []).push(`${li}:${what}:${(g * 100).toFixed(1)}`);
        if (g0 >= 0) note('into', -0.01 - g, what);
        else {
          note('deeper', g0 - 0.005 - g, what);
          if (fr.t >= 0.15) note('late', -g, what);
          if (fr.t >= air) note('landed', -g, what);
        }
      }
    }
  }
  out.horseEntryCm = +(entry * 100).toFixed(2);
  for (const k of Object.keys(worst)) {
    out[`horse_${k}Cm`] = worst[k] === -Infinity ? null : +(worst[k] * 100).toFixed(2);
    out[`horse_${k}Of`] = worstOf[k] || null;
  }
  out.horseEntryOf = entryOf;
  out.horseGapMinCm = +(gapMin * 100).toFixed(2);
  out.horseGapMinOf = gapMinOf;
  out.saddleDeepestCm = +(deepestSaddle * 100).toFixed(2);
  // trees and rocks: every capsule of him, every frame (the gap to a
  // trunk's upright cylinder, m)
  let treeGap = Infinity;
  for (const fr of frames) {
    for (const l of fr.limbs) {
      for (const o of c.obstacles) {
        // (the segment's least distance to the trunk's axis, in the ground's plane)
        const ax = l.a.x - o.x;
        const az = l.a.z - o.z;
        const bx = l.b.x - l.a.x;
        const bz = l.b.z - l.a.z;
        const L2 = bx * bx + bz * bz;
        const s = L2 > 1e-9 ? Math.max(0, Math.min(1, -(ax * bx + az * bz) / L2)) : 0;
        const d = Math.hypot(ax + bx * s, az + bz * s) - o.r - l.r;
        if (d < treeGap) {
          treeGap = d;
          out.treeGapOf = `${l.name}@${fr.t.toFixed(3)}`;
        }
      }
    }
  }
  out.treeGapCm = treeGap === Infinity ? null : +(treeGap * 100).toFixed(2);
  // dead horses: his head, pelvis, hands and feet on one, once he is down
  let onDead = 0;
  for (const fr of frames.slice(Math.max(0, downK))) {
    for (const n of POINTS) for (const dh of battle.deadHorses) if (FG.inDeadHorse(dh, fr[n].x, fr[n].z, 0) && fr[n].y - ground.f(fr[n].x, fr[n].z) < 0.6) onDead++;
  }
  out.onDeadHorse = onDead;
  // walkable along the pelvis' way
  let unwalkable = 0;
  for (let j = 1; j < frames.length; j++) if (!terrain.walkable(frames[j - 1].pos.x, frames[j - 1].pos.z, frames[j].pos.x, frames[j].pos.z)) unwalkable++;
  out.unwalkable = unwalkable;
  // under the ground (after touch-down), and as he lies
  let deepest = 0;
  let deepestOf = null;
  let deepestHands = 0;
  let handsAt = null;
  for (const fr of frames.slice(Math.max(0, downK))) {
    for (const n of POINTS) {
      const d = fr[n].y - ground.f(fr[n].x, fr[n].z);
      if (n.startsWith('hand')) {
        if (d < deepestHands) {
          deepestHands = d;
          handsAt = +fr.t.toFixed(3);
        }
      } else if (d < deepest) {
        deepest = d;
        deepestOf = n;
      }
    }
  }
  out.underCm = +(deepest * 100).toFixed(2);
  out.underOf = deepestOf;
  out.handsUnderCm = +(deepestHands * 100).toFixed(2);
  out.handsUnderAt = handsAt;
  // the elbows and knees (the realistic body's) and the skull (gauge.js
  // limbsOf's head: its capsule's lowest) under the ground, all his fall: cm,
  // the deepest; how long a joint is more than 5 cm under (s)
  {
    let jd = 0;
    let jOf = null;
    let jUnder = 0;
    let sd = 0;
    for (const fr of frames) {
      if (fr.joints) {
        let any = false;
        for (let j = 0; j < JOINTS.length; j++) {
          const p = fr.joints[j];
          const d = p.y - ground.f(p.x, p.z);
          if (d < jd) {
            jd = d;
            jOf = `${JOINTS[j]}@${fr.t.toFixed(3)}`;
          }
          if (d < -0.05) any = true;
        }
        if (any) jUnder += DT;
      }
      const sk = fr.limbs.find((l) => l.name === 'head');
      if (sk) sd = Math.min(sd, Math.min(sk.a.y - ground.f(sk.a.x, sk.a.z), sk.b.y - ground.f(sk.b.x, sk.b.z)) - sk.r);
    }
    out.jointsUnderCm = +(jd * 100).toFixed(2);
    out.jointsUnderOf = jOf;
    out.jointsUnder5s = +jUnder.toFixed(3);
    out.skullUnderCm = +(sd * 100).toFixed(2);
  }
  // the procedural head as drawn (gauge.js drawnHead: the head's mesh, its
  // skull's ellipsoid; each helmet's look in place of his own) under the
  // ground, all his fall and as he lies (cm), when (s) and how far into his
  // fall then (air: before his pelvis is down, down: coming to lie, lying:
  // his fall over); the way he lies (LIE's variant, mirror)
  {
    const cm = (v) => +(v * 100).toFixed(2);
    let lo = Infinity;
    let at = 0;
    let sk = Infinity;
    const looks = {};
    for (const fr of frames) {
      if (fr.dh.all < lo) {
        lo = fr.dh.all;
        at = fr.t;
      }
      sk = Math.min(sk, fr.dh.skull ?? Infinity);
      if (fr.dh.looks) for (const [n, v] of Object.entries(fr.dh.looks)) looks[n] = Math.min(looks[n] ?? Infinity, v);
    }
    out.drawnHeadCm = cm(lo);
    out.drawnHeadAt = +at.toFixed(3);
    out.drawnHeadPhase = at < (downK >= 0 ? frames[downK].t : Infinity) ? 'air' : settledAt == null || at < settledAt - 1e-9 ? 'down' : 'lying';
    out.drawnSkullCm = cm(sk);
    out.lyingDrawnHeadCm = cm(last.dh.all);
    out.lyingDrawnSkullCm = cm(last.dh.skull ?? Infinity);
    out.drawnLooksCm = Object.fromEntries(Object.entries(looks).map(([n, v]) => [n, cm(v)]));
    out.lyingLooksCm = Object.fromEntries(Object.entries(last.dh.looks || {}).map(([n, v]) => [n, cm(v)]));
    out.lie = { variant: a.lie.variant, mirror: a.lie.mirror };
  }
  out.lying = Object.fromEntries(POINTS.map((n) => [n, +((last[n].y - ground.f(last[n].x, last[n].z)) * 100).toFixed(1)]));
  {
    const sk = last.limbs.find((l) => l.name === 'head');
    out.lyingSkullCm = sk ? +((Math.min(sk.a.y - ground.f(sk.a.x, sk.a.z), sk.b.y - ground.f(sk.b.x, sk.b.z)) - sk.r) * 100).toFixed(2) : null;
  }
  // the feet out of the stirrups: each foot's way less the pelvis' over the
  // first 0.1 and 0.2 s, and its distance from its stirrup then
  const at = (tt) => frames.reduce((x, y) => (Math.abs(y.t - tt) < Math.abs(x.t - tt) ? y : x));
  for (const tt of [0.1, 0.2]) {
    const fr = at(tt);
    out[`feetStirrup${tt * 10}`] = +Math.min(...['foot_l', 'foot_r'].map((n, j) => fr[n].distanceTo(fr.stirrups[j]))).toFixed(3);
  }
  out.feetStirrupAtDeath = +Math.max(...['foot_l', 'foot_r'].map((n, j) => frames[0][n].distanceTo(st0[j]))).toFixed(3);
  // (the feet going with him: each foot's way in the world over the first
  // 0.1 s against his pelvis'; 0: held where the stirrups were)
  {
    const fr = at(0.1);
    const dp = Math.max(0.05, fr.pelvis.distanceTo(pre.pelvis));
    out.feetWith = +Math.min(...['foot_l', 'foot_r'].map((n) => fr[n].distanceTo(frames[0][n].clone().sub(frames[0].pelvis).add(pre.pelvis)) >= 0 ? fr[n].distanceTo(preFeet[n === 'foot_l' ? 0 : 1]) / dp : 0)).toFixed(3);
  }
  if (TRACE && (!ONLY || ONLY.has(c.i))) {
    const hOf = (v) => +((v.y - ground.f(v.x, v.z)) * 100).toFixed(1);
    out.obstacles = c.obstacles;
    out.start = { x: pre.place.x, z: pre.place.z, yaw: pre.yaw };
    out.path = frames.filter((_, j) => j % 6 === 0).map((fr) => [+fr.pelvis.x.toFixed(2), +fr.pelvis.z.toFixed(2), +fr.foot_l.x.toFixed(2), +fr.foot_l.z.toFixed(2), +fr.foot_r.x.toFixed(2), +fr.foot_r.z.toFixed(2), +fr.t.toFixed(2)]);
    out.trace = frames.map((fr) => ({ t: +fr.t.toFixed(3), ...Object.fromEntries(POINTS.map((n) => [n, hOf(fr[n])])), legs: fr.lowLegs, turns: fr.turns, dh: fr.dh ? [fr.dh.all, fr.dh.skull, fr.dh.skullMid].map((v) => +(v * 100).toFixed(1)) : null, neck: hOf(fr.neck), items: fr.items.map((q) => [q.x, q.y, q.z].map((v) => +v.toFixed(3))) }));
  }
  // the things he let fall: in the air, how far from his pelvis (m, the
  // most); at the end, how far from his body (the nearest of his capsules'
  // axes along the ground, m), on a dead horse, under the ground (their
  // boxes' centres)
  {
    let fly = 0;
    for (const fr of frames) for (const c of fr.items) fly = Math.max(fly, c.distanceTo(fr.pelvis));
    out.itemsFromPelvis = +fly.toFixed(3);
    const ends = last.items;
    out.items = ends.length;
    out.itemsFromBody = ends.length ? +Math.max(...ends.map((c) => Math.min(...last.limbs.map((l) => {
      const bx = l.b.x - l.a.x;
      const bz = l.b.z - l.a.z;
      const L2 = bx * bx + bz * bz;
      const s = L2 > 1e-9 ? Math.max(0, Math.min(1, ((c.x - l.a.x) * bx + (c.z - l.a.z) * bz) / L2)) : 0;
      return Math.hypot(c.x - l.a.x - bx * s, c.z - l.a.z - bz * s);
    })))).toFixed(3) : null;
    out.itemsOnDeadHorse = ends.filter((c) => battle.deadHorses.some((dh) => FG.inDeadHorse(dh, c.x, c.z, 0))).length;
    out.itemsUnderCm = ends.length ? +(Math.min(...ends.map((c) => c.y - ground.f(c.x, c.z))) * 100).toFixed(1) : null;
    out.itemsSettled = a.drops ? a.drops.list.every((d) => d.t >= 1) : null;
    // (their middles against the horse he fell from as it is posed, every
    // frame after the first: the least gap, cm; and how much deeper than as
    // he let go)
    const segP = (q, cc) => {
      const ab = cc.b.clone().sub(cc.a);
      const k = Math.max(0, Math.min(1, q.clone().sub(cc.a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
      return q.distanceTo(cc.a.clone().addScaledVector(ab, k)) - cc.r;
    };
    let gap = Infinity;
    let deeper = -Infinity;
    const g0 = [];
    for (const fr of frames) {
      if (!fr.parts) continue;
      fr.items.forEach((q, j) => {
        fr.parts.forEach((pp, k) => {
          const g = segP(q, pp);
          const key = `${j}/${k}`;
          if (g0[key] === undefined) g0[key] = g;
          else {
            if (g < gap) {
              gap = g;
              out.itemHorseOf = `${j}/${pp.name}@${fr.t.toFixed(3)}`;
            }
            deeper = Math.max(deeper, Math.min(0, g0[key]) - g);
          }
        });
      });
    }
    out.itemHorseCm = Number.isFinite(gap) ? +(gap * 100).toFixed(1) : null;
    // (how far a thing moves in a frame, the most, cm: none jumping)
    let step = 0;
    for (let j = 1; j < frames.length; j++) {
      const [p0, p1] = [frames[j - 1].items, frames[j].items];
      for (let k = 0; k < Math.min(p0.length, p1.length); k++) {
        const m = p0[k].distanceTo(p1[k]);
        if (m > step) {
          step = m;
          out.itemStepOf = `${k}@${frames[j].t.toFixed(3)}`;
        }
      }
    }
    out.itemStepCm = +(step * 100).toFixed(1);
    // (the long ones' lengths against the horse's body and its legs, every
    // frame after the first: the least gap, cm, and how much deeper than as
    // he let go)
    let lenGap = Infinity;
    let lenDeeper = -Infinity;
    const l0 = {};
    for (const fr of frames) {
      if (!fr.parts) continue;
      const parts = fr.parts.concat(fr.legs);
      fr.itemSegs.forEach((q, j) => {
        parts.forEach((pp, k) => {
          const g = gapOf(q, pp);
          const key = `${j}/${k}`;
          if (l0[key] === undefined) l0[key] = g;
          else {
            if (g < lenGap) {
              lenGap = g;
              out.itemLenHorseOf = `${j}/${pp.name}@${fr.t.toFixed(3)}`;
            }
            lenDeeper = Math.max(lenDeeper, Math.min(0, l0[key]) - g);
          }
        });
      });
    }
    out.itemLenHorseCm = Number.isFinite(lenGap) ? +(lenGap * 100).toFixed(1) : null;
    // (every one's whole box, its edges, against the horse's body and its
    // legs, every frame after the first: the least gap, cm, and how much
    // deeper than as he let go; a shield's corner as well as a lance's end)
    let boxGap = Infinity;
    let boxDeeper = -Infinity;
    const b0 = {};
    for (const fr of frames) {
      if (!fr.parts) continue;
      const parts = fr.parts.concat(fr.legs);
      fr.itemBoxes.forEach((edges, j) => {
        parts.forEach((pp, k) => {
          let g = Infinity;
          for (const e of edges) g = Math.min(g, gapOf(e, pp));
          const key = `${j}/${k}`;
          if (b0[key] === undefined) b0[key] = g;
          else {
            if (g < boxGap) {
              boxGap = g;
              out.itemBoxHorseOf = `${j}/${pp.name}@${fr.t.toFixed(3)}`;
            }
            boxDeeper = Math.max(boxDeeper, Math.min(0, b0[key]) - g);
          }
        });
      });
    }
    out.itemBoxHorseCm = Number.isFinite(boxGap) ? +(boxGap * 100).toFixed(1) : null;
    out.itemBoxDeeperCm = Number.isFinite(boxDeeper) ? +(boxDeeper * 100).toFixed(1) : null;
    out.itemLenDeeperCm = Number.isFinite(lenDeeper) ? +(lenDeeper * 100).toFixed(1) : null;
    out.itemHorseDeeperCm = Number.isFinite(deeper) ? +(deeper * 100).toFixed(1) : null;
  }
  out.boneTurnMax = +turnMax.toFixed(3);
  out.boneTurnAll = +turnAll.toFixed(3);
  if (!a.body) out.lowLegPerFrame30 = +lowLegMax.toFixed(3);
  battle.scene.remove(a.rig.root);
  battle.scene.remove(k.rig.root);
  for (const x of battle.looseHorses) if (x.rig && x.rig.root) battle.scene.remove(x.rig.root);
  for (const x of battle.deadHorses) if (x.rig && x.rig.root) battle.scene.remove(x.rig.root);
  return out;
}

const r3 = (x) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(3));
function stats(list) {
  const s = list.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return { n: 0 };
  const q = (p) => r3(s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))]);
  return { n: s.length, min: r3(s[0]), p10: q(0.1), p50: q(0.5), p90: q(0.9), max: r3(s[s.length - 1]) };
}

const each = [];
const t0 = Date.now();
for (let i = 0; i < COUNT; i++) {
  const r = runCase(caseOf(i, false));
  if (r && (!ONLY || ONLY.has(i))) each.push(r);
}
for (let i = 0; i < 20; i++) {
  const r = runCase(caseOf(COUNT + i, true));
  if (r && (!ONLY || ONLY.has(COUNT + i))) each.push(r);
}
for (let i = 0; i < 20; i++) {
  const r = runCase(caseOf(COUNT + 20 + i, false, true));
  if (r && (!ONLY || ONLY.has(COUNT + 20 + i))) each.push(r);
}
const of = (f, list = each) => stats(list.map(f));
const byKind = (f) => Object.fromEntries([...KINDS, 'horseDeath', 'armed'].map((k) => [k, of(f, each.filter((x) => (k === 'horseDeath' ? x.horseDeath : k === 'armed' ? x.armed : !x.horseDeath && !x.armed && x.kind === k)))]));
const main = each.filter((x) => !x.horseDeath);
const notSlid = each.filter((x) => !x.plan || x.plan.kind !== 4);
const summary = {
  root: ROOT,
  preset: LOW ? 'lowest' : 'medium',
  seed,
  deaths: each.length,
  seconds: Math.round((Date.now() - t0) / 1000),
  kinds: falls ? Object.fromEntries([1, 2, 3, 4].map((k) => [['away', 'other', 'shorter', 'slide'][k - 1], each.filter((x) => x.plan && x.plan.kind === k).length])) : null,
  rootJumpCm: of((x) => x.rootJumpCm),
  rootTurnDeg: of((x) => x.rootTurnDeg),
  rootJumpOver3cm: each.filter((x) => x.rootJumpCm > 3).length,
  rootTurnOver3deg: each.filter((x) => x.rootTurnDeg > 3).length,
  pelvisV0h: of((x) => x.pelvisV0.h),
  pelvisV0ratio: of((x) => x.pelvisV0.ratioH, notSlid),
  pelvisV0off10pc: falls ? notSlid.filter((x) => x.pelvisV0.ratioH != null && Math.abs(x.pelvisV0.ratioH - 1) > 0.1).length : null,
  pelvisV0errAlong: of((x) => x.pelvisV0.errAlong),
  pelvisV0errAcross: of((x) => x.pelvisV0.errAcross),
  airSpeedChange: of((x) => x.airSpeedChange, notSlid),
  airSpeedOver10pc: notSlid.filter((x) => x.airSpeedChange > 0.1).length,
  downAt: byKind((x) => x.downAt),
  downSpeed: byKind((x) => x.downSpeed),
  downOutside: each.filter((x) => x.downAt == null || x.downAt < 0.45 || x.downAt > 0.65).length,
  downOutsideFlat: each.filter((x) => x.kind !== 'slope' && (x.downAt == null || x.downAt < 0.45 || x.downAt > 0.65)).length,
  planAir: byKind((x) => (x.plan ? x.plan.air : null)),
  settledAt: of((x) => x.settledAt),
  settledOver1_5: each.filter((x) => x.settledAt == null || x.settledAt > 1.5 + 1e-6).length,
  along: of((x) => x.along),
  aside: of((x) => x.aside),
  alongOver6: each.filter((x) => x.along > 6.001).length,
  asideOutside: main.filter((x) => x.aside < 0.799 || x.aside > 3.001).length,
  horseEntryCm: of((x) => x.horseEntryCm),
  horseEntryBroken: each.filter((x) => x.horseEntryCm > 0).length,
  horseGapMinCm: of((x) => x.horseGapMinCm),
  horseInto: { cm: of((x) => x.horse_intoCm), broken: each.filter((x) => x.horse_intoCm > 0).length },
  horseDeeper: { cm: of((x) => x.horse_deeperCm), broken: each.filter((x) => x.horse_deeperCm > 0).length },
  horseLate: { cm: of((x) => x.horse_lateCm), broken: each.filter((x) => x.horse_lateCm > 0).length },
  horseLanded: { cm: of((x) => x.horse_landedCm), broken: each.filter((x) => x.horse_landedCm > 0).length },
  saddleDeepestCm: of((x) => x.saddleDeepestCm),
  treeGapCm: of((x) => x.treeGapCm),
  inTree: each.filter((x) => x.treeGapCm != null && x.treeGapCm < 0).length,
  onDeadHorse: each.filter((x) => x.onDeadHorse > 0).length,
  unwalkable: each.filter((x) => x.unwalkable > 0).length,
  underCm: of((x) => x.underCm),
  underOver3cm: each.filter((x) => x.underCm < -3).length,
  handsUnderCm: of((x) => x.handsUnderCm),
  jointsUnderCm: of((x) => x.jointsUnderCm),
  jointsUnderOver5cm: each.filter((x) => x.jointsUnderCm < -5).length,
  jointsUnderOver15cm: each.filter((x) => x.jointsUnderCm < -15).length,
  jointsUnder5s: of((x) => x.jointsUnder5s),
  skullUnderCm: of((x) => x.skullUnderCm),
  skullUnderOver8cm: each.filter((x) => x.skullUnderCm < -8).length,
  lyingSkullCm: of((x) => x.lyingSkullCm),
  drawnHead: drawnSummary(each),
  lyingSlope: Object.fromEntries(POINTS.map((n) => [n, of((x) => x.lying[n], each.filter((x) => x.kind === 'slope' && !x.horseDeath))])),
  lyingSlopeOutside: each.filter((x) => x.kind === 'slope' && !x.horseDeath && POINTS.some((n) => x.lying[n] < -3 || x.lying[n] > 30)).length,
  itemsFromPelvis: of((x) => x.itemsFromPelvis),
  itemsFromBody: of((x) => x.itemsFromBody),
  itemsOver1m: each.filter((x) => x.itemsFromBody > 1).length,
  itemsOnDeadHorse: each.filter((x) => x.itemsOnDeadHorse > 0).length,
  itemsUnderCm: of((x) => x.itemsUnderCm),
  itemsNotSettled: each.filter((x) => x.itemsSettled === false).length,
  lift: byKind((x) => x.lift),
  itemHorseCm: of((x) => x.itemHorseCm),
  itemInHorse: each.filter((x) => x.itemHorseCm != null && x.itemHorseCm < 0).length,
  itemHorseDeeperCm: of((x) => x.itemHorseDeeperCm),
  itemDeeperInHorse: each.filter((x) => x.itemHorseDeeperCm > 0.5).length,
  itemLenHorseCm: of((x) => x.itemLenHorseCm),
  itemLenInHorse: each.filter((x) => x.itemLenHorseCm != null && x.itemLenHorseCm < 0).length,
  itemLenDeeper: each.filter((x) => x.itemLenDeeperCm > 0.5).length,
  itemLenDeeperCm: of((x) => x.itemLenDeeperCm),
  itemBoxHorseCm: of((x) => x.itemBoxHorseCm),
  itemStepCm: of((x) => x.itemStepCm),
  itemBoxInHorse: each.filter((x) => x.itemBoxHorseCm != null && x.itemBoxHorseCm < 0).length,
  itemBoxDeeper: each.filter((x) => x.itemBoxDeeperCm > 0.5).length,
  itemBoxDeeperCm: of((x) => x.itemBoxDeeperCm),
  riseCm: of((x) => x.riseCm),
  riseOver10: each.filter((x) => x.riseCm > 10).length,
  feetOverHead03: each.filter((x) => x.feetOverHead > 0.3).length,
  feetOverLying: of((x) => x.feetOverLying),
  feetOverLying0: each.filter((x) => x.feetOverLying > 0).length,
  legUpLyingDeg: of((x) => x.legUpLyingDeg),
  axisMinDeg: byKind((x) => x.axisMinDeg),
  axisMinAll: of((x) => x.axisMinDeg),
  headDown30: each.filter((x) => x.axisMinDeg < -30).length,
  headDown60: each.filter((x) => x.axisMinDeg < -60).length,
  tilt1: of((x) => x.tilt1),
  tilt2: of((x) => x.tilt2),
  tilt3: of((x) => x.tilt3),
  leanOut1: of((x) => x.leanOut1),
  leanOut2: of((x) => x.leanOut2),
  leanOut3: of((x) => x.leanOut3),
  tiltFast: { tilt1: of((x) => x.tilt1, each.filter((x) => x.v >= 9)), tilt2: of((x) => x.tilt2, each.filter((x) => x.v >= 9)), tilt3: of((x) => x.tilt3, each.filter((x) => x.v >= 9)) },
  headLowCm: of((x) => x.headLowCm),
  headLowUnder10: each.filter((x) => x.headLowCm < 10).length,
  rootTurnBackDeg: of((x) => x.rootTurnBackDeg),
  headFootDeg: of((x) => x.headFootDeg),
  headFootOver30: each.filter((x) => x.headFootDeg > 30).length,
  headFootOver45: each.filter((x) => x.headFootDeg > 45).length,
  legUpDeg: of((x) => x.legUpDeg),
  legUpOver45: each.filter((x) => x.legUpDeg > 45).length,
  legUpOver60: each.filter((x) => x.legUpDeg > 60).length,
  feetOverHead: of((x) => x.feetOverHead),
  rootTurnBackOver10: each.filter((x) => x.rootTurnBackDeg > 10).length,
  feetWith: of((x) => x.feetWith),
  feetPinned: each.filter((x) => x.feetWith < 0.5).length,
  feetStirrup1: of((x) => x.feetStirrup1),
  feetStirrup2: of((x) => x.feetStirrup2),
  posOffPelvis: of((x) => x.posOffPelvis),
  posOffPelvisEnd: of((x) => x.posOffPelvisEnd),
  dieUs: byKind((x) => x.dieUs),
  animUs: of((x) => x.animUs),
  boneTurnMax: of((x) => x.boneTurnMax),
  boneTurnAll: of((x) => x.boneTurnAll),
  groundDecel: of((x) => x.groundDecel),
  lowLegPerFrame30: LOW ? of((x) => x.lowLegPerFrame30) : null,
  armed: {
    horseInto: { cm: of((x) => x.horse_intoCm, each.filter((x) => x.armed)), broken: each.filter((x) => x.armed && x.horse_intoCm > 0).length },
    itemInHorse: each.filter((x) => x.armed && x.itemHorseCm != null && x.itemHorseCm < 0).length,
  },
  horseDeath: {
    rootJumpCm: of((x) => x.rootJumpCm, each.filter((x) => x.horseDeath)),
    rootTurnDeg: of((x) => x.rootTurnDeg, each.filter((x) => x.horseDeath)),
    pelvisV0h: of((x) => x.pelvisV0.h, each.filter((x) => x.horseDeath)),
    horseEntryCm: of((x) => x.horseEntryCm, each.filter((x) => x.horseDeath)),
    along: of((x) => x.along, each.filter((x) => x.horseDeath)),
  },
};
// (the procedural head as drawn: its spread, how many under 3, 5 and 8 cm,
// by when and by the way he lies; with each helmet)
function drawnSummary(list) {
  const by = (f) => {
    const o = {};
    for (const x of list) {
      const k = f(x);
      (o[k] ||= []).push(x);
    }
    return Object.fromEntries(Object.entries(o).map(([k, xs]) => [k, { n: xs.length, min: Math.min(...xs.map((x) => x.drawnHeadCm)), lyingMin: Math.min(...xs.map((x) => x.lyingDrawnHeadCm)), under3: xs.filter((x) => x.drawnHeadCm < -3).length }]));
  };
  const looks = Object.keys(list[0].drawnLooksCm);
  return {
    cm: of((x) => x.drawnHeadCm),
    under3: list.filter((x) => x.drawnHeadCm < -3).length,
    under5: list.filter((x) => x.drawnHeadCm < -5).length,
    under8: list.filter((x) => x.drawnHeadCm < -8).length,
    lyingCm: of((x) => x.lyingDrawnHeadCm),
    lyingUnder3: list.filter((x) => x.lyingDrawnHeadCm < -3).length,
    skullCm: of((x) => x.drawnSkullCm),
    skullUnder3: list.filter((x) => x.drawnSkullCm < -3).length,
    lyingSkullCm: of((x) => x.lyingDrawnSkullCm),
    byPhase: by((x) => x.drawnHeadPhase),
    byLie: by((x) => `${x.lie.variant}${x.lie.mirror > 0 ? '+' : '-'}`),
    looks: Object.fromEntries(looks.map((n) => [n, { min: Math.min(...list.map((x) => x.drawnLooksCm[n])), under3: list.filter((x) => x.drawnLooksCm[n] < -3).length, lyingMin: Math.min(...list.map((x) => x.lyingLooksCm[n])), lyingUnder3: list.filter((x) => x.lyingLooksCm[n] < -3).length }])),
  };
}
const report = { summary, each };
const out = arg('out');
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1));
console.log(JSON.stringify(summary, null, 1));
