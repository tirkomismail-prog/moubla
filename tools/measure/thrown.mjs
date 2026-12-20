// Riders whose horses are killed under them (stage 4.6, step 5,
// docs/soldiers-plan.md "Скинутий вершник"), measured in Node without a
// browser: the game's Agent (killHorse, takeDamage, integrate, updateAction,
// die, animate) on a stub battle whose horses, grid and separation are the
// game's (Battle.prototype: addCorpseHorse, updateHorses, the trees' grid,
// rebuildGrid, nearby, separate, bump), the realistic body on the realistic
// horse (dist/characters.js, the medium preset) or the procedural ones
// (--low, the lowest preset).
//
// 250 horse deaths under living riders with a seed (--seed, 46501 by
// default; Math.random one stream of its own for each case):
// - ground (200): 50 on each ground, flat; a 13° slope (its way drawn); by
//   trees and rocks (2 to 6 within 0.8 to 5 m); by the map's edge (1 to 6
//   m from it, riding along it or at it); the horse at 0 to 14 m/s (i *
//   7.31 mod 14); a dead horse lying 1.5 to 4 m off in one case of five; a
//   man standing on either side where a full throw would land in one of
//   seven;
// - speed (8): 4.0, 3.9, 14, 15, 17 m/s, backing at 2 m/s, a tree 2.5 m
//   ahead at 12 m/s (the horse's slide cut short), a ring of 24 trees;
// - blows (26): at 12 m/s on each ground, a blow killing him 0.05, 0.3,
//   0.6, 1.0 and 1.25 s into his throw (20); the 5 hit points of his fall
//   killing him at 4, 8, 12 and 14 m/s (4); heavy blows that do not kill at
//   0.05, 0.3, 0.6 and 1.0 s, and an arrow at 0.5 s (2);
// - armed (8): the bench army's riders (a knight with his lance and shield,
//   a horse archer with his bow and shield) at 11 to 14 m/s;
// - crowd (8): at 11 to 14 m/s, nine men about: five standing on and by his
//   path, four walking across it.
// Each rides 20 frames first (60 Hz); then his horse is killed and he is
// followed frame by frame (60 Hz, a step each: updateAction, integrate,
// separate, updateHorses, as Battle.step; his body posed every frame) for
// 2.2 s.
//
// The gauges (each event; then their spread): how long he cannot act (from
// the horse's death until busy() is false, s); the throw's phases (the
// plan's: in the saddle, in the air, rolling and sliding (and how far, m),
// getting up; their sum); his path's length (pos, m), how far he is to the
// side of the horse's way as he lands and as he is up (m); his body
// (gauge.js limbsOf) against the dead horse as it slides and falls (drawn:
// horsePartsPosed) from as he leaves the saddle (gauge.js horseRule, its
// clock from then); the least gap from his body to it from his landing on
// (drawn, m), and from his pelvis to its body as the plan has it (m); the
// landing, the slide's end and where he is up against the living there then
// (m past their radius); his pos off his pelvis over the ground (m, from
// 0.05 s, and before); separation's move of him in a step once he is up
// (m, over 1 s); getting up: his feet planted (sole under 3 cm, ankle slower
// than 0.3 m/s) sliding (cm), the realistic body's knees planted too, the
// soles of the feet he stands on over the ground (cm; on the 13° slope
// apart), his pelvis under the ground; the root's jump as he is thrown
// (against the saddle's frames, cm and degrees) and as he dies in the throw
// (cm; degrees against the last frame alive turned on as it turned, and
// with his own spin) and where he lies then (under the ground,
// in a tree, on a dead horse, the rule of 4.5 on the slope, his things off
// him); a bone's turn in a 60 Hz frame (the medium preset), the procedural
// legs' in a 30 Hz frame; his lowest points under the ground (alive, and
// all through); what he holds (his weapon, his shield on his arm): its box's
// lowest corner over the ground (cm; each apart too) and how long it is
// under it (s), and its turn in the world in a 60 Hz frame from his leaving
// the saddle until he is up (rad, the most); the realistic body's elbows and
// knees (their joints' middles) over the ground (cm, the least); his body
// (limbsOf) into a tree's or a rock's trunk from 0.3 s on while he lives
// (cm, as saddle.mjs measures it); the horse:
// how far it slid along its way (m), whether it lies on ground he could
// walk on and off the trees (and how deep the deepest trunk is in its body
// as it lies, m), the side it lies on against the side he lands on (drawn),
// its root's jump as it dies (cm) and its change of step from frame to
// frame over its first 0.5 s (cm: its braking), its bones' turn in a frame in
// its first 0.3 s (rad), the procedural barrel's middle over the ground (m,
// the least and at the end); how long killHorse took and his pose a frame
// (us). The gauges are this tree's whatever tree runs (--root: the same
// instrument before and after; what needs a throw's plan is null before
// step 5). And what the simulation alone has of each case as one number
// (simDigest: the plan, each frame's pos, hp, action, the horse's place and
// the men's, how he lies), and of all of them: equal for two trees whose
// simulation is the same, whatever their poses.
//
//   node tools/measure/thrown.mjs [--low] [--out FILE] [--seed N] [--root DIR] [--only i,j]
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
const seed = Number(arg('seed')) || 46501;
const ONLY = arg('only') ? new Set(arg('only').split(',').map(Number)) : null;

if (!LOW) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(HERE, '../../dist/characters.js'), 'utf8'), ctx);
  globalThis.window = { __CHARACTER_ASSETS: { soldier: ctx.window.__CHARACTER_ASSETS.soldier, horse: ctx.window.__CHARACTER_ASSETS.horse } };
  globalThis.self = globalThis;
}
const THREE = await import('three');
const ch = await import(`${ROOT}/src/battle/character.js`);
if (!LOW) await ch.loadCharacters();
const { Agent } = await import(`${ROOT}/src/battle/agent.js`);
const { Battle } = await import(`${ROOT}/src/battle/battle.js`);
const G = await import(path.join(HERE, '../../src/battle/gauge.js'));
const { lowest } = await import(path.join(HERE, '../../src/battle/grips.js'));
const { mulberry32 } = await import(`${ROOT}/src/core/rng.js`);
const falls = await import(`${ROOT}/src/battle/falls.js`);
const STEP5 = !!falls.THROW;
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
  walkable(x0, z0, x1, z1) {
    if (Math.abs(x1) > LIM || Math.abs(z1) > LIM) return false;
    const d = Math.hypot(x1 - x0, z1 - z0) || 1e-3;
    return Math.abs(ground.f(x1, z1) - ground.f(x0, z0)) / d <= 1.25;
  },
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
  fx: { spawn() {} },
  sound() {},
  onDeath(a) {
    this.corpses.push(a);
  },
  areEnemies: (a, b) => a.team !== b.team,
};
for (const m of ['releaseHorse', 'addCorpseHorse', 'updateHorses', 'buildObstacleGrid', 'obstaclesNear', 'collideObstacles', 'rebuildGrid', 'nearby', 'separate', 'bump']) battle[m] = Battle.prototype[m];
battle.camera.position.set(0, 1e4, 0);

// ---- the cases ------------------------------------------------------------------------------------

const KINDS = ['flat', 'slope', 'trees', 'edge'];
const ARMED = [
  { weapons: ['lance', 'sword_fine'], shield: 'shield_heater', armor: 'plate', helmet: null, horse: 'destrier' },
  { weapons: ['bow_short', 'sabre'], shield: 'shield_steppe', armor: 'lamellar', helmet: null, horse: 'steppe_horse' },
];
function trees(c, n0 = 2, n1 = 6) {
  const n = n0 + Math.floor(rnd() * (n1 - n0 + 1));
  for (let k = 0; k < n; k++) {
    const rock = rnd() < 0.2;
    const r = rock ? 1.0 * (0.6 + rnd() * 0.6) : 0.35 * (0.8 + rnd() * 0.6);
    const d = r + 0.85 + rnd() * (5 - 0.85);
    const a = rnd() * 2 * Math.PI;
    c.obstacles.push({ x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d, r });
  }
}
function base(i, group, kind, v) {
  const c = { i, group, kind, v, x: 0, z: 0, yaw: rnd() * 2 * Math.PI, slopeDir: 0, obstacles: [], blows: [], hp: null, men: [] };
  if (kind === 'slope') c.slopeDir = rnd() * 2 * Math.PI;
  if (kind === 'trees') trees(c);
  if (kind === 'edge') {
    const off = 1 + rnd() * 5;
    c.x = LIM - off;
    c.z = (rnd() - 0.5) * 40;
    c.yaw = rnd() < 0.5 ? (rnd() < 0.5 ? 0 : Math.PI) : Math.PI / 2 + (rnd() - 0.5) * 0.6;
  }
  return c;
}
const cases = [];
for (let i = 0; i < 200; i++) {
  const c = base(i, 'ground', KINDS[i % 4], (i * 7.31) % 14);
  if (i % 5 === 4) c.dead = { d: 1.5 + rnd() * 2.5, ang: rnd() * 2 * Math.PI, yaw: rnd() * 2 * Math.PI };
  // (a man where a full throw would land, on either side)
  if (i % 7 === 6) {
    const along = Math.min(6, 0.4 * c.v) * 0.234 + 0.875 * c.v * 0.4;
    for (const s of [1, -1]) c.men.push({ along, aside: 1.1 * s, walk: 0 });
  }
  cases.push(c);
}
for (const v of [4.0, 3.9, 14, 15, 17, -2, 12, 12]) {
  const i = cases.length;
  const c = base(i, 'speed', 'flat', v);
  if (i === 206) c.obstacles.push({ x: c.x + Math.sin(c.yaw) * 2.5, z: c.z + Math.cos(c.yaw) * 2.5, r: 0.4 });
  if (i === 207) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const d = 2.2 + 1.6 * (k % 3);
      c.obstacles.push({ x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d, r: 0.35 });
    }
  }
  cases.push(c);
}
for (let g = 0; g < 4; g++) {
  for (const at of [0.05, 0.3, 0.6, 1.0, 1.25]) {
    const c = base(cases.length, 'blows', KINDS[g], 12);
    c.blows.push({ at, dmg: 1000 });
    cases.push(c);
  }
}
for (const v of [4, 8, 12, 14]) {
  const c = base(cases.length, 'blows', 'flat', v);
  c.hp = 3;
  cases.push(c);
}
{
  const c = base(cases.length, 'blows', 'flat', 12);
  for (const at of [0.05, 0.3, 0.6, 1.0]) c.blows.push({ at, dmg: 13 });
  cases.push(c);
  const d = base(cases.length, 'blows', 'flat', 12);
  d.blows.push({ at: 0.5, dmg: 15, arrow: true });
  cases.push(d);
}
for (let k = 0; k < 8; k++) {
  const c = base(cases.length, 'armed', 'flat', 11 + (k % 4));
  c.loadout = ARMED[k % 2];
  cases.push(c);
}
for (let k = 0; k < 8; k++) {
  const c = base(cases.length, 'crowd', 'flat', 11 + (k % 4));
  for (let m = 0; m < 5; m++) c.men.push({ along: 2 + rnd() * 8, aside: (rnd() - 0.5) * 5, walk: 0 });
  for (let m = 0; m < 4; m++) c.men.push({ along: 3 + rnd() * 7, aside: (m % 2 ? 1 : -1) * (2 + rnd() * 2), walk: (m % 2 ? -1 : 1) * (1 + rnd() * 1.5) });
  cases.push(c);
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
  const leg = name === 'foot_l' ? r.legL : r.legR;
  return out.fromArray([0, -0.9, 0]).applyMatrix4(leg.matrixWorld);
}
const POINTS = ['head', 'pelvis', 'hand_l', 'hand_r', 'foot_l', 'foot_r'];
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
const DT = 1 / 60;
const FRAMES = 132;
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r3 = (x) => (x == null || !Number.isFinite(x) ? x ?? null : +x.toFixed(3));
// (the dead horse's body lying, in its frame: falls.js DEAD_ACROSS, DEAD_ALONG)
const DEAD_ACROSS = [-0.65, 0.95];
const DEAD_ALONG = [-0.1, 1.4];
function boxGap(h, cx, cz, x, z, fd) {
  const s = Math.sin(h.yaw);
  const c = Math.cos(h.yaw);
  const rx = x - cx;
  const rz = z - cz;
  const lat = rx * c - rz * s - fd * DEAD_ACROSS[0];
  const alg = rx * s + rz * c - DEAD_ALONG[0];
  const dx = Math.max(0, Math.abs(lat) - DEAD_ACROSS[1]);
  const dz = Math.max(0, Math.abs(alg) - DEAD_ALONG[1]);
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
  return -Math.min(DEAD_ACROSS[1] - Math.abs(lat), DEAD_ALONG[1] - Math.abs(alg));
}
function slideAt(d, T, t) {
  if (!d || !(T > 0)) return 0;
  const x = t >= T ? 1 : t <= 0 ? 0 : t / T;
  return d * x * (2 - x);
}

// (the lowest corner of the boxes of the things in his hands over the
// ground (m): his weapon, his shield on his arm; null: none)
const IM = new THREE.Matrix4();
function itemLow(a, only = -1) {
  let low = Infinity;
  const items = [a.weaponMesh, a.activeShield && a.activeShield() ? a.shieldMesh : null];
  for (let j = 0; j < 2; j++) {
    const m = items[j];
    if (only >= 0 && j !== only) continue;
    if (!m || !m.parent) continue;
    const geo = m.userData.prop && m.userData.prop.geo;
    if (!geo) continue;
    if (!geo.boundingBox) geo.computeBoundingBox();
    m.updateWorldMatrix(true, false);
    const space = m.userData.space;
    if (space) {
      space.updateWorldMatrix(true, false);
      IM.multiplyMatrices(space.matrixWorld, m.matrixWorld);
    } else IM.copy(m.matrixWorld);
    low = Math.min(low, lowest(ground.f, geo.boundingBox, IM));
  }
  return low === Infinity ? null : low;
}

function runCase(c) {
  Math.random = mulberry32(seed * 1000 + c.i);
  setGround(c);
  battle.corpses.length = 0;
  battle.looseHorses.length = 0;
  battle.deadHorses.length = 0;
  battle.agents.length = 0;
  battle.risen.length = 0;
  battle.time = 0;
  const a = new Agent(battle, { team: 0, x: c.x, z: c.z, yaw: c.yaw, loadout: c.loadout || { weapons: ['sword_fine'], shield: 'shield_heater', armor: c.i % 3 === 0 ? 'mail' : 'padded', helmet: null, horse: 'courser' } });
  a.id = 200000 + c.i;
  a.pos.y = ground.f(c.x, c.z);
  a.horse.yaw = c.yaw;
  a.yaw = c.yaw;
  battle.scene.add(a.rig.root);
  battle.agents.push(a);
  if (c.dead) {
    const o = new Agent(battle, { team: 0, x: c.x, z: c.z, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null, horse: 'courser' } });
    const { d, ang } = c.dead;
    o.pos.set(c.x + Math.sin(ang) * d, 0, c.z + Math.cos(ang) * d);
    o.pos.y = ground.f(o.pos.x, o.pos.z);
    o.horse.yaw = c.dead.yaw;
    o.horse.speed = 0;
    o.hp = 1e6;
    o.killHorse(null);
    if (o.throwPlan) o.throwPlan.on = false;
    o.setAction('idle');
    o.pos.set(1e4, 0, 1e4);
    battle.scene.remove(o.rig.root);
    for (let k = 0; k < 40; k++) battle.updateHorses(DT);
  }
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  const lx = fz;
  const lz = -fx;
  // the men about him (team 0, his own side: no blows), placed by where he
  // is as his horse dies
  const men = c.men.map((m, j) => {
    const x = new Agent(battle, { team: 0, x: c.x + fx * m.along + lx * m.aside, z: c.z + fz * m.along + lz * m.aside, yaw: c.yaw, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
    x.id = 300000 + c.i * 20 + j;
    x.pos.y = ground.f(x.pos.x, x.pos.z);
    battle.agents.push(x);
    battle.scene.remove(x.rig.root);
    x.walk = m.walk;
    return x;
  });
  // ride (started back so he is where the case puts him as it dies)
  a.ride.throttle = Math.abs(c.v) > 0.5 ? 1 : 0;
  a.pos.x = c.x - fx * c.v * DT * 20;
  a.pos.z = c.z - fz * c.v * DT * 20;
  const roots = [];
  const hroots = [];
  let rideClean = true;
  for (let k = 0; k < 20; k++) {
    a.horse.speed = c.v;
    a.horse.yaw = c.yaw;
    a.ride.turn = 0;
    battle.time += DT;
    const wx = a.pos.x;
    const wz = a.pos.z;
    a.integrate(DT);
    // (pushed off a tree in the last frames: no straight ride to measure a
    // jump against)
    if (k >= 17 && Math.abs(Math.hypot(a.pos.x - wx, a.pos.z - wz) - Math.abs(c.v) * DT) > 0.01) rideClean = false;
    a.horse.speed = c.v;
    if (a.horse.rig.skinned) a.horse.rig.frameNo = 0;
    poseAll(a);
    roots.push({ r: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone() });
    a.horse.rig.root.updateMatrixWorld(true);
    hroots.push(a.horse.rig.root.position.clone());
  }
  const k = new Agent(battle, { team: 1, x: a.pos.x + lx * 1.5, z: a.pos.z + lz * 1.5, loadout: { weapons: ['sword_fine'], shield: null, armor: 'padded', helmet: null } });
  const h = a.horse;
  const place = a.pos.clone();
  const limbs0 = G.limbsOf(a);
  if (c.hp != null) a.hp = c.hp;
  // (separation's move of him in each step)
  let sepMove = null;
  const sepOrig = battle.separate;
  battle.separate = function () {
    const x = a.pos.x;
    const z = a.pos.z;
    sepOrig.call(this);
    sepMove = Math.hypot(a.pos.x - x, a.pos.z - z);
  };
  // (the grid as the step that kills it has it: the living about, falls.js;
  // the men walking already)
  for (const m of men) m.vel.set(lx * m.walk, 0, lz * m.walk);
  battle.rebuildGrid();
  const t0 = performance.now();
  a.killHorse(k);
  const killUs = (performance.now() - t0) * 1000;
  const tp = STEP5 && a.throwPlan && a.throwPlan.thrown ? { ...a.throwPlan } : null;
  const out = { i: c.i, group: c.group, kind: c.kind, v: r3(c.v), killUs: +killUs.toFixed(1), rideClean };
  if (tp) {
    out.plan = { kind: tp.kind, tries: tp.tries, slow: tp.slow, living: tp.living, flip: tp.flip, ts: r3(tp.ts), air: r3(tp.tl - tp.ts), roll: r3(tp.te - tp.tl), rise: r3(1.3 - tp.te), sum: tp.ts + (tp.tl - tp.ts) + (tp.te - tp.tl) + (1.3 - tp.te), slideM: r3(Math.hypot(tp.ex - tp.lx, tp.ez - tp.lz)), vf: r3(tp.vf), u: r3(tp.u), vy: r3(tp.vy), hd: r3(tp.hd), ht: r3(tp.ht), n: tp.n };
  }
  // (what the simulation alone has of him, his horse and the men about, as
  // one number: the plan, then each frame, then how he lies; the pose must
  // not change it)
  let sim = tp ? Object.values(tp).join(',') : '';
  const tl = tp ? tp.tl : 0.5;
  const ts = tp ? tp.ts : 0.1;
  const te = tp ? tp.te : 0.9;
  const frames = [];
  const tops = turners(a);
  let prevQ = tops.map((o) => o.quaternion.clone());
  let lowLegs = a.body ? null : [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
  let busyUntil = null;
  let diedAt = null;
  let blowsShortened = false;
  let poseUs = 0;
  let poseN = 0;
  let turnMax = 0;
  let lowLegMax = 0;
  let launch = null;
  const rule = { into: -Infinity, deeper: -Infinity, late: -Infinity };
  // (the realistic horse's bones: their turn in a frame in its first 0.3 s
  // dead, the most; the procedural one's body and legs)
  const hbones = h.rig.skinned ? Object.values(h.rig.bones) : [h.rig.body, ...h.rig.legs];
  let hq = hbones.map((o) => o.quaternion.clone());
  let horseTurn = 0;
  let t = 0;
  for (let f = 0; f < FRAMES; f++) {
    battle.time += DT;
    battle.rebuildGrid();
    for (const m of men) {
      if (!m.alive) continue;
      m.vel.set(lx * m.walk, 0, lz * m.walk);
      m.move.x = 0;
      m.move.z = 0;
    }
    for (const x of battle.agents) if (x.alive) x.updateAction(DT);
    for (const b of c.blows) {
      if (!b.done && t + DT >= b.at - 1e-9 && a.alive) {
        b.done = true;
        const was = a.action.s;
        a.takeDamage(b.dmg, k, b.arrow ? 'pierce' : 'cut', b.arrow ? {} : { push: [lx * 1.1, lz * 1.1] });
        if (a.alive && was === 'thrown' && a.action.s !== 'thrown') blowsShortened = true;
        if (a.alive && !STEP5 && a.action.s === 'stun') blowsShortened = true;
      }
    }
    for (const x of battle.agents) {
      if (x.walk && x.alive) {
        x.pos.x += x.vel.x * DT;
        x.pos.z += x.vel.z * DT;
        x.pos.y = ground.f(x.pos.x, x.pos.z);
        continue;
      }
      x.integrate(DT);
    }
    battle.rebuildGrid();
    sepMove = null;
    battle.separate();
    battle.updateHorses(DT);
    t += DT;
    sim += `;${a.pos.x},${a.pos.y},${a.pos.z},${a.vel.x},${a.vel.z},${a.hp},${a.alive},${a.action.s},${a.radius},${h.pos.x},${h.pos.z},${h.deadT},${h.fallDir}`;
    for (const m of men) sim += `,${m.pos.x},${m.pos.z}`;
    if (a.alive && busyUntil == null && !a.busy()) busyUntil = t;
    if (!a.alive && diedAt == null) diedAt = t;
    const p0 = performance.now();
    poseAll(a);
    if (a.alive || !a.settled) {
      poseUs += (performance.now() - p0) * 1000;
      poseN++;
    }
    h.rig.root.updateMatrixWorld(true);
    if (h.rig.skinned) h.rig.frameNo = 0;
    if (t <= 0.3 + 1e-9) for (let j = 0; j < hbones.length; j++) horseTurn = Math.max(horseTurn, hbones[j].quaternion.angleTo(hq[j]));
    hq = hbones.map((o) => o.quaternion.clone());
    const fr = { t, alive: a.alive, thrown: a.alive && (a.action.s === 'thrown' || a.action.s === 'stun'), pos: a.pos.clone(), root: a.rig.root.position.clone(), q: a.rig.root.quaternion.clone(), sep: sepMove, hroot: h.rig.root.position.clone() };
    for (const n of POINTS) fr[n] = bone(a, n);
    // (the realistic body's knees; what he holds, its box's lowest corner
    // over the ground (m))
    if (a.body) for (const n of ['calf_l', 'calf_r', 'ball_l', 'ball_r']) fr[n] = bone(a, n);
    fr.itemLow = itemLow(a);
    fr.itemLows = [itemLow(a, 0), itemLow(a, 1)];
    // (what he holds, its turn in the world since the frame before, rad)
    fr.itemQ = [a.weaponMesh, a.activeShield && a.activeShield() ? a.shieldMesh : null].map((m) => (m && m.parent ? m.getWorldQuaternion(new THREE.Quaternion()) : null));
    if (a.body) for (const n of ['lowerarm_l', 'lowerarm_r']) fr[n] = bone(a, n);
    fr.limbs = G.limbsOf(a);
    fr.parts = G.horsePartsPosed(h);
    // (the procedural barrel's middle over the ground under it: gauge.js
    // LOW_HORSE_PARTS, 1.3 m up its body)
    if (!h.rig.skinned) {
      const b = new THREE.Vector3(0, 1.3, 0).applyMatrix4(h.rig.body.matrixWorld);
      fr.barrel = b.y - ground.f(b.x, b.z);
    }
    // (its head in its root's frame, how high: the realistic one's head
    // bone (its bones in that frame already), the procedural one's (gauge.js
    // LOW_HORSE_PARTS); its roll apart)
    if (h.rig.skinned) fr.horseHead = new THREE.Vector3().setFromMatrixPosition(h.rig.bones.head.matrixWorld).y;
    else fr.horseHead = h.rig.root.worldToLocal(new THREE.Vector3(0, 2.07, 1.16).applyMatrix4(h.rig.body.matrixWorld)).y;
    fr.men = men.map((m) => [m.pos.x, m.pos.z, m.radius]);
    for (let j = 0; j < tops.length; j++) {
      const turn = tops[j].quaternion.angleTo(prevQ[j]);
      // (the landing frame apart: the plan's own break)
      if (Math.abs(t - tl) > DT + 1e-9 && turn > turnMax) {
        turnMax = turn;
        out.boneTurnOf = `${a.body ? TURNERS_MED[j] : j}@${t.toFixed(3)}`;
      }
    }
    prevQ = tops.map((o) => o.quaternion.clone());
    if (!a.body && f % 2 === 1) {
      const now = [a.rig.legL.quaternion.clone(), a.rig.legR.quaternion.clone()];
      for (let j = 0; j < 2; j++) lowLegMax = Math.max(lowLegMax, now[j].angleTo(lowLegs[j]));
      lowLegs = now;
    }
    if (launch == null && t >= ts - 1e-9) launch = G.pairGaps(fr.limbs, fr.parts);
    if (launch && a.alive && t <= 1.3) G.horseRule(launch, G.pairGaps(fr.limbs, fr.parts), t - ts, rule);
    frames.push(fr);
  }
  battle.separate = sepOrig;
  out.helplessS = busyUntil == null ? null : r3(busyUntil);
  out.blowsShortened = c.blows.some((b) => b.dmg < 100) ? blowsShortened : null;
  out.diedAt = diedAt == null ? null : r3(diedAt);
  out.poseUs = +(poseUs / Math.max(1, poseN)).toFixed(1);
  // the root's jump as he is thrown: the first frame against the saddle's
  // last two (cm, degrees more than the frame before turned)
  {
    const [p2, p1] = roots.slice(-2);
    const f0 = frames[0];
    const guess = p1.r.clone().multiplyScalar(2).sub(p2.r);
    out.throwRootJumpCm = r3(f0.root.distanceTo(guess) * 100);
    out.throwRootTurnDeg = r3((Math.abs(f0.q.angleTo(p1.q) - p1.q.angleTo(p2.q)) * 180) / Math.PI);
    const [h2, h1] = hroots.slice(-2);
    out.horseRootJumpCm = r3(frames[0].hroot.distanceTo(h1.clone().multiplyScalar(2).sub(h2)) * 100);
    // (its root's change of step from frame to frame over its first 0.5 s:
    // the most, cm; braking at a m/s² it is a / 3600 m)
    {
      const hr = [h2, h1, ...frames.filter((x) => x.t <= 0.5 + 1e-9).map((x) => x.hroot)];
      let most = 0;
      for (let j = 2; j < hr.length; j++) most = Math.max(most, hr[j].clone().sub(hr[j - 1]).sub(hr[j - 1].clone().sub(hr[j - 2])).setY(0).length());
      out.horseBrakeCm = r3(most * 100);
    }
    // (his pelvis' speed in the first frames against the plan's: the horse's
    // slide's in the saddle)
    if (tp) {
      const v = frames[1].pelvis.clone().sub(frames[0].pelvis).setY(0).length() / DT;
      const want = Math.abs((slideAt(tp.hd, tp.ht, 2 * DT) - slideAt(tp.hd, tp.ht, DT)) / DT);
      out.pelvisV0 = r3(v);
      out.pelvisV0Ratio = want > 0.5 ? r3(v / want) : null;
    }
  }
  // the path, how far aside, pos off the pelvis
  const upto = frames.findIndex((x) => x.t > 1.3 + 1e-9);
  const thrownFrames = frames.slice(0, upto < 0 ? frames.length : upto);
  let path = 0;
  for (let j = 1; j < thrownFrames.length; j++) if (thrownFrames[j].alive) path += thrownFrames[j].pos.distanceTo(thrownFrames[j - 1].pos);
  path += frames[0].pos.distanceTo(place);
  out.pathM = r3(path);
  const aside = (p) => Math.abs((p.x - place.x) * lx + (p.z - place.z) * lz);
  const at = (tt) => frames.reduce((x, y) => (Math.abs(y.t - tt) < Math.abs(x.t - tt) ? y : x));
  const fl = at(tl);
  const fe = at(te);
  const fu = at(1.3);
  out.asideLand = r3(aside(fl.pos));
  out.asideUp = r3(aside(fu.pos));
  // (in the saddle; from leaving it until he gets up; getting up; and up,
  // standing, 0.3 s on: the body's own standing offset)
  let posPelvis = 0;
  let posPelvisEarly = 0;
  let posPelvisRise = 0;
  let posPelvisUp = null;
  for (const fr of frames) {
    if (!fr.alive || !(fr.t < 1.3 - 1e-9 || fr.t > 1.6 - 1e-9)) continue;
    const d = Math.hypot(fr.pelvis.x - fr.pos.x, fr.pelvis.z - fr.pos.z);
    if (fr.t > 1.6 - 1e-9) posPelvisUp = Math.max(posPelvisUp ?? 0, d);
    else if (fr.t >= te - 1e-9) posPelvisRise = Math.max(posPelvisRise, d);
    else if (fr.t >= ts - 1e-9) posPelvis = Math.max(posPelvis, d);
    else posPelvisEarly = Math.max(posPelvisEarly, d);
  }
  out.posPelvisM = r3(posPelvis);
  out.posPelvisEarlyM = r3(posPelvisEarly);
  out.posPelvisRiseM = r3(posPelvisRise);
  out.posPelvisUpM = r3(posPelvisUp);
  out.horseInto = r3(rule.into);
  out.horseDeeper = r3(rule.deeper);
  out.horseLate = r3(rule.late);
  // the gap to the dead horse from his landing to 1.3 s: drawn (his body
  // against its parts), and his pelvis against its body as the plan has it
  // (as it slides, its side as it lies)
  let gapDrawn = Infinity;
  let gapPlan = Infinity;
  for (const fr of thrownFrames) {
    if (fr.t < tl - 1e-9) continue;
    gapDrawn = Math.min(gapDrawn, ...G.pairGaps(fr.limbs, fr.parts).flat());
    const w = slideAt(h.slideD || 0, h.slideT || 0, fr.t);
    const cx = (h.x0 ?? place.x) + Math.sin(h.yaw) * w;
    const cz = (h.z0 ?? place.z) + Math.cos(h.yaw) * w;
    gapPlan = Math.min(gapPlan, boxGap(h, cx, cz, fr.pos.x, fr.pos.z, h.fallDir || 1));
  }
  out.landGapDrawnM = r3(gapDrawn);
  out.landGapPlanM = r3(gapPlan);
  // the living about: the landing, the slide's end and where he is up
  if (men.length) {
    const gapMen = (fr) => Math.min(...fr.men.map(([x, z, r]) => Math.hypot(fr.pos.x - x, fr.pos.z - z) - r));
    out.livingLandM = r3(gapMen(fl));
    out.livingEndM = r3(gapMen(fe));
    out.livingUpM = r3(gapMen(fu));
  }
  // separation once he is up (1 s): the most it moved him in a step
  let sep = 0;
  for (const fr of frames) if (fr.t > (busyUntil ?? 99) - 1e-9 && fr.t <= (busyUntil ?? 99) + 1 && fr.sep != null) sep = Math.max(sep, fr.sep);
  out.sepMaxCm = busyUntil == null ? null : r3(sep * 100);
  // getting up: planted feet sliding, the pelvis under the ground; on the
  // slope the soles as he stands
  if (a.alive) {
    let footSlide = 0;
    let pelvisLow = Infinity;
    for (let j = 1; j < thrownFrames.length; j++) {
      const fr = thrownFrames[j];
      const pf = thrownFrames[j - 1];
      if (fr.t < te - 1e-9) continue;
      pelvisLow = Math.min(pelvisLow, fr.pelvis.y - ground.f(fr.pelvis.x, fr.pelvis.z));
      for (const n of ['foot_l', 'foot_r']) {
        const sole = fr[n].y - ground.f(fr[n].x, fr[n].z);
        const speed = fr[n].distanceTo(pf[n]) / DT;
        if (sole < 0.03 + (a.body ? 0.1 : 0) && speed < 0.3) footSlide = Math.max(footSlide, Math.hypot(fr[n].x - pf[n].x, fr[n].z - pf[n].z));
      }
    }
    out.riseFootSlideCm = r3(footSlide * 100);
    // (the realistic body's knees planted on the ground (under 13 cm, slower
    // than 0.3 m/s) as he gets up, sliding (cm); the soles of the feet he
    // stands on (planted, the toes 4 cm under the ankle at least) over the
    // ground as he gets up (cm: the ankle less its height standing))
    if (a.body) {
      let kneeSlide = 0;
      let soleLo = Infinity;
      let soleHi = -Infinity;
      const ankle = a.body.t.ankleY * a.body.k;
      for (let j = 1; j < thrownFrames.length; j++) {
        const fr = thrownFrames[j];
        const pf = thrownFrames[j - 1];
        if (fr.t < te - 1e-9) continue;
        for (const n of ['calf_l', 'calf_r']) {
          const h = fr[n].y - ground.f(fr[n].x, fr[n].z);
          if (h < 0.13 && fr[n].distanceTo(pf[n]) / DT < 0.3) kneeSlide = Math.max(kneeSlide, Math.hypot(fr[n].x - pf[n].x, fr[n].z - pf[n].z));
        }
        for (const n of ['foot_l', 'foot_r']) {
          const sole = fr[n].y - ground.f(fr[n].x, fr[n].z) - ankle;
          if (fr[n].y - fr[n === 'foot_l' ? 'ball_l' : 'ball_r'].y < 0.04) continue;
          if (sole < 0.1 && fr[n].distanceTo(pf[n]) / DT < 0.3) {
            soleLo = Math.min(soleLo, sole);
            soleHi = Math.max(soleHi, sole);
          }
        }
      }
      out.riseKneeSlideCm = r3(kneeSlide * 100);
      out.riseSoleLoCm = soleLo === Infinity ? null : r3(soleLo * 100);
      out.riseSoleHiCm = soleHi === -Infinity ? null : r3(soleHi * 100);
    }
    out.risePelvisLowM = r3(pelvisLow);
    const last = frames[frames.length - 1];
    out.standSoleCm = r3(Math.min(...['foot_l', 'foot_r'].map((n) => (last[n].y - ground.f(last[n].x, last[n].z)) * 100)));
  }
  // dead in the throw: the root's jump as he dies (the death frame against
  // the two before), where he lies
  if (diedAt != null && diedAt > 0) {
    const d = frames.findIndex((x) => !x.alive);
    if (d >= 2) {
      const [f0, f1, f2] = [frames[d - 2], frames[d - 1], frames[d]];
      // (as step 4: the fall's first frame less its own speed since, against
      // the last frame alive; and the speed's break: against that frame
      // carried on at the speed it had)
      const f3 = frames[d + 1];
      const start = f2.root.clone().sub(f3.root).add(f2.root);
      out.deathRootJumpCm = r3(start.distanceTo(f1.root) * 100);
      // (the turn: against the last frame alive turned on as it turned
      // the frame before; and as it was, his own spin then included)
      const spun = f1.q.clone().multiply(f0.q.clone().invert()).multiply(f1.q);
      out.deathRootTurnDeg = r3((f2.q.angleTo(spun) * 180) / Math.PI);
      out.deathRootSpinDeg = r3((f2.q.angleTo(f1.q) * 180) / Math.PI);
      out.deathRootKinkCm = r3(f2.root.distanceTo(f1.root.clone().multiplyScalar(2).sub(f0.root)) * 100);
      out.deathRootKinkDeg = r3((Math.abs(f2.q.angleTo(f1.q) - f1.q.angleTo(f0.q)) * 180) / Math.PI);
    }
  }
  if (!a.alive) {
    const last = frames[frames.length - 1];
    const under = {};
    for (const n of POINTS) under[n] = r3((last[n].y - ground.f(last[n].x, last[n].z)) * 100);
    out.lieOverCm = under;
    out.lieInTrunk = POINTS.some((n) => c.obstacles.some((o) => Math.hypot(last[n].x - o.x, last[n].z - o.z) < o.r));
    out.lieOnDeadHorse = POINTS.some((n) => battle.deadHorses.some((dh) => falls.inDeadHorse(dh, last[n].x, last[n].z, 0)));
    if (a.drops) {
      const limbs = G.limbsOf(a);
      let far = 0;
      for (const d of a.drops.list) {
        const cc = d.centre.clone().applyQuaternion(d.h.quaternion).add(d.h.position);
        const near = Math.min(...limbs.map((l) => G.segSeg(l.a.clone().setY(0), l.b.clone().setY(0), cc.clone().setY(0), cc.clone().setY(0)).d));
        far = Math.max(far, near);
      }
      out.itemsFarM = r3(far);
    }
  }
  // (alive: the lowest of him and of what he holds over the ground)
  {
    const low = {};
    for (const n of POINTS) low[n] = Infinity;
    let item = Infinity;
    let itemUnder = 0;
    for (const fr of frames) {
      if (!fr.alive) continue;
      for (const n of POINTS) low[n] = Math.min(low[n], fr[n].y - ground.f(fr[n].x, fr[n].z));
      if (fr.itemLow != null) {
        item = Math.min(item, fr.itemLow);
        if (fr.itemLow < -0.01) itemUnder += DT;
      }
    }
    out.lowAliveCm = Object.fromEntries(POINTS.map((n) => [n, low[n] === Infinity ? null : r3(low[n] * 100)]));
    out.itemLowCm = item === Infinity ? null : r3(item * 100);
    out.itemUnderS = r3(itemUnder);
  }
  // (what he holds turning, from his leaving the saddle until he is up:
  // the most in a 60 Hz frame, rad, his weapon and his shield; the
  // realistic body's elbows and knees (the joints' middles) over the
  // ground, the least, cm; his body (gauge.js limbsOf) into a tree's or a
  // rock's trunk from 0.3 s on (the gap in the ground's plane less the
  // capsule's and the trunk's radius, as saddle.mjs's): the most, cm)
  {
    const turn = [0, 0];
    const turnAt = [0, 0];
    let elbow = Infinity;
    let knee = Infinity;
    let trunk = -Infinity;
    for (let j = 0; j < frames.length; j++) {
      const fr = frames[j];
      if (!fr.alive || fr.t > 1.3 + 1e-9 || fr.t < ts - 1e-9) continue;
      const pr = frames[j - 1];
      if (pr && pr.alive) {
        for (let i = 0; i < 2; i++) {
          const q = fr.itemQ[i] && pr.itemQ[i] ? fr.itemQ[i].angleTo(pr.itemQ[i]) : 0;
          if (q > turn[i]) {
            turn[i] = q;
            turnAt[i] = fr.t;
          }
        }
      }
      if (a.body) {
        for (const n of ['lowerarm_l', 'lowerarm_r']) elbow = Math.min(elbow, fr[n].y - ground.f(fr[n].x, fr[n].z));
        for (const n of ['calf_l', 'calf_r']) knee = Math.min(knee, fr[n].y - ground.f(fr[n].x, fr[n].z));
      }
      if (fr.t >= 0.3 - 1e-9) {
        for (const l of fr.limbs) {
          for (const o of c.obstacles) {
            const d = G.segSeg(l.a.clone().setY(0), l.b.clone().setY(0), new THREE.Vector3(o.x, 0, o.z), new THREE.Vector3(o.x, 0, o.z)).d;
            trunk = Math.max(trunk, o.r + l.r - d);
          }
        }
      }
    }
    // (and each one's lowest corner over the ground, alive, cm)
    for (let i = 0; i < 2; i++) {
      const lows = frames.filter((x) => x.alive && x.itemLows[i] != null).map((x) => x.itemLows[i]);
      out[i ? 'shieldLowCm' : 'weaponLowCm'] = lows.length ? r3(Math.min(...lows) * 100) : null;
    }
    out.itemTurnAt = turnAt.map((x) => r3(x));
    out.weaponTurnRad = a.weaponMesh ? r3(turn[0]) : null;
    out.shieldTurnRad = a.shieldMesh ? r3(turn[1]) : null;
    if (a.body) {
      out.elbowLowCm = r3(elbow * 100);
      out.kneeLowCm = r3(knee * 100);
    }
    out.trunkInCm = c.obstacles.length ? r3(Math.max(0, trunk) * 100) : null;
  }
  // (and of his whole body: the lowest of the capsules round his bones,
  // gauge.js limbsOf, their surface over the ground under each end, cm;
  // alive, and all through)
  {
    let alive = Infinity;
    let all = Infinity;
    let of = null;
    for (const fr of frames) {
      for (const l of fr.limbs) {
        const low = Math.min(l.a.y - ground.f(l.a.x, l.a.z), l.b.y - ground.f(l.b.x, l.b.z)) - l.r;
        if (low < all) {
          all = low;
          of = `${l.name}@${fr.t.toFixed(3)}`;
        }
        if (fr.alive) alive = Math.min(alive, low);
      }
    }
    out.lowShapeCm = r3(all * 100);
    out.lowShapeOf = of;
    out.lowShapeAliveCm = alive === Infinity ? null : r3(alive * 100);
  }
  // the lowest of him under the ground while he is thrown and as he dies
  {
    const low = {};
    for (const n of POINTS) low[n] = Infinity;
    for (const fr of frames) for (const n of POINTS) low[n] = Math.min(low[n], fr[n].y - ground.f(fr[n].x, fr[n].z));
    out.lowCm = Object.fromEntries(POINTS.map((n) => [n, r3(low[n] * 100)]));
  }
  out.boneTurnMax = r3(turnMax);
  if (!a.body) out.lowLegMax = r3(lowLegMax);
  // the horse: its slide, where it lies, its side against his
  {
    const slid = (h.pos.x - place.x) * fx + (h.pos.z - place.z) * fz;
    out.horseSlideM = r3(slid);
    out.horseSlideWant = r3(Math.min(0.4 * Math.abs(c.v), 6));
    // (off the trunks where it lies; or no nearer them than where it died)
    const roomAt = (x, z) => Math.min(Infinity, ...c.obstacles.map((o) => boxGap(h, x, z, o.x, o.z, h.fallDir || 1) - o.r - 0.1));
    const room = roomAt(h.pos.x, h.pos.z);
    out.horseClearOfTrunks = room >= -1e-9;
    out.horseNoNearer = room >= Math.min(0, roomAt(place.x, place.z)) - 1e-9;
    // (how deep the deepest trunk is in its body as it lies, m: 0 none)
    out.horseTrunkInM = r3(Math.max(0, -Math.min(Infinity, ...c.obstacles.map((o) => boxGap(h, h.pos.x, h.pos.z, o.x, o.z, h.fallDir || 1) - o.r))));
    out.horseOnWalkable = terrain.walkable(place.x, place.z, h.pos.x, h.pos.z) && Math.abs(h.pos.x) < LIM && Math.abs(h.pos.z) < LIM;
    const lastParts = frames[frames.length - 1].parts;
    const barrel = lastParts[0].a.clone().add(lastParts[0].b).multiplyScalar(0.5);
    const hs = Math.sign((barrel.x - place.x) * lx + (barrel.z - place.z) * lz);
    const ms = Math.sign((fl.pelvis.x - place.x) * lx + (fl.pelvis.z - place.z) * lz);
    out.horseSideOpposite = hs !== 0 && ms !== 0 ? hs !== ms : null;
    if (!h.rig.skinned) {
      const bl = frames.filter((x) => x.barrel != null).map((x) => x.barrel);
      out.barrelLowM = r3(Math.min(...bl));
      out.barrelEndM = r3(bl[bl.length - 1]);
    }
    out.horseBoneTurn = r3(horseTurn);
    // (its head dropped in its first 0.6 s: the most, m)
    out.horseHeadDropM = r3(Math.max(...frames.filter((x) => x.t <= 0.6 + 1e-9).map((x) => frames[0].horseHead - x.horseHead)));
  }
  if (!a.alive) sim += `;${Object.values(a.fallPlan).join(',')};${a.fallTime};${a.lieAt ? Array.from(a.lieAt).join(',') : ''}`;
  let hash = 0x811c9dc5;
  for (let j = 0; j < sim.length; j++) hash = Math.imul(hash ^ sim.charCodeAt(j), 16777619);
  out.simDigest = (hash >>> 0).toString(16);
  return out;
}

const results = [];
const t0 = Date.now();
for (const c of cases) {
  if (ONLY && !ONLY.has(c.i)) continue;
  try {
    results.push(runCase(c));
  } catch (e) {
    results.push({ i: c.i, group: c.group, error: String(e && e.stack) });
  }
}
const ok = results.filter((r) => !r.error);
const vals = (k, f = () => true) => ok.filter(f).map((r) => r[k]).filter((x) => x != null && Number.isFinite(x));
const spread = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, min: r3(s[0]), p10: r3(q(0.1)), p50: r3(q(0.5)), p90: r3(q(0.9)), max: r3(s[s.length - 1]) };
};
const fast = (r) => r.plan && !r.plan.slow;
const summary = {
  tree: ROOT,
  // (every case's simDigest as one: equal for two trees whose simulation is the same)
  simDigest: (() => {
    let x = 0x811c9dc5;
    const all = results.map((r) => r.simDigest || r.error || '').join(';');
    for (let j = 0; j < all.length; j++) x = Math.imul(x ^ all.charCodeAt(j), 16777619);
    return (x >>> 0).toString(16);
  })(),
  preset: LOW ? 'lowest' : 'medium',
  cases: results.length,
  errors: results.filter((r) => r.error).length,
  seconds: (Date.now() - t0) / 1000,
  helplessS: spread(vals('helplessS')),
  helpless13: ok.filter((r) => r.helplessS != null && Math.abs(r.helplessS - 1.3) <= DT + 1e-9).length,
  helplessN: ok.filter((r) => r.helplessS != null).length,
  blowsShortened: ok.filter((r) => r.blowsShortened === true).length,
  plan: STEP5
    ? {
        kinds: ok.reduce((m, r) => ((m[r.plan.kind] = (m[r.plan.kind] || 0) + 1), m), {}),
        living0: ok.filter((r) => r.plan.living === 0).length,
        flip: ok.filter((r) => r.plan.flip).length,
        sumExact: ok.filter((r) => Math.abs(r.plan.sum - 1.3) < 1e-12).length,
        fastTs: spread(ok.filter(fast).map((r) => r.plan.ts)),
        fastAir: spread(ok.filter(fast).map((r) => r.plan.air)),
        fastRoll: spread(ok.filter(fast).map((r) => r.plan.roll)),
        fastRise: spread(ok.filter(fast).map((r) => r.plan.rise)),
        slideM: spread(ok.filter(fast).map((r) => r.plan.slideM)),
        tries: spread(ok.map((r) => r.plan.tries)),
        vy: spread(ok.filter(fast).map((r) => r.plan.vy)),
      }
    : null,
  pathM: spread(vals('pathM')),
  asideLand: spread(vals('asideLand', (r) => r.v >= 4)),
  asideUp: spread(vals('asideUp')),
  horseInto: spread(vals('horseInto')),
  horseDeeper: spread(vals('horseDeeper')),
  horseLate: spread(vals('horseLate')),
  horseRuleBroken: ok.filter((r) => r.horseInto > 0 || r.horseDeeper > 0 || r.horseLate > 0).length,
  landGapDrawnM: spread(vals('landGapDrawnM')),
  landGapDrawnUnder03: ok.filter((r) => r.landGapDrawnM < 0.3).length,
  landGapPlanM: spread(vals('landGapPlanM')),
  landGapPlanUnder03: ok.filter((r) => r.landGapPlanM < 0.3).length,
  livingLandM: spread(vals('livingLandM')),
  livingUpM: spread(vals('livingUpM')),
  livingUnder05: ok.filter((r) => r.livingLandM != null && Math.min(r.livingLandM, r.livingEndM, r.livingUpM) < 0.5).length,
  livingN: ok.filter((r) => r.livingLandM != null).length,
  posPelvisM: spread(vals('posPelvisM')),
  posPelvisEarlyM: spread(vals('posPelvisEarlyM')),
  posPelvisRiseM: spread(vals('posPelvisRiseM')),
  posPelvisUpM: spread(vals('posPelvisUpM')),
  sepMaxCm: spread(vals('sepMaxCm')),
  sepCrowdMaxCm: spread(vals('sepMaxCm', (r) => r.group === 'crowd' || r.livingLandM != null)),
  riseFootSlideCm: spread(vals('riseFootSlideCm')),
  risePelvisLowM: spread(vals('risePelvisLowM')),
  standSoleCmSlope: spread(vals('standSoleCm', (r) => r.kind === 'slope')),
  throwRootJumpCm: spread(vals('throwRootJumpCm', (r) => r.rideClean)),
  throwRootTurnDeg: spread(vals('throwRootTurnDeg', (r) => r.rideClean)),
  horseRootJumpCm: spread(vals('horseRootJumpCm', (r) => r.rideClean)),
  rideUnclean: ok.filter((r) => !r.rideClean).length,
  pelvisV0Ratio: spread(vals('pelvisV0Ratio', (r) => r.v >= 4)),
  deathRootJumpCm: spread(vals('deathRootJumpCm')),
  deathRootTurnDeg: spread(vals('deathRootTurnDeg')),
  deathRootKinkCm: spread(vals('deathRootKinkCm')),
  deathRootKinkDeg: spread(vals('deathRootKinkDeg')),
  deaths: ok.filter((r) => r.diedAt != null).length,
  diedAt: spread(vals('diedAt')),
  lieInTrunk: ok.filter((r) => r.lieInTrunk).length,
  lieOnDeadHorse: ok.filter((r) => r.lieOnDeadHorse).length,
  lieUnder3: ok.filter((r) => r.lieOverCm && ['head', 'pelvis', 'foot_l', 'foot_r'].some((n) => r.lieOverCm[n] < -3)).length,
  lieSlopeOff: ok.filter((r) => r.lieOverCm && r.kind === 'slope' && POINTS.some((n) => r.lieOverCm[n] < (n.startsWith('hand') ? -5 : -3) || r.lieOverCm[n] > 30)).length,
  itemsFarM: spread(vals('itemsFarM')),
  lowCm: Object.fromEntries(POINTS.map((n) => [n, spread(ok.map((r) => r.lowCm[n]))])),
  lowAliveCm: Object.fromEntries(POINTS.map((n) => [n, spread(ok.map((r) => r.lowAliveCm[n]).filter((x) => x != null))])),
  itemLowCm: spread(vals('itemLowCm')),
  lowShapeCm: spread(vals('lowShapeCm')),
  lowShapeAliveCm: spread(vals('lowShapeAliveCm')),
  itemUnderS: spread(vals('itemUnderS')),
  riseKneeSlideCm: spread(vals('riseKneeSlideCm')),
  riseSoleSlope: { lo: spread(vals('riseSoleLoCm', (r) => r.kind === 'slope')), hi: spread(vals('riseSoleHiCm', (r) => r.kind === 'slope')) },
  riseSoleFlat: { lo: spread(vals('riseSoleLoCm', (r) => r.kind !== 'slope')), hi: spread(vals('riseSoleHiCm', (r) => r.kind !== 'slope')) },
  deathRootSpinDeg: spread(vals('deathRootSpinDeg')),
  boneTurnMax: spread(vals('boneTurnMax')),
  lowLegMax: spread(vals('lowLegMax')),
  horseSlideM: spread(vals('horseSlideM', (r) => r.v >= 11 && r.v <= 14)),
  horseSlideErr: spread(ok.filter((r) => r.group !== 'speed' && r.kind === 'flat').map((r) => r.horseSlideM - Math.sign(r.v) * r.horseSlideWant)),
  horseClearOfTrunks: ok.filter((r) => r.horseClearOfTrunks).length,
  horseNoNearer: ok.filter((r) => r.horseNoNearer).length,
  weaponTurnRad: spread(vals('weaponTurnRad')),
  shieldTurnRad: spread(vals('shieldTurnRad')),
  weaponLowCm: spread(vals('weaponLowCm')),
  shieldLowCm: spread(vals('shieldLowCm')),
  itemTurnOver03: ok.filter((r) => r.weaponTurnRad > 0.3 || r.shieldTurnRad > 0.3).length,
  itemTurnOver1: ok.filter((r) => r.weaponTurnRad > 1 || r.shieldTurnRad > 1).length,
  elbowLowCm: spread(vals('elbowLowCm')),
  kneeLowCm: spread(vals('kneeLowCm')),
  jointUnder5: ok.filter((r) => r.elbowLowCm < -5 || r.kneeLowCm < -5).length,
  trunkInCm: spread(vals('trunkInCm')),
  trunkOver2: ok.filter((r) => r.trunkInCm > 2).length,
  horseTrunkIn: ok.filter((r) => r.horseTrunkInM > 0).length,
  horseTrunkInM: spread(vals('horseTrunkInM', (r) => r.horseTrunkInM > 0)),
  horseBrakeCm: spread(vals('horseBrakeCm', (r) => r.rideClean)),
  horseOnWalkable: ok.filter((r) => r.horseOnWalkable).length,
  horseSideOpposite: ok.filter((r) => r.horseSideOpposite === true).length,
  horseSideJudged: ok.filter((r) => r.horseSideOpposite != null).length,
  barrelLowM: spread(vals('barrelLowM')),
  barrelEndM: spread(vals('barrelEndM')),
  horseBoneTurn: spread(vals('horseBoneTurn')),
  horseHeadDropM: spread(vals('horseHeadDropM', (r) => r.v >= 11 && r.v <= 14)),
  killUs: spread(vals('killUs')),
  poseUs: spread(vals('poseUs')),
};
const outFile = arg('out');
if (outFile) fs.writeFileSync(outFile, JSON.stringify({ summary, results }, null, 1));
console.log(JSON.stringify(summary, null, 1));
